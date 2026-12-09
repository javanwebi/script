import {durableStorage,databaseStorageEnabled} from "../services/durableStorage";
import {
  getProductByCode,
  getManagedCatalogProducts,
  subscribeCatalogChanges,
} from "../data/mockGenerator";
import { resolvePurchaseLines } from "../utils/purchaseList";
import { getCurrentCustomerSkuPrice } from "../utils/customerPricing";
import { portalRequest, hydratePortal } from "../services/portalRepository";
import React, { createContext, useContext, useState, useEffect, useRef } from "react";
import {
  Product,
  PriceTiers,
  DiscountCode,
  Order,
  OrderItem,
  OrderStatus,
  SmsLog,
  Address,
} from "../types";
import { useAuth } from "./AuthContext";
import {
  MOCK_ORDERS,
  MOCK_DISCOUNT_CODES,
  MOCK_SMS_LOGS,
  MOCK_INQUIRIES,
} from "../data/mockData";
import { clubService } from "../services/clubService";
import { showClubPointsToast } from "../components/club/ClubToastNotification";
import { portalContentService } from "../services/portalContentService";

export interface CartItem {
  product: Product;
  quantity: number;
}

export interface GuestQuoteSubmission {
  requestNumber: string;
}

export interface InquiryItem {
  customerId?: string;
  id: string;
  requestNumber?: string;
  product: Product;
  quantity: number;
  items?: Array<{
    productCode: string;
    productName: string;
    quantity: number;
    unit?: string;
    accountingCode?: string | null;
    vitrinCode?: string | null;
    brand?: string | null;
    variantSize?: string | null;
    unitPriceToman?: number;
    suggestedPrice?: number;
    discountPercent?: number;
    technicalSpecs?: string[];
    notes?: string;
  }>;
  notes?: string;
  date: string;
  status: "pending" | "answered" | "approved" | "rejected" | "expired" | "converted_to_order";
  answeredPrice?: number;
  sepidarDocument?: {
    source: 'sepidar'; type: 'proforma'; id: string; number: string; customerCode: string; customerName: string;
    issueDate: string; dueDate?: string | null; status: string; currency: 'IRR' | 'TOMAN'; totalAmount: number;
    paymentStatus?: string | null; pdfUrl?: string | null;
    lines: { sku: string; title: string; quantity: number; unit: string; unitPrice: number; totalAmount: number }[];
    relatedInquiryReference?: string; asOf: string;
  } | null;
  subtotalAmount?: number;
  taxEnabled?: boolean;
  taxPercent?: number;
  taxAmount?: number;
  paymentMethods?: Array<"online" | "transfer" | "credit">;
  paymentTerms?: string;
  sellerInfo?: Record<string, string>;
  customerDecision?: "accepted" | "rejected" | null;
  customerDecisionAt?: string | null;
  quoteExternalReference?: string | null;
  convertedOrderId?: string | null;
  priceValidityDate?: string | null;
}

export interface ShippingMethod {
  id: string;
  name: string;
  description: string;
  cost: number;
  estimatedTime: string;
  isFreightPostPay?: boolean;
}

export const SHIPPING_METHODS: ShippingMethod[] = [
  {
    id: "freight",
    name: "باربری صنعتی (پس‌کرایه به مقصد)",
    description:
      "تحویل در دفتر باربری شهر مقصد (ویژه کارخانجات، بارهای سنگین و حجیم تسمه و رولر)",
    cost: 0,
    isFreightPostPay: true,
    estimatedTime: "۲۴ الی ۴۸ ساعت کاری",
  },
  {
    id: "tipax",
    name: "تیپاکس اکسپرس (درب به درب)",
    description: "ارسال فوری مستقیم تا انبار یا کارخانه با بیمه سلامت کالا",
    cost: 85000,
    estimatedTime: "۲۴ الی ۴۸ ساعت",
  },
  {
    id: "post",
    name: "پست پیشتاز سفارشی",
    description:
      "مناسب بسته‌های سبک زیر ۳۰ کیلوگرم با کد رهگیری پست جمهوری اسلامی",
    cost: 55000,
    estimatedTime: "۲ الی ۴ روز کاری",
  },
];

interface CartContextType {
  cart: CartItem[];
  savedForLater: Product[];
  inquiries: InquiryItem[];
  quoteCheckoutId: string | null;
  quoteCheckout: InquiryItem | null;
  decideInquiry: (inquiryId: string, decision: "accept" | "reject") => Promise<InquiryItem>;
  addAcceptedQuoteToCart: (inquiryId: string) => boolean;
  orders: Order[];
  smsLogs: SmsLog[];
  appliedDiscount: DiscountCode | null;
  discountError: string | null;
  usedClubPoints: number;
  selectedShippingId: string;
  stockOverrides: Record<string, number>;
  // Actions
  addToCart: (product: Product, quantity?: number, options?: { forceCart?: boolean }) => boolean;
  addItem: (product: Product, quantity?: number, options?: { forceCart?: boolean }) => boolean;
  removeFromCart: (productCode: string) => void;
  updateQuantity: (productCode: string, quantity: number) => void;
  saveForLater: (productCode: string) => void;
  moveToCartFromSaved: (product: Product) => void;
  removeFromSaved: (productCode: string) => void;
  clearCart: () => void;
  applyDiscountCode: (codeStr: string) => boolean;
  removeDiscountCode: () => void;
  setClubPointsUsage: (points: number) => void;
  setSelectedShippingId: (id: string) => void;
  submitInquiry: (
    product: Product,
    quantity: number,
    notes?: string,
  ) => Promise<GuestQuoteSubmission>;
  submitInquiryItems: (
    items: Array<{ product: Product; quantity: number }>,
  ) => Promise<GuestQuoteSubmission>;
  placeOrder: (params: {
    address: Address;
    shippingMethod: ShippingMethod;
    paymentMethod: "online" | "transfer" | "credit";
    receiptImage?: string;
    receiptNumber?: string;
    bankName?: string;
    requestedDeliveryDate?: string;
    deliveryLocation?: { latitude: number; longitude: number };
    deliveryNotes?: string;
  }) => Promise<Order>;
  // Computed values
  itemCount: number;
  subtotalAmount: number;
  totalRetailAmount: number;
  b2bSavings: number;
  discountAmount: number;
  tierDiscountPercent: number;
  tierDiscountAmount: number;
  isFreeShippingByTier: boolean;
  clubPointsDiscount: number;
  shippingCost: number;
  finalTotalAmount: number;
  getProductStock: (product: Product) => number;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

const CART_STORAGE_KEY = "hyper_sanat_cart_v2";
const SAVED_STORAGE_KEY = "hyper_sanat_saved_v2";
const ORDERS_STORAGE_KEY = "hyper_sanat_orders_v2";
const SMS_STORAGE_KEY = "hyper_sanat_sms_v2";
const STOCK_STORAGE_KEY = "hyper_sanat_stock_v2";
const INQUIRY_STORAGE_KEY = "hyper_sanat_inquiries_v2";
const QUOTE_CHECKOUT_STORAGE_KEY = "atlas_quote_checkout_v1";

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { currentUser, priceLayer, activeRole, addClubPoints, openAuthModal } =
    useAuth();
  const checkoutRequest=useRef<{fingerprint:string;key:string}|null>(null);
  const customerInquiryRequestKeys = useRef(new Map<string, string>());
  const quoteNoticeTimer = useRef<number | null>(null);
  const [quoteNotice, setQuoteNotice] = useState<{ message: string; error: boolean } | null>(null);
  const showQuoteNotice = (message: string, error = false) => {
    if (quoteNoticeTimer.current) window.clearTimeout(quoteNoticeTimer.current);
    setQuoteNotice({ message, error });
    quoteNoticeTimer.current = window.setTimeout(() => {
      setQuoteNotice(null);
      quoteNoticeTimer.current = null;
    }, 4500);
  };
  useEffect(() => () => {
    if (quoteNoticeTimer.current) window.clearTimeout(quoteNoticeTimer.current);
  }, []);
  const [, setContentVersion] = useState(0);
  useEffect(() => {
    const update = () => setContentVersion((v) => v + 1);
    window.addEventListener("atlas-portal-content-updated", update);
    return () =>
      window.removeEventListener("atlas-portal-content-updated", update);
  }, []);

  // Cart
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = durableStorage.getItem(CART_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Keep stored cart prices bound to the current authenticated customer's
  // runtime catalogue. A previous session's price must never survive logout
  // or be reused by a different customer on the same browser.
  const [catalogPriceVersion, setCatalogPriceVersion] = useState(0);
  useEffect(
    () => subscribeCatalogChanges(() => setCatalogPriceVersion((version) => version + 1)),
    [],
  );
  // Saved for later
  const [savedForLater, setSavedForLater] = useState<Product[]>(() => {
    try {
      const saved = durableStorage.getItem(SAVED_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    const catalog = getManagedCatalogProducts().filter((product) => product.active !== false);
    const refreshCommercialSnapshot = (stored: Product): Product => {
      if (stored.quotePriceLocked === true) return stored;
      const resolved = resolvePurchaseLines(stored.code, catalog)[0]?.product;
      const exactSku = Boolean(resolved && !resolved.variants?.length);
      const canViewPrices = currentUser?.canViewPrices === true;
      const price = resolved && exactSku && canViewPrices
        ? getCurrentCustomerSkuPrice(resolved, currentUser, true)
        : 0;
      const source = resolved || stored;
      return {
        ...source,
        prices: {
          ...source.prices,
          base: price,
          retail: price,
          wholesale: price,
          dealer: price,
        },
        inquiryOnly: source.inquiryOnly || !exactSku || price <= 0,
      };
    };
    setCart((previous) => previous.map((item) => ({
      ...item,
      product: refreshCommercialSnapshot(item.product),
    })));
    setSavedForLater((previous) => previous.map(refreshCommercialSnapshot));
  }, [currentUser?.id, currentUser?.canViewPrices, catalogPriceVersion]);

  // Inquiries
  const [allInquiries, setInquiries] = useState<InquiryItem[]>(() => {
    try {
      const saved = JSON.parse(
        durableStorage.getItem(INQUIRY_STORAGE_KEY) || "[]",
      );
      return Array.isArray(saved) ? saved.filter((i) => i.customerId) : [];
    } catch {
      return [];
    }
  });
  const inquiries = allInquiries.filter(
    (i) => i.customerId === (currentUser?.id || "guest"),
  );
  const [quoteCheckoutId, setQuoteCheckoutId] = useState<string | null>(null);
  const quoteCheckout = inquiries.find((inquiry) => inquiry.id === quoteCheckoutId) || null;

  useEffect(() => {
    if (!currentUser) {
      setQuoteCheckoutId(null);
      return;
    }
    try {
      const saved = JSON.parse(durableStorage.getItem(QUOTE_CHECKOUT_STORAGE_KEY) || "null");
      if (saved?.customerId === currentUser.id && typeof saved?.inquiryId === "string")
        setQuoteCheckoutId(saved.inquiryId);
      else {
        setQuoteCheckoutId(null);
        durableStorage.removeItem(QUOTE_CHECKOUT_STORAGE_KEY);
      }
    } catch {
      setQuoteCheckoutId(null);
      durableStorage.removeItem(QUOTE_CHECKOUT_STORAGE_KEY);
    }
  }, [currentUser?.id]);

  useEffect(() => {
    const sync = () => {
      try {
        const rows = JSON.parse(
          durableStorage.getItem("atlas_admin_inquiries_v1") || "[]",
        );
        if (currentUser)
          setInquiries(
            rows
              .filter((r: any) => r.customerId === currentUser.id)
              .map((r: any) => {
                const sourceItems = Array.isArray(r.items) && r.items.length
                  ? r.items
                  : [{ productCode: r.productCode, productName: r.productName, quantity: r.requestedQty }];
                const firstItem = sourceItems[0] || {};
                const status = String(r.status || "pending");
                return {
                  id: r.id,
                  requestNumber: r.inquiryNumber || r.id,
                  customerId: r.customerId,
                  product: {
                    ...(getProductByCode(firstItem.productCode || r.productCode) || {}),
                    code: firstItem.productCode || r.productCode,
                    name: firstItem.productName || r.productName,
                  },
                  quantity: Number(r.requestedQty || sourceItems.reduce((sum: number, item: any) => sum + Number(item.quantity || 0), 0)),
                  items: sourceItems,
                  notes: r.notes,
                  date: new Date(r.createdAt).toLocaleDateString("fa-IR"),
                  status: status === "pending" || status === "reviewing"
                    ? "pending"
                    : status === "approved"
                      ? "approved"
                      : status === "rejected"
                        ? "rejected"
                        : status === "expired"
                          ? "expired"
                          : status === "converted_to_order"
                            ? "converted_to_order"
                            : "answered",
                  answeredPrice: r.answeredPrice == null ? undefined : Number(r.answeredPrice),
                  sepidarDocument: r.sepidarDocument || null,
                  subtotalAmount: r.subtotalAmount == null ? undefined : Number(r.subtotalAmount),
                  taxEnabled: r.taxEnabled === true,
                  taxPercent: r.taxPercent == null ? 0 : Number(r.taxPercent),
                  taxAmount: r.taxAmount == null ? 0 : Number(r.taxAmount),
                  paymentMethods: Array.isArray(r.paymentMethods) ? r.paymentMethods : ["transfer"],
                  paymentTerms: r.paymentTerms || "",
                  sellerInfo: r.sellerInfo || undefined,
                  customerDecision: r.customerDecision || null,
                  customerDecisionAt: r.customerDecisionAt || null,
                  quoteExternalReference: r.quoteExternalReference || null,
                  convertedOrderId: r.convertedOrderId || null,
                  priceValidityDate: r.priceValidityDate || null,
                };
              }),
          );
        else setInquiries([]);
      } catch {}
    };
    window.addEventListener("atlas-portal-content-updated", sync);
    sync();
    return () =>
      window.removeEventListener("atlas-portal-content-updated", sync);
  }, [currentUser?.id]);

  // Keep the customer order workspace in sync with CRM price responses.
  // CRM writes through the private API; this refreshes the customer's own scoped portal snapshot.
  useEffect(() => {
    if (!currentUser) return;
    const path = window.location.pathname;
    if (!path.startsWith("/consumer-dashboard") && !path.startsWith("/account")) return;
    const refresh = () => { void hydratePortal({ includeProducts: false }).catch(() => {}); };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const timer = window.setInterval(refresh, 20000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [currentUser?.id]);

  // Orders
  const [orders, setOrders] = useState<Order[]>(() => {
    try {
      const saved = durableStorage.getItem(ORDERS_STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return [];
  });

  useEffect(()=>{const update=()=>{if(!databaseStorageEnabled())return;setCart(JSON.parse(durableStorage.getItem(CART_STORAGE_KEY)||'[]'));setSavedForLater(JSON.parse(durableStorage.getItem(SAVED_STORAGE_KEY)||'[]'));setOrders(JSON.parse(durableStorage.getItem(ORDERS_STORAGE_KEY)||'[]'));};window.addEventListener('sanat-durable-hydrated',update);return()=>window.removeEventListener('sanat-durable-hydrated',update);},[]);

  // SMS logs
  const [smsLogs, setSmsLogs] = useState<SmsLog[]>(() => {
    try {
      const saved = durableStorage.getItem(SMS_STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return MOCK_SMS_LOGS;
  });

  // Stock overrides
  const [stockOverrides, setStockOverrides] = useState<Record<string, number>>(
    () => {
      try {
        const saved = durableStorage.getItem(STOCK_STORAGE_KEY);
        return saved ? JSON.parse(saved) : {};
      } catch {
        return {};
      }
    },
  );

  // Discounts and shipping
  const [appliedDiscount, setAppliedDiscount] = useState<DiscountCode | null>(
    null,
  );
  const [discountError, setDiscountError] = useState<string | null>(null);
  const [usedClubPoints, setUsedClubPoints] = useState<number>(0);
  const [selectedShippingId, setSelectedShippingId] =
    useState<string>("freight");

  // Sync to localStorage
  useEffect(() => {
    try {
      durableStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // ignore
    }
  }, [cart]);

  useEffect(() => {
    try {
      durableStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(savedForLater));
    } catch {
      // ignore
    }
  }, [savedForLater]);

  useEffect(() => {
    try {
      durableStorage.setItem(ORDERS_STORAGE_KEY, JSON.stringify(orders));
    } catch {
      // ignore
    }
  }, [orders]);

  useEffect(() => {
    try {
      durableStorage.setItem(SMS_STORAGE_KEY, JSON.stringify(smsLogs));
    } catch {
      // ignore
    }
  }, [smsLogs]);

  useEffect(() => {
    try {
      durableStorage.setItem(STOCK_STORAGE_KEY, JSON.stringify(stockOverrides));
    } catch {
      // ignore
    }
  }, [stockOverrides]);

  useEffect(() => {
    try {
      durableStorage.setItem(INQUIRY_STORAGE_KEY, JSON.stringify(allInquiries));
    } catch {
      // ignore
    }
  }, [allInquiries]);

  const getProductStock = (product: Product): number => {
    if (stockOverrides[product.code] !== undefined) {
      return stockOverrides[product.code];
    }
    return product.stock;
  };

  const addToCart = (
    product: Product,
    quantity = 1,
    options?: { forceCart?: boolean },
  ): boolean => {
    if (quoteCheckoutId) {
      showQuoteNotice("اقلام پیش‌فاکتور تأییدشده قفل هستند. برای تغییر اقلام، درخواست پیش‌فاکتور جدید ثبت کنید.", true);
      return false;
    }
    // Keep the legacy quick-action behaviour, but let the product detail page
    // explicitly add an inquiry-only SKU to the cart without silently submitting a quote.
    if (product.inquiryOnly && options?.forceCart !== true) {
      void submitInquiry(product, quantity)
        .then((result) => showQuoteNotice(`درخواست پیش‌فاکتور شما ثبت شد؛ شماره پیگیری ${result.requestNumber} است. وضعیت را در سفارش‌های من پیگیری کنید.`))
        .catch((error) => showQuoteNotice(
          error instanceof Error ? error.message : "ثبت درخواست پیش‌فاکتور انجام نشد.",
          true,
        ));
      return false;
    }
    if (!currentUser) {
      openAuthModal("/consumer-dashboard", "register");
      return false;
    }

    setCart((prev) => {
      const existing = prev.find((item) => item.product.code === product.code);
      if (existing) {
        return prev.map((item) =>
          item.product.code === product.code
            ? { ...item, quantity: item.quantity + quantity }
            : item,
        );
      }
      return [...prev, { product, quantity }];
    });

    const unitPrice =
      product.prices[priceLayer as keyof PriceTiers] || product.prices.retail;
    const pointsForThis = clubService.calculatePointsEarned(
      unitPrice * quantity,
      currentUser.clubTier,
    );
    if (unitPrice > 0) showClubPointsToast(pointsForThis, product.name);
    return true;
  };

  const removeFromCart = (productCode: string) => {
    if (quoteCheckoutId) {
      showQuoteNotice("اقلام پیش‌فاکتور تأییدشده قابل حذف یا تغییر نیستند.", true);
      return;
    }
    setCart((prev) => prev.filter((item) => item.product.code !== productCode));
  };

  const updateQuantity = (productCode: string, quantity: number) => {
    if (quoteCheckoutId) {
      showQuoteNotice("تعداد اقلام پیش‌فاکتور تأییدشده ثابت است.", true);
      return;
    }
    if (quantity <= 0) {
      removeFromCart(productCode);
      return;
    }
    setCart((prev) =>
      prev.map((item) =>
        item.product.code === productCode ? { ...item, quantity } : item,
      ),
    );
  };

  const saveForLater = (productCode: string) => {
    if (quoteCheckoutId) {
      showQuoteNotice("اقلام پیش‌فاکتور تأییدشده قابل انتقال یا تغییر نیستند.", true);
      return;
    }
    const item = cart.find((c) => c.product.code === productCode);
    if (!item) return;

    removeFromCart(productCode);
    setSavedForLater((prev) => {
      if (prev.some((p) => p.code === productCode)) return prev;
      return [item.product, ...prev];
    });
  };

  const moveToCartFromSaved = (product: Product) => {
    setSavedForLater((prev) => prev.filter((p) => p.code !== product.code));
    addToCart(product, 1);
  };

  const removeFromSaved = (productCode: string) => {
    setSavedForLater((prev) => prev.filter((p) => p.code !== productCode));
  };

  const clearCart = () => {
    setCart([]);
    setAppliedDiscount(null);
    setUsedClubPoints(0);
    setQuoteCheckoutId(null);
    durableStorage.removeItem(QUOTE_CHECKOUT_STORAGE_KEY);
  };

  const decideInquiry = async (inquiryId: string, decision: "accept" | "reject") => {
    if (!currentUser) throw new Error("برای پاسخ به پیش‌فاکتور وارد حساب شوید.");
    const result = await portalRequest({ action: "quote_decision", inquiryId, decision });
    await hydratePortal({ includeProducts: false });
    return result.inquiry as InquiryItem;
  };

  const addAcceptedQuoteToCart = (inquiryId: string): boolean => {
    const quote = inquiries.find((item) => item.id === inquiryId);
    if (!quote || quote.status !== "approved" || quote.customerDecision !== "accepted") {
      showQuoteNotice("ابتدا پیش‌فاکتور را تأیید کنید.", true);
      return false;
    }
    const validUntil = quote.priceValidityDate ? Date.parse(quote.priceValidityDate) : NaN;
    if (!Number.isFinite(validUntil) || validUntil <= Date.now()) {
      showQuoteNotice("اعتبار پیش‌فاکتور پایان یافته است. درخواست قیمت جدید ثبت کنید.", true);
      return false;
    }
    const lines = quote.items || [];
    if (!lines.length) {
      showQuoteNotice("اقلام پیش‌فاکتور قابل بازیابی نیستند.", true);
      return false;
    }
    const catalog = getManagedCatalogProducts();
    const quotedCart = lines.map((line) => {
      const code = String(line.productCode || "").trim();
      const family = getProductByCode(code) || catalog.find((candidate) =>
        (candidate.variants || []).some((variant: any) =>
          [variant.code, variant.accountingCode, variant.vitrinCode]
            .some((value) => String(value || "").trim().toLowerCase() === code.toLowerCase()),
        ),
      );
      const variant = family?.variants?.find((candidate: any) =>
        [candidate.code, candidate.accountingCode, candidate.vitrinCode]
          .some((value) => String(value || "").trim().toLowerCase() === code.toLowerCase()),
      );
      const price = Number(line.suggestedPrice ?? line.unitPriceToman);
      if (
        !family ||
        (String(family.code).toLowerCase() !== code.toLowerCase() && !variant) ||
        !Number.isSafeInteger(price) ||
        price < 0 ||
        !Number.isInteger(Number(line.quantity)) ||
        Number(line.quantity) < 1
      ) return null;
      const product = {
        ...family,
        code,
        name: line.productName || variant?.name || family.name,
        brand: line.brand || variant?.brand || family.brand,
        unit: line.unit || variant?.unit || family.unit,
        variantSize: line.variantSize || variant?.size,
        accountingCode: line.accountingCode || variant?.accountingCode,
        vitrinCode: line.vitrinCode || variant?.vitrinCode,
        technicalSpecs: line.technicalSpecs || variant?.technicalSpecs || family.technicalSpecs,
        images: variant?.images?.length ? variant.images : family.images,
        inquiryOnly: false,
        quotePriceLocked: true,
        prices: { ...family.prices, base: price, retail: price, wholesale: price, dealer: price },
      } as Product;
      return { product, quantity: Number(line.quantity) };
    });
    if (quotedCart.some((item) => item === null)) {
      showQuoteNotice("یکی از کالاهای پیش‌فاکتور در کاتالوگ فعلی قابل بازیابی نیست؛ با فروش تماس بگیرید.", true);
      return false;
    }
    if (cart.length) {
      const sameCart = cart.length === quotedCart.length && cart.every((item) =>
        quotedCart.some((quoted) => quoted!.product.code === item.product.code && quoted!.quantity === item.quantity),
      );
      if (!sameCart || (quoteCheckoutId && quoteCheckoutId !== inquiryId)) {
        showQuoteNotice("برای حفظ قیمت قطعی، ابتدا سفارش فعلی را ثبت کنید یا سبد خرید را خالی کنید.", true);
        return false;
      }
    }
    setAppliedDiscount(null);
    setDiscountError(null);
    setUsedClubPoints(0);
    setCart(quotedCart as CartItem[]);
    setQuoteCheckoutId(inquiryId);
    durableStorage.setItem(QUOTE_CHECKOUT_STORAGE_KEY, JSON.stringify({ customerId: currentUser?.id, inquiryId }));
    showQuoteNotice("اقلام با قیمت قطعی پیش‌فاکتور به سبد خرید اضافه شدند.");
    return true;
  };

  const applyDiscountCode = (codeStr: string): boolean => {
    setDiscountError(null);
    if (quoteCheckoutId) {
      setDiscountError("قیمت پیش‌فاکتور قطعی است و کد تخفیف دیگری روی آن اعمال نمی‌شود.");
      return false;
    }
    const cleanCode = codeStr.trim().toUpperCase();
    const found = MOCK_DISCOUNT_CODES.find(
      (dc) => dc.code.toUpperCase() === cleanCode,
    );

    if (!found) {
      setDiscountError("کد تخفیف واردشده نامعتبر است.");
      return false;
    }

    // Role check
    if (!found.applicableRoles.includes(activeRole)) {
      setDiscountError("این کد تخفیف برای سطح کاربری شما مجاز نیست.");
      return false;
    }

    // Special validation for WELCOME10 (first purchase only)
    if (cleanCode === "WELCOME10") {
      const userOrders = orders.filter(
        (o) => currentUser && o.customerId === currentUser.id,
      );
      if (userOrders.length > 0) {
        setDiscountError(
          "کد تخفیف WELCOME10 تنها برای اولین خرید اعضای جدید باشگاه معتبر است.",
        );
        return false;
      }
    }

    // Special validation for COMEBACK15 (inactive reactivation)
    if (cleanCode === "COMEBACK15") {
      const userOrders = orders.filter(
        (o) => currentUser && o.customerId === currentUser.id,
      );
      const inactivity = clubService.checkUserInactivity(userOrders);
      if (!inactivity.eligibleForComeback && userOrders.length > 0) {
        setDiscountError(
          "این کوپن ویژه بازفعال‌سازی مشتریان با سابقه عدم سفارش بیش از ۶۰ روز است.",
        );
        return false;
      }
    }

    // Min order check
    if (subtotalAmount < found.minOrder) {
      setDiscountError(
        `حداقل مبلغ سفارش برای اعمال این کد ${found.minOrder.toLocaleString("fa-IR")} تومان است.`,
      );
      return false;
    }

    setAppliedDiscount(found);
    return true;
  };

  const removeDiscountCode = () => {
    setAppliedDiscount(null);
    setDiscountError(null);
  };

  const setClubPointsUsage = (points: number) => {
    if (quoteCheckoutId) {
      showQuoteNotice("مبلغ پیش‌فاکتور قطعی است و با امتیاز باشگاه تغییر نمی‌کند.", true);
      return;
    }
    setUsedClubPoints(Math.max(0, points));
  };

  const submitInquiryItems = async (
    items: Array<{ product: Product; quantity: number }>,
  ): Promise<GuestQuoteSubmission> => {
    if (!currentUser) {
      openAuthModal(window.location.pathname + window.location.search);
      throw new Error("برای ثبت درخواست پیش‌فاکتور ابتدا وارد حساب کاربری شوید.");
    }

    const normalizedItems = items
      .map(({ product, quantity }) => ({
        productCode: String(product?.code || "").trim(),
        productName: String(product?.name || product?.code || "").trim(),
        quantity: Math.floor(Number(quantity)),
        unit: String(product?.unit || "عدد").trim(),
        accountingCode: product?.accountingCode ? String(product.accountingCode).trim() : undefined,
        vitrinCode: product?.vitrinCode ? String(product.vitrinCode).trim() : undefined,
        brand: product?.brand ? String(product.brand).trim() : undefined,
        variantSize: product?.variantSize ? String(product.variantSize).trim() : undefined,
        technicalSpecs: Array.isArray(product?.technicalSpecs) ? product.technicalSpecs : [],
      }))
      .filter(item => item.productCode && Number.isInteger(item.quantity) && item.quantity > 0)
      .sort((left, right) => left.productCode.localeCompare(right.productCode));

    if (!normalizedItems.length) throw new Error("برای ثبت پیش‌فاکتور، حداقل یک کالا و تعداد معتبر لازم است.");
    if (normalizedItems.length > 30) throw new Error("در هر درخواست پیش‌فاکتور حداکثر ۳۰ قلم کالا قابل ثبت است.");

    const fingerprint = JSON.stringify(normalizedItems);
    const requestKey = customerInquiryRequestKeys.current.get(fingerprint) || crypto.randomUUID();
    customerInquiryRequestKeys.current.set(fingerprint, requestKey);

    const data = await portalRequest({
      action: "inquiry",
      requestKey,
      items: normalizedItems,
    });
    const requestNumber = String(data?.inquiry?.inquiryNumber || data?.inquiry?.id || "").trim();
    if (!requestNumber)
      throw new Error("درخواست ارسال شد اما شماره پیگیری دریافت نشد؛ وضعیت را در سفارش‌های من بررسی کنید.");

    customerInquiryRequestKeys.current.delete(fingerprint);
    await hydratePortal({ includeProducts: false }).catch(() => undefined);
    return { requestNumber };
  };

  const submitInquiry = async (
    product: Product,
    quantity: number,
    _notes?: string,
  ): Promise<GuestQuoteSubmission> => submitInquiryItems([{ product, quantity }]);

  // Computations
  const itemCount = cart.reduce((acc, item) => acc + item.quantity, 0);

  const subtotalAmount = cart.reduce((acc, item) => {
    const unitPrice =
      item.product.prices[priceLayer as keyof PriceTiers] ||
      item.product.prices.retail;
    return acc + unitPrice * item.quantity;
  }, 0);

  const totalRetailAmount = cart.reduce((acc, item) => {
    return acc + item.product.prices.retail * item.quantity;
  }, 0);

  const b2bSavings = Math.max(0, totalRetailAmount - subtotalAmount);

  // Discount calculation
  let discountAmount = 0;
  if (!quoteCheckoutId && appliedDiscount) {
    const rawDiscount = Math.round(
      (subtotalAmount * appliedDiscount.discountPercent) / 100,
    );
    discountAmount = Math.min(rawDiscount, appliedDiscount.maxDiscount);
  }

  // Tier auto-discounts (Silver: 2%, Gold: 5%)
  const tierDiscountPercent = quoteCheckoutId ? 0 : portalContentService.getCartDiscountPercent(
    currentUser,
    subtotalAmount,
  );
  const tierDiscountAmount = Math.round(
    (subtotalAmount * tierDiscountPercent) / 100,
  );

  // Gold Tier has Free Shipping benefit
  const isFreeShippingByTier = false;
  const currentShipping =
    SHIPPING_METHODS.find((s) => s.id === selectedShippingId) ||
    SHIPPING_METHODS[0];
  const shippingCost = isFreeShippingByTier ? 0 : currentShipping.cost;

  // Club points: Each 1 point = 1,000 Tomans
  const clubPointsDiscount = quoteCheckoutId ? 0 : Math.min(
    Math.max(0, subtotalAmount - discountAmount - tierDiscountAmount),
    usedClubPoints * 1000,
  );

  const finalTotalAmount = quoteCheckoutId
    ? Number(quoteCheckout?.answeredPrice ?? subtotalAmount) + shippingCost
    : Math.max(
        0,
        subtotalAmount -
          discountAmount -
          tierDiscountAmount -
          clubPointsDiscount +
          shippingCost,
      );

  // Place order function
  const placeOrder = async (params: {
    address: Address;
    shippingMethod: ShippingMethod;
    paymentMethod: "online" | "transfer" | "credit";
    receiptImage?: string;
    receiptNumber?: string;
    bankName?: string;
    requestedDeliveryDate?: string;
    deliveryLocation?: { latitude: number; longitude: number };
    deliveryNotes?: string;
  }): Promise<Order> => {
    if (cart.some((item) => item.product.quotePriceLocked === true) && !quoteCheckoutId)
      throw new Error("شناسه پیش‌فاکتور تأییدشده در دسترس نیست؛ سفارش را از بخش سفارش‌های من دوباره به سبد خرید منتقل کنید.");
    if (quoteCheckoutId && !databaseStorageEnabled())
      throw new Error("خرید بر اساس پیش‌فاکتور تأییدشده فقط در پایگاه داده عملیاتی فعال است؛ سفارش آزمایشی ثبت نشد.");
    const delivery = { requestedDeliveryDate: params.requestedDeliveryDate || undefined, deliveryLocation: params.deliveryLocation, deliveryNotes: params.deliveryNotes?.trim() || undefined };
    if(databaseStorageEnabled()){
      const fingerprint=JSON.stringify({user:currentUser?.id,quoteId:quoteCheckoutId,items:cart.map(item=>({code:item.product.code,quantity:item.quantity})),address:params.address.id,shipping:params.shippingMethod.id,payment:params.paymentMethod,receiptNumber:params.receiptNumber || null,bankName:params.bankName || null,...delivery});
      if(checkoutRequest.current?.fingerprint!==fingerprint)checkoutRequest.current={fingerprint,key:crypto.randomUUID()};
      const res=await fetch('/api/checkout',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestKey:checkoutRequest.current.key,quoteId:quoteCheckoutId || undefined,items:cart.map(item=>({code:item.product.code,quantity:item.quantity})),addressId:params.address.id,shippingId:params.shippingMethod.id,paymentMethod:params.paymentMethod,receiptNumber:params.receiptNumber,bankName:params.bankName,...delivery})});
      const data=await res.json();if(!res.ok || !data.success)throw new Error(data.message || 'ثبت سفارش انجام نشد.');setOrders(previous=>[data.order,...previous]);clearCart();return data.order;
    }
    const orderNum = "ATLAS-1403-" + Math.floor(1000 + Math.random() * 9000);

    const orderItems: OrderItem[] = cart.map((item) => {
      const unitPrice =
        item.product.prices[priceLayer as keyof PriceTiers] ||
        item.product.prices.retail;
      return {
        productCode: item.product.code,
        productName: item.product.name,
        brand: item.product.brand,
        unit: item.product.unit,
        quantity: item.quantity,
        unitPrice,
        priceLayerUsed: priceLayer as keyof PriceTiers,
        totalPrice: unitPrice * item.quantity,
        image: item.product.images[0] || "",
      };
    });

    const isCredit = params.paymentMethod === "credit";
    const initialStatus: OrderStatus = isCredit ? "processing" : "registered";

    const newOrder: Order = {
      ...delivery,
      id: "ord-" + Date.now(),
      orderNumber: orderNum,
      customerId: currentUser ? currentUser.id : "guest-user",
      customerName:
        params.address.recipientName || currentUser?.fullName || "خریدار محترم",
      companyName: currentUser?.companyName,
      role: activeRole,
      items: orderItems,
      totalAmount: subtotalAmount,
      discountAmount: discountAmount + clubPointsDiscount,
      shippingCost: params.shippingMethod.cost,
      shippingMethod: params.shippingMethod.name,
      paymentMethod: params.paymentMethod,
      paymentStatus:
        params.paymentMethod === "online" ? "paid" : "pending_review",
      receiptImage: params.receiptImage,
      finalAmount: finalTotalAmount,
      status: initialStatus,
      createdAt:
        new Date().toLocaleDateString("fa-IR") +
        " - " +
        new Date().toLocaleTimeString("fa-IR", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      trackingCode: "ATLAS-TRK-" + Math.floor(100000 + Math.random() * 900000),
      shippingAddress: `${params.address.province}، ${params.address.city}، ${params.address.fullAddress}`,
      recipientName: params.address.recipientName,
      recipientPhone: params.address.recipientPhone,
      timeline: [
        {
          status: "registered",
          label: "ثبت سفارش در سیستم",
          date: "هم‌اکنون",
          description: isCredit
            ? "سفارش اعتباری ثبت شد و جهت تأیید سقف خرید به کارشناس مالی ارسال گردید."
            : "سفارش پرداخت و به واحد انبار مرکزی یزد ارسال شد.",
          completed: true,
          current: initialStatus === "registered",
        },
        {
          status: "processing",
          label: "آماده‌سازی و کنترل کیفی در انبار",
          description: "تطبیق گام و سایز تسمه‌ها و بسته‌بندی پالت‌های ارسالی",
          completed: false,
          current: initialStatus === "processing",
        },
        {
          status: "shipped",
          label: "تحویل به باربری / تیپاکس",
          description: "صدور بارنامه رسمی و ارسال شناسه رهگیری مرسوله",
          completed: false,
          current: false,
        },
        {
          status: "delivered",
          label: "تحویل به انباردار کارخانه",
          description: "تأیید رسید نهایی تحویل کالا در مقصد",
          completed: false,
          current: false,
        },
      ],
    };

    // Save order
    setOrders((prev) => [newOrder, ...prev]);

    // Generate SMS Log
    const newSms: SmsLog = {
      id: "sms-" + Date.now(),
      recipientPhone:
        params.address.recipientPhone || currentUser?.phone || "",
      template: "order_registered",
      message: `بازرگانی تسمه اطلس یزد: سفارش شما به شماره ${orderNum} با موفقیت ثبت شد و در صف آماده‌سازی انبار قرار گرفت.`,
      status: "delivered",
      sentAt:
        new Date().toLocaleDateString("fa-IR") +
        " - " +
        new Date().toLocaleTimeString("fa-IR", {
          hour: "2-digit",
          minute: "2-digit",
        }),
    };
    setSmsLogs((prev) => [newSms, ...prev]);

    // Decrease mock stock for each purchased item
    setStockOverrides((prev) => {
      const nextOverrides = { ...prev };
      cart.forEach((item) => {
        const currentStock = getProductStock(item.product);
        nextOverrides[item.product.code] = Math.max(
          0,
          currentStock - item.quantity,
        );
      });
      return nextOverrides;
    });

    // Reward club points for the order using clubService
    const pointsEarned = clubService.calculatePointsEarned(
      finalTotalAmount,
      currentUser?.clubTier,
    );
    if (pointsEarned > 0) {
      addClubPoints(pointsEarned);
    }

    // Clear cart
    clearCart();

    return newOrder;
  };

  return (
    <>
    <CartContext.Provider
      value={{
        cart,
        savedForLater,
        inquiries,
        quoteCheckoutId,
        quoteCheckout,
        decideInquiry,
        addAcceptedQuoteToCart,
        orders,
        smsLogs,
        appliedDiscount,
        discountError,
        usedClubPoints,
        selectedShippingId,
        stockOverrides,
        addToCart,
        addItem: addToCart,
        removeFromCart,
        updateQuantity,
        saveForLater,
        moveToCartFromSaved,
        removeFromSaved,
        clearCart,
        applyDiscountCode,
        removeDiscountCode,
        setClubPointsUsage,
        setSelectedShippingId,
        submitInquiry,
        submitInquiryItems,
        placeOrder,
        itemCount,
        subtotalAmount,
        totalRetailAmount,
        b2bSavings,
        discountAmount,
        tierDiscountPercent,
        tierDiscountAmount,
        isFreeShippingByTier,
        clubPointsDiscount,
        shippingCost,
        finalTotalAmount,
        getProductStock,
      }}
    >
      {children}
    </CartContext.Provider>
    {quoteNotice && (
      <div
        role={quoteNotice.error ? "alert" : "status"}
        className={`fixed bottom-4 left-4 right-4 sm:right-auto z-[120] max-w-md rounded-xl border px-4 py-3 text-sm font-semibold shadow-lg ${quoteNotice.error ? "border-red-200 bg-white text-red-700" : "border-emerald-200 bg-white text-emerald-800"}`}
        dir="rtl"
      >
        {quoteNotice.message}
      </div>
    )}
  </>);
};

export const useCart = () => {
  const context = useContext(CartContext);
  if (!context) throw new Error("useCart must be used within a CartProvider");
  return context;
};
