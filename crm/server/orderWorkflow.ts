// Server-side order status state machine.
//
// Pure functions only: the route supplies the current order, the customer record and
// whether active shipments exist. Every transition is validated here, never in the UI.
//
// Key separation (enterprise rule):
// - Financial clearance is NOT a universal cash requirement. It is decided by the
//   order's financial status and the customer's own payment policy (credit, installment).
// - Warehouse preparation (supplyStatus) allows processing to start. It never authorizes
//   stock leaving the warehouse. Dispatch is recorded only through shipment workflows.

export const ORDER_STATUSES = ['draft', 'confirmed', 'in_progress', 'completed', 'cancelled', 'returned'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  draft: ['confirmed', 'cancelled'],
  confirmed: ['in_progress', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: ['returned'],
  cancelled: [],
  returned: [],
};

// A customer policy that lets the business release an order on credit or installments.
const DEFERRED_PAYMENT_METHODS = ['credit', 'installment'] as const;

export interface OrderWorkflowOrder {
  status: string;
  financialStatus: string;
  supplyStatus: string;
  shippingStatus: string;
  items: { quantity: number; shippedQuantity?: number }[];
}

export interface OrderWorkflowContact {
  paymentProfile?: { allowedMethods?: readonly string[]; creditLimit?: number } | null;
}

export interface OrderTransitionInput {
  order: OrderWorkflowOrder;
  contact?: OrderWorkflowContact | null;
  hasActiveShipments: boolean;
}

export type OrderTransitionResult =
  | { ok: true; unchanged: boolean }
  | { ok: false; httpStatus: number; code: string; error: string };

export function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === 'string' && (ORDER_STATUSES as readonly string[]).includes(value);
}

// Whether the customer's payment position clears the order to be processed.
export function hasFinancialClearance(order: OrderWorkflowOrder, contact?: OrderWorkflowContact | null): boolean {
  if (order.financialStatus === 'paid' || order.financialStatus === 'credit_approved') return true;
  if (order.financialStatus === 'partially_paid') {
    const allowed = contact?.paymentProfile?.allowedMethods ?? [];
    return DEFERRED_PAYMENT_METHODS.some((method) => allowed.includes(method));
  }
  return false;
}

export function isWarehousePrepared(order: OrderWorkflowOrder): boolean {
  return order.supplyStatus === 'partial_ready' || order.supplyStatus === 'ready';
}

export function validateOrderStatusTransition(input: OrderTransitionInput, next: unknown): OrderTransitionResult {
  if (!isOrderStatus(next)) {
    return { ok: false, httpStatus: 422, code: 'ORDER_STATUS_INVALID', error: 'وضعیت سفارش نامعتبر است.' };
  }
  const current = input.order.status as OrderStatus;
  if (next === current) return { ok: true, unchanged: true };

  if (!ORDER_STATUS_TRANSITIONS[current]?.includes(next)) {
    return {
      ok: false,
      httpStatus: 409,
      code: 'ORDER_TRANSITION_INVALID',
      error: `انتقال سفارش از «${current}» به «${next}» مجاز نیست.`,
    };
  }

  if (next === 'confirmed' && !hasFinancialClearance(input.order, input.contact)) {
    return {
      ok: false,
      httpStatus: 409,
      code: 'ORDER_FINANCIAL_CLEARANCE_REQUIRED',
      error: 'برای تأیید سفارش، وضعیت مالی آن باید تأیید شده باشد (پرداخت کامل، اعتبار مصوب یا سیاست اعتباری/اقساط مشتری).',
    };
  }

  if (next === 'in_progress') {
    if (!hasFinancialClearance(input.order, input.contact)) {
      return {
        ok: false,
        httpStatus: 409,
        code: 'ORDER_FINANCIAL_CLEARANCE_REQUIRED',
        error: 'شروع پردازش سفارش نیازمند تأیید مالی است.',
      };
    }
    if (!isWarehousePrepared(input.order)) {
      return {
        ok: false,
        httpStatus: 409,
        code: 'ORDER_WAREHOUSE_NOT_PREPARED',
        error: 'شروع پردازش تا آماده‌سازی انبار (کنترل موجودی تأمین‌شده) انجام نشود. آماده‌سازی به‌تنهایی مجوز خروج کالا نیست.',
      };
    }
  }

  if (next === 'completed') {
    if (input.order.shippingStatus !== 'delivered') {
      return {
        ok: false,
        httpStatus: 409,
        code: 'ORDER_DELIVERY_REQUIRED',
        error: 'تکمیل سفارش تنها پس از ثبت تحویل کامل مرسوله‌ها امکان‌پذیر است.',
      };
    }
    if (!hasFinancialClearance(input.order, input.contact)) {
      return {
        ok: false,
        httpStatus: 409,
        code: 'ORDER_FINANCIAL_CLEARANCE_REQUIRED',
        error: 'تکمیل سفارش نیازمند تأیید مالی است.',
      };
    }
  }

  if (next === 'cancelled') {
    if (input.hasActiveShipments || input.order.items.some((line) => Number(line.shippedQuantity || 0) > 0)) {
      return {
        ok: false,
        httpStatus: 409,
        code: 'ORDER_HAS_SHIPMENTS',
        error: 'سفارشی که مرسوله فعال یا کالای ارسال‌شده دارد قابل لغو نیست. ابتدا مرسوله‌ها را از مسیر انبار اصلاح کنید.',
      };
    }
    if (['paid', 'partially_paid', 'credit_approved'].includes(input.order.financialStatus)) {
      return {
        ok: false,
        httpStatus: 409,
        code: 'ORDER_REFUND_REQUIRED',
        error: 'سفارش دارای پرداخت یا اعتبار تأییدشده است. لغو آن باید از مسیر مالی و بازگشت وجه انجام شود.',
      };
    }
  }

  return { ok: true, unchanged: false };
}
