// Server-side order workflow state machines.
//
// Four independent state axes exist on every order. Each axis has its own transition
// table and is changed only by its owning workflow:
//
//   status          (commercial)  -> order routes, through validateOrderStatusTransition
//   financialStatus (financial)   -> payment and credit-reservation workflows only
//   supplyStatus    (warehouse)   -> warehouse reservation / supply-line sync only
//   shippingStatus  (dispatch)    -> shipment workflow only
//
// Pure functions only. Routes must call these inside the same transactional mutator that
// writes the order (PostgreSQL serializable update), never against a stale read.
//
// Gate meanings (enterprise rule):
//   - Customer confirmation: linked proforma approved by the customer (or later).
//   - Warehouse firm reservation: supplyStatus is partial_ready or ready.
//   - Preparation (in_progress): confirmed + firm reservation. It does NOT need financial
//     clearance and does NOT need a final invoice.
//   - Exit authorization (shipment dispatch): financial clearance (paid or credit_approved)
//     + an active order status + firm reservation. Preparation alone never authorizes exit.
//   - Financial clearance is decided by financialStatus only. A customer's allowed payment
//     methods are a policy input to the credit workflow, not an automatic approval.

export const ORDER_STATUSES = ['draft', 'confirmed', 'in_progress', 'completed', 'cancelled', 'returned'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const FINANCIAL_STATUSES = ['unpaid', 'pending_verification', 'partially_paid', 'credit_approved', 'paid'] as const;
export type FinancialStatus = (typeof FINANCIAL_STATUSES)[number];

export const SUPPLY_STATUSES = ['pending_check', 'checking', 'shortage', 'procuring', 'partial_ready', 'ready'] as const;
export type SupplyStatus = (typeof SUPPLY_STATUSES)[number];

export const SHIPPING_STATUSES = [
  'not_shipped', 'preparing', 'ready_to_ship', 'partially_shipped', 'shipped', 'delivered', 'delayed',
] as const;
export type ShippingStatus = (typeof SHIPPING_STATUSES)[number];

// ---- Transition tables -------------------------------------------------------------

export const ORDER_STATUS_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  draft: ['confirmed', 'cancelled'],
  confirmed: ['in_progress', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: ['returned'],
  cancelled: [],
  returned: [],
};

export const FINANCIAL_TRANSITIONS: Record<FinancialStatus, readonly FinancialStatus[]> = {
  unpaid: ['pending_verification', 'partially_paid', 'paid', 'credit_approved'],
  pending_verification: ['unpaid', 'partially_paid', 'paid', 'credit_approved'],
  partially_paid: ['pending_verification', 'paid', 'credit_approved'],
  credit_approved: ['paid', 'pending_verification', 'partially_paid', 'unpaid'],
  paid: [],
};

export const SUPPLY_TRANSITIONS: Record<SupplyStatus, readonly SupplyStatus[]> = {
  pending_check: ['checking', 'shortage', 'procuring', 'partial_ready', 'ready'],
  checking: ['shortage', 'procuring', 'partial_ready', 'ready'],
  shortage: ['checking', 'procuring', 'partial_ready', 'ready'],
  procuring: ['checking', 'shortage', 'partial_ready', 'ready'],
  partial_ready: ['checking', 'shortage', 'procuring', 'ready'],
  ready: ['checking', 'shortage', 'procuring', 'partial_ready'],
};

export const SHIPPING_TRANSITIONS: Record<ShippingStatus, readonly ShippingStatus[]> = {
  not_shipped: ['preparing', 'ready_to_ship', 'partially_shipped', 'shipped', 'delayed'],
  preparing: ['ready_to_ship', 'partially_shipped', 'shipped', 'delayed'],
  ready_to_ship: ['preparing', 'partially_shipped', 'shipped', 'delivered', 'delayed'],
  partially_shipped: ['ready_to_ship', 'shipped', 'delivered', 'delayed'],
  shipped: ['delivered', 'delayed'],
  delayed: ['preparing', 'ready_to_ship', 'partially_shipped', 'shipped', 'delivered'],
  delivered: [],
};

// ---- Types ---------------------------------------------------------------------------

export interface OrderWorkflowOrder {
  status: string;
  financialStatus: string;
  supplyStatus: string;
  shippingStatus: string;
  items: { quantity: number; shippedQuantity?: number }[];
}

export interface OrderWorkflowProforma {
  status: string;
}

// Evidence that backs a financial status with real records of THIS order.
// All amounts are in rials (see orderFinancialEvidence for how they are derived).
export interface FinancialEvidence {
  verifiedPaidRials: number;   // approved payments linked to this order and contact
  reservedCreditRials: number; // active credit reservations linked to this order
  payableRials: number;        // payable amount of the order in rials
}

export interface OrderWorkflowContext {
  order: OrderWorkflowOrder;
  // Required for any check that depends on financial clearance. Missing evidence fails closed.
  evidence?: FinancialEvidence | null;
  // Proforma linked to the order; undefined for orders without one.
  proforma?: OrderWorkflowProforma | null;
  hasActiveShipments: boolean;
}

export class OrderWorkflowError extends Error {
  constructor(public readonly httpStatus: number, public readonly code: string, message: string) {
    super(message);
    this.name = 'OrderWorkflowError';
  }
}

// ---- Membership guards -----------------------------------------------------------------

const isMember = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value);

export const isOrderStatus = (v: unknown): v is OrderStatus => isMember(ORDER_STATUSES, v);
export const isFinancialStatus = (v: unknown): v is FinancialStatus => isMember(FINANCIAL_STATUSES, v);
export const isSupplyStatus = (v: unknown): v is SupplyStatus => isMember(SUPPLY_STATUSES, v);
export const isShippingStatus = (v: unknown): v is ShippingStatus => isMember(SHIPPING_STATUSES, v);

// ---- Gate predicates ---------------------------------------------------------------------

// The status alone is not clearance: the order's own payment or credit records must cover the payable amount.
export function hasFinancialClearance(
  order: Pick<OrderWorkflowOrder, 'financialStatus'>,
  evidence?: FinancialEvidence | null,
): boolean {
  if (!evidence || !(evidence.payableRials > 0)) return false;
  if (order.financialStatus === 'paid') {
    return evidence.verifiedPaidRials >= evidence.payableRials;
  }
  if (order.financialStatus === 'credit_approved') {
    return evidence.reservedCreditRials > 0 &&
      evidence.verifiedPaidRials + evidence.reservedCreditRials >= evidence.payableRials;
  }
  return false;
}

export function assertFinancialClearance(order: OrderWorkflowOrder, evidence?: FinancialEvidence | null): void {
  if (!hasFinancialClearance(order, evidence)) {
    throw new OrderWorkflowError(409, 'FULFILLMENT_FINANCE_REQUIRED',
      'خروج و تحویل فقط با تأیید مالی واقعی (پرداخت تأییدشده یا رزرو اعتبار همین سفارش) مجاز است.');
  }
}

// Final warehouse control for a shipment: the latest exit check linked to it must have passed.
export function assertShipmentExitCheckPassed(
  shipmentId: string,
  checks: readonly { shipment_id?: string | null; status: string; checked_at: string }[],
): void {
  const latest = checks
    .filter((c) => c.shipment_id === shipmentId)
    .sort((a, b) => new Date(b.checked_at).getTime() - new Date(a.checked_at).getTime())[0];
  if (!latest || latest.status !== 'passed') {
    throw new OrderWorkflowError(409, 'EXIT_CHECK_REQUIRED',
      'خروج مرسوله نیازمند کنترل نهایی انبار با نتیجهٔ موفق است.');
  }
}

export function hasCustomerConfirmation(proforma?: OrderWorkflowProforma | null): boolean {
  return Boolean(proforma && ['customer_approved', 'payment_completed', 'final_invoice_issued'].includes(proforma.status));
}

export function hasWarehouseFirmReservation(order: Pick<OrderWorkflowOrder, 'supplyStatus'>): boolean {
  return order.supplyStatus === 'partial_ready' || order.supplyStatus === 'ready';
}

// ---- Validators (pure, return a typed error or nothing) -----------------------------------

export function assertOrderStatusTransition(ctx: OrderWorkflowContext, next: unknown): { unchanged: boolean } {
  if (!isOrderStatus(next)) {
    throw new OrderWorkflowError(422, 'ORDER_STATUS_INVALID', 'وضعیت سفارش نامعتبر است.');
  }
  const current = ctx.order.status as OrderStatus;
  if (next === current) return { unchanged: true };
  if (!ORDER_STATUS_TRANSITIONS[current]?.includes(next)) {
    throw new OrderWorkflowError(409, 'ORDER_TRANSITION_INVALID', `انتقال سفارش از «${current}» به «${next}» مجاز نیست.`);
  }

  if (next === 'confirmed' && !hasCustomerConfirmation(ctx.proforma)) {
    throw new OrderWorkflowError(409, 'ORDER_CUSTOMER_CONFIRMATION_REQUIRED',
      'تأیید سفارش نیازمند تأیید پیش‌فاکتور توسط مشتری است.');
  }

  if (next === 'in_progress') {
    if (current !== 'confirmed') {
      throw new OrderWorkflowError(409, 'ORDER_TRANSITION_INVALID', 'شروع پردازش فقط از وضعیت تأییدشده مجاز است.');
    }
    if (!hasWarehouseFirmReservation(ctx.order)) {
      throw new OrderWorkflowError(409, 'ORDER_WAREHOUSE_NOT_RESERVED',
        'شروع پردازش نیازمند رزرو قطعی انبار است. آماده‌سازی به‌تنهایی مجوز خروج کالا نیست.');
    }
  }

  if (next === 'completed') {
    if (ctx.order.shippingStatus !== 'delivered') {
      throw new OrderWorkflowError(409, 'ORDER_DELIVERY_REQUIRED',
        'تکمیل سفارش تنها پس از ثبت تحویل کامل مرسوله‌ها امکان‌پذیر است.');
    }
    if (!hasFinancialClearance(ctx.order, ctx.evidence)) {
      throw new OrderWorkflowError(409, 'ORDER_FINANCIAL_CLEARANCE_REQUIRED', 'تکمیل سفارش نیازمند تأیید مالی واقعی است.');
    }
  }

  if (next === 'cancelled') {
    if (ctx.hasActiveShipments || ctx.order.items.some((line) => Number(line.shippedQuantity || 0) > 0)) {
      throw new OrderWorkflowError(409, 'ORDER_HAS_SHIPMENTS',
        'سفارشی که مرسوله فعال یا کالای ارسال‌شده دارد قابل لغو نیست.');
    }
    if (ctx.order.financialStatus === 'paid' || ctx.order.financialStatus === 'credit_approved' || ctx.order.financialStatus === 'partially_paid') {
      throw new OrderWorkflowError(409, 'ORDER_REFUND_REQUIRED',
        'سفارش دارای پرداخت یا اعتبار تأییدشده است. لغو آن باید از مسیر مالی و بازگشت وجه انجام شود.');
    }
  }

  if (next === 'returned' && current !== 'completed') {
    throw new OrderWorkflowError(409, 'ORDER_TRANSITION_INVALID', 'مرجوعی فقط از سفارش تکمیل‌شده مجاز است.');
  }

  return { unchanged: false };
}

export function assertFinancialTransition(current: unknown, next: unknown): void {
  if (!isFinancialStatus(next)) throw new OrderWorkflowError(422, 'FINANCIAL_STATUS_INVALID', 'وضعیت مالی نامعتبر است.');
  if (current === next) return;
  if (!isFinancialStatus(current) || !FINANCIAL_TRANSITIONS[current].includes(next)) {
    throw new OrderWorkflowError(409, 'FINANCIAL_TRANSITION_INVALID',
      `انتقال وضعیت مالی از «${String(current)}» به «${next}» مجاز نیست.`);
  }
}

export function assertSupplyTransition(current: unknown, next: unknown): void {
  if (!isSupplyStatus(next)) throw new OrderWorkflowError(422, 'SUPPLY_STATUS_INVALID', 'وضعیت تأمین نامعتبر است.');
  if (current === next) return;
  if (!isSupplyStatus(current) || !SUPPLY_TRANSITIONS[current].includes(next)) {
    throw new OrderWorkflowError(409, 'SUPPLY_TRANSITION_INVALID',
      `انتقال وضعیت تأمین از «${String(current)}» به «${next}» مجاز نیست.`);
  }
}

export function assertShippingTransition(current: unknown, next: unknown): void {
  if (!isShippingStatus(next)) throw new OrderWorkflowError(422, 'SHIPPING_STATUS_INVALID', 'وضعیت ارسال نامعتبر است.');
  if (current === next) return;
  if (!isShippingStatus(current) || !SHIPPING_TRANSITIONS[current].includes(next)) {
    throw new OrderWorkflowError(409, 'SHIPPING_TRANSITION_INVALID',
      `انتقال وضعیت ارسال از «${String(current)}» به «${next}» مجاز نیست.`);
  }
}

// Exit authorization for a new shipment. Preparation alone never satisfies this.
// Order-level part of exit authorization: active order and financial clearance.
export function assertExitOrderAndFinance(ctx: OrderWorkflowContext): void {
  if (ctx.order.status !== 'confirmed' && ctx.order.status !== 'in_progress') {
    throw new OrderWorkflowError(409, 'EXIT_ORDER_INACTIVE', 'ارسال فقط برای سفارش تأییدشده یا در جریان مجاز است.');
  }
  if (!hasFinancialClearance(ctx.order, ctx.evidence)) {
    throw new OrderWorkflowError(409, 'FULFILLMENT_FINANCE_REQUIRED',
      'خروج کالا فقط پس از تأیید مالی واقعی (پرداخت تأییدشده یا رزرو اعتبار همین سفارش) مجاز است.');
  }
}

// Warehouse part of exit authorization: firm reservation at order level.
export function assertExitWarehouseReserved(ctx: OrderWorkflowContext): void {
  if (!hasWarehouseFirmReservation(ctx.order)) {
    throw new OrderWorkflowError(409, 'EXIT_WAREHOUSE_NOT_RESERVED', 'خروج کالا نیازمند رزرو قطعی انبار است.');
  }
}

export function assertExitAuthorized(ctx: OrderWorkflowContext): void {
  assertExitOrderAndFinance(ctx);
  assertExitWarehouseReserved(ctx);
}

// Financial clearance requires a real credit reservation, which this module does not own.
// Returns the remaining credit available for a new reservation.
export function availableCredit(input: {
  creditLimit: number;
  creditUsed: number;
  currentDebt: number;
  activeReservationTotal: number;
}): number {
  return Math.max(
    0,
    (Number(input.creditLimit) || 0) -
      Math.max(Number(input.creditUsed) || 0, Number(input.currentDebt) || 0) -
      (Number(input.activeReservationTotal) || 0),
  );
}
