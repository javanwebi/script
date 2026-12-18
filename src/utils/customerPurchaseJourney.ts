export type CustomerJourneyQuote = {
  status: string;
  answeredPrice?: number | null;
  priceValidityDate?: string | null;
  requestNumber?: string;
};

export type CustomerJourneyOrder = {
  orderNumber: string;
  status: string;
  paymentStatus?: string | null;
  paymentMethod?: string | null;
  finalAmount?: number | null;
  requestedDeliveryDate?: string | null;
  agreedDeliveryDate?: string | null;
  actualDeliveryDate?: string | null;
  supplyStatus?: string | null;
  shippingStatus?: string | null;
  nextAction?: string | null;
  shippingMethod?: string | null;
  trackingCode?: string | null;
};

export type PurchaseJourneyState = {
  activeStep: number;
  closed: boolean;
  statusText: string;
  nextAction: string;
  responsible: string;
  amount?: number;
  deadline?: string;
  delivery?: string;
  agreedDelivery?: string;
  actualDelivery?: string;
  operationalStatus?: string;
  trackingCode?: string;
};

const settledPaymentStatuses = new Set(["paid", "credit_approved", "check_approved"]);

function validDate(value?: string | null): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

export function derivePurchaseJourney({ quote, order, now = Date.now() }: {
  quote?: CustomerJourneyQuote;
  order?: CustomerJourneyOrder;
  now?: number;
}): PurchaseJourneyState {
  if (order) {
    const paymentStatus = String(order.paymentStatus || "pending_review").toLowerCase();
    const settled = settledPaymentStatuses.has(paymentStatus);
    const cancelled = order.status === "cancelled";
    const amount = Number(order.finalAmount);
    const delivery = validDate(order.requestedDeliveryDate);
    const agreedDelivery = validDate(order.agreedDeliveryDate);
    const actualDelivery = validDate(order.actualDeliveryDate);
    const supplyLabel: Record<string, string> = { pending_check: 'در انتظار بررسی موجودی', checking: 'در حال بررسی موجودی', shortage: 'دارای کسری موجودی', procuring: 'در حال تأمین', partial_ready: 'بخشی از سفارش آماده است', ready: 'آماده مراجعه/ارسال' };
    const shippingLabel: Record<string, string> = { preparing: 'در حال آماده‌سازی ارسال', ready_to_ship: 'آماده تحویل به حمل‌کننده', partially_shipped: 'بخشی از سفارش تحویل/ارسال شده', shipped: 'در مسیر ارسال', delivered: 'تحویل کامل', delayed: 'دارای تأخیر' };
    const operationalStatus = order.shippingStatus ? (shippingLabel[order.shippingStatus] || `وضعیت ارسال: ${order.shippingStatus}`) : order.supplyStatus ? (supplyLabel[order.supplyStatus] || `وضعیت انبار: ${order.supplyStatus}`) : undefined;
    const state: PurchaseJourneyState = {
      activeStep: settled ? 3 : 2,
      closed: cancelled,
      statusText: "",
      nextAction: "",
      responsible: "",
      ...(Number.isFinite(amount) && amount > 0 ? { amount } : {}),
      ...(delivery ? { delivery } : {}),
      ...(agreedDelivery ? { agreedDelivery } : {}),
      ...(actualDelivery ? { actualDelivery } : {}),
      ...(operationalStatus ? { operationalStatus } : {}),
      ...(order.trackingCode?.trim() ? { trackingCode: order.trackingCode.trim() } : {}),
    };

    if (cancelled) {
      state.statusText = "این سفارش لغو شده است.";
      state.nextAction = "برای ثبت سفارش تازه یا بررسی علت لغو، با پشتیبانی تماس بگیرید.";
      state.responsible = "پشتیبانی";
      return state;
    }
    if (paymentStatus === "refunded") {
      state.statusText = "بازگشت وجه برای این سفارش ثبت شده است.";
      state.nextAction = "جزئیات نهایی بازگشت وجه را از واحد مالی یا پشتیبانی پیگیری کنید.";
      state.responsible = "واحد مالی";
      return state;
    }

    const actualOrderStage = order.status === "registered"
      ? "سفارش در سامانه ثبت شده است."
      : order.status === "processing"
        ? "سفارش در حال آماده‌سازی است."
        : order.status === "shipped"
          ? "سفارش ارسال شده است."
          : order.status === "delivered"
            ? "سفارش تحویل شده است."
            : order.status
              ? `وضعیت ثبت‌شده سفارش: ${order.status}`
              : "وضعیت سفارش هنوز در اطلاعات موجود نیست.";

    if (paymentStatus === "credit_rejected") {
      state.activeStep = 2;
      state.statusText = `${actualOrderStage} درخواست اعتبار تأیید نشده است.`;
      state.nextAction = "برای بررسی روش پرداخت مجاز یا ادامه سفارش، با کارشناس فروش تماس بگیرید.";
      state.responsible = "مشتری و کارشناس فروش";
      return state;
    }
    if (!settled) {
      const awaitingCustomer = paymentStatus === "awaiting_payment" || paymentStatus === "payment_required";
      state.statusText = `${actualOrderStage} ${awaitingCustomer ? "پرداخت در انتظار اقدام شماست." : "پرداخت در انتظار بررسی واحد مالی است."}`;
      state.nextAction = awaitingCustomer
        ? "مبلغ و روش پرداخت ثبت‌شده را بررسی و پرداخت را فقط از مسیر رسمی تکمیل کنید."
        : "پس از بررسی پرداخت یا اعتبار توسط واحد مالی، وضعیت آماده‌سازی در همین صفحه به‌روز می‌شود.";
      state.responsible = awaitingCustomer ? "مشتری" : "واحد مالی";
      return state;
    }

    if (order.status === "delivered") {
      state.activeStep = 4;
      state.statusText = actualOrderStage;
      state.nextAction = "جزئیات و سوابق سفارش در همین بخش قابل مشاهده است.";
      state.responsible = "پایان فرایند";
    } else if (order.status === "shipped") {
      state.statusText = order.trackingCode
        ? `${actualOrderStage} کد رهگیری ثبت شده است.`
        : `${actualOrderStage} کد رهگیری هنوز در اطلاعات سفارش ثبت نشده است.`;
      state.nextAction = order.trackingCode
        ? "مرسوله را با کد رهگیری ثبت‌شده پیگیری کنید."
        : "رهگیری پس از ثبت اطلاعات ارسال توسط فروش یا انبار نمایش داده می‌شود.";
      state.responsible = order.trackingCode ? "مشتری" : "فروش و ارسال";
    } else {
      state.statusText = operationalStatus ? `پرداخت تأیید شده است؛ ${operationalStatus}.` : order.status === "processing"
        ? "پرداخت تأیید شده است؛ سفارش در مرحله آماده‌سازی است."
        : "پرداخت تأیید شده است؛ سفارش در صف پذیرش و آماده‌سازی قرار دارد.";
      state.nextAction = order.nextAction || (order.shippingStatus === "delayed"
        ? "انبار یا ارسال تاریخ جدید را اعلام می‌کند؛ برای هماهنگی با پشتیبانی تماس بگیرید."
        : order.shippingStatus === "ready_to_ship" && order.shippingMethod === "pickup"
          ? "سفارش آماده مراجعه است؛ پیش از حرکت ساعت تحویل را با پشتیبانی هماهنگ کنید."
          : order.shippingMethod === "pickup"
            ? "برای دریافت حضوری فقط پس از اعلام آماده‌بودن سفارش مراجعه کنید."
            : "تا ثبت وضعیت ارسال و کد رهگیری، منتظر به‌روزرسانی فروش یا انبار بمانید.");
      state.responsible = order.shippingStatus === "delayed" ? "انبار و پشتیبانی" : "انبار و ارسال";
    }
    return state;
  }

  const status = String(quote?.status || "pending");
  const expiry = validDate(quote?.priceValidityDate);
  const expiredByTime = Boolean(expiry && Date.parse(expiry) <= now);
  const expired = ["expired", "rejected"].includes(status) || (expiredByTime && ["answered", "approved", "quoted"].includes(status));
  const amount = Number(quote?.answeredPrice);
  const quoteAmount = Number.isFinite(amount) && amount > 0 ? amount : undefined;
  const common = {
    ...(quoteAmount ? { amount: quoteAmount } : {}),
    ...(expiry ? { deadline: expiry } : {}),
  };
  if (expired) return {
    activeStep: 1,
    closed: true,
    statusText: status === "rejected" ? "پیش‌فاکتور رد شده است." : "مهلت اعتبار پیش‌فاکتور پایان یافته است.",
    nextAction: "برای دریافت قیمت معتبر، درخواست تازه ثبت کنید.",
    responsible: "مشتری",
    ...common,
  };
  if (["answered", "quoted", "approved", "converted_to_order"].includes(status)) {
    const approved = ["approved", "converted_to_order"].includes(status);
    return {
      activeStep: approved ? 2 : 1,
      closed: false,
      statusText: status === "converted_to_order" ? "پیش‌فاکتور به سفارش تبدیل شده است." : approved ? "تأیید مشتری ثبت شده است." : "پیش‌فاکتور آماده بررسی شماست.",
      nextAction: status === "converted_to_order"
        ? "وضعیت پرداخت و تحویل سفارش را در همین بخش دنبال کنید."
        : approved
          ? "برای ادامه، سفارش را با همین پیش‌فاکتور ثبت و روش پرداخت و دریافت را انتخاب کنید."
          : "مبلغ و اقلام را بررسی و تا پایان مهلت، پیش‌فاکتور را تأیید یا رد کنید.",
      responsible: status === "converted_to_order" ? "فروش / مالی" : "مشتری",
      ...common,
    };
  }
  return {
    activeStep: 0,
    closed: false,
    statusText: "درخواست شما ثبت شده و در حال بررسی است.",
    nextAction: "پس از بررسی موجودی و شرایط فروش، پیش‌فاکتور در همین صفحه نمایش داده می‌شود.",
    responsible: "کارشناس فروش",
  };
}
