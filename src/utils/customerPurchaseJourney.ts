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
    const paymentStatus = String(order.paymentStatus || "");
    const settled = settledPaymentStatuses.has(paymentStatus);
    const cancelled = order.status === "cancelled" || paymentStatus === "credit_rejected" || paymentStatus === "refunded";
    const amount = Number(order.finalAmount);
    const delivery = validDate(order.requestedDeliveryDate);
    const state: PurchaseJourneyState = {
      activeStep: settled ? 3 : 2,
      closed: cancelled,
      statusText: "",
      nextAction: "",
      responsible: "",
      ...(Number.isFinite(amount) && amount > 0 ? { amount } : {}),
      ...(delivery ? { delivery } : {}),
      ...(order.trackingCode?.trim() ? { trackingCode: order.trackingCode.trim() } : {}),
    };
    if (cancelled) {
      state.statusText = "این سفارش متوقف شده است.";
      state.nextAction = "برای بررسی علت یا ثبت درخواست تازه با پشتیبانی پیگیری کنید.";
      state.responsible = "مشتری و پشتیبانی";
      return state;
    }
    if (!settled) {
      const awaitingCustomer = ["awaiting_payment", "payment_required"].includes(paymentStatus);
      state.statusText = awaitingCustomer ? "پرداخت در انتظار اقدام مشتری است." : "پرداخت ثبت شده و در انتظار بررسی مالی است.";
      state.nextAction = awaitingCustomer
        ? "روش پرداخت و مبلغ نهایی را بررسی و پرداخت را از مسیر رسمی تکمیل کنید."
        : "نتیجه بررسی پرداخت یا اعتبار پس از تأیید واحد مالی نمایش داده می‌شود.";
      state.responsible = awaitingCustomer ? "مشتری" : "واحد مالی";
      return state;
    }
    if (order.status === "delivered") {
      state.activeStep = 4;
      state.statusText = "سفارش تحویل شده است.";
      state.nextAction = "جزئیات و سوابق سفارش در همین بخش قابل مشاهده است.";
      state.responsible = "پایان فرایند";
    } else if (order.status === "shipped") {
      state.statusText = order.trackingCode ? "مرسوله ارسال شده و کد رهگیری ثبت شده است." : "وضعیت ارسال ثبت شده؛ کد رهگیری هنوز در اطلاعات سفارش موجود نیست.";
      state.nextAction = order.trackingCode ? "مرسوله را با کد رهگیری پیگیری کنید." : "اطلاعات رهگیری پس از ثبت توسط فروش نمایش داده می‌شود.";
      state.responsible = order.trackingCode ? "مشتری" : "فروش / ارسال";
    } else {
      state.statusText = "پرداخت یا اعتبار تأیید شده و سفارش در مرحله آماده‌سازی است.";
      state.nextAction = order.shippingMethod === "pickup"
        ? "برای مراجعه حضوری تا اعلام آمادگی سفارش صبر کنید."
        : "پس از ثبت کد رهگیری، مسیر ارسال را از همین صفحه پیگیری کنید.";
      state.responsible = "انبار و ارسال";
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
