import { ProductImage } from "../components/product/ProductImage";
import { approvedQuoteCart } from "../utils/approvedQuoteCart";
import { QuoteShippingSelector } from '../components/portal/QuoteShippingSelector';
import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useCart, SHIPPING_METHODS } from "../context/CartContext";
import { useAuth } from "../context/AuthContext";
import { toPersianDigits, formatPrice } from "../utils/formatters";
import {
  Trash2,
  Bookmark,
  ShoppingBag,
  ArrowLeft,
  ShieldCheck,
  Award,
  AlertTriangle,
  Tag,
  CheckCircle2,
  Clock,
  RotateCcw,
  Sparkles,
  Layers,
  ChevronLeft,
} from "lucide-react";
import { PriceTiers } from "../types";

export const CartPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    cart,
    savedForLater,
    inquiries,
    quoteCheckoutId,
    quoteCheckout,
    removeFromCart,
    updateQuantity,
    saveForLater,
    moveToCartFromSaved,
    removeFromSaved,
    clearCart,
    appliedDiscount,
    discountError,
    applyDiscountCode,
    removeDiscountCode,
    usedClubPoints,
    setClubPointsUsage,
    selectedShippingId,
    setSelectedShippingId,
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
    submitInquiryItems,
  } = useCart();

  const { currentUser, roleTitle, priceLayer, activeRole, openAuthModal } =
    useAuth();
  const [discountInput, setDiscountInput] = useState("");
  const [useClubToggle, setUseClubToggle] = useState(false);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [quoteFeedback, setQuoteFeedback] = useState("");
  const [quoteFeedbackError, setQuoteFeedbackError] = useState(false);

  const isB2B =
    activeRole === "wholesale" ||
    activeRole === "dealer" ||
    activeRole === "admin";
  const quoteOnlyCartItems = cart.filter(item => item.product.inquiryOnly === true);
  const quoteShippingCost = SHIPPING_METHODS.find((method) => method.id === selectedShippingId)?.cost ?? shippingCost;

  const handleDiscountSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (discountInput.trim()) {
      const ok = applyDiscountCode(discountInput);
      if (ok) setDiscountInput("");
    }
  };

  const handleCartQuoteRequest = async () => {
    if (!quoteOnlyCartItems.length || quoteBusy) return;
    if (!currentUser) {
      openAuthModal("/cart");
      setQuoteFeedback("برای ثبت درخواست پیش‌فاکتور اقلام، ابتدا وارد حساب کاربری شوید.");
      setQuoteFeedbackError(true);
      return;
    }
    setQuoteBusy(true);
    setQuoteFeedback("");
    setQuoteFeedbackError(false);
    try {
      const result = await submitInquiryItems(quoteOnlyCartItems);
      quoteOnlyCartItems.forEach(item => removeFromCart(item.product.code));
      setQuoteFeedback(`درخواست پیش‌فاکتور شما ثبت شد. شماره پیگیری: ${result.requestNumber}. وضعیت در سفارش‌های من قابل پیگیری است.`);
      navigate(window.location.pathname.startsWith("/account") ? "/account?tab=orders_pricelist&filter=quote_pending" : "/consumer-dashboard?tab=orders&filter=quote_pending");
    } catch (error) {
      setQuoteFeedbackError(true);
      setQuoteFeedback(error instanceof Error ? error.message : "ثبت درخواست پیش‌فاکتور انجام نشد.");
    } finally {
      setQuoteBusy(false);
    }
  };

  const handleCheckoutProceed = () => {
    if (quoteOnlyCartItems.length) {
      setQuoteFeedbackError(true);
      setQuoteFeedback("ابتدا برای اقلام نیازمند استعلام، درخواست پیش‌فاکتور ثبت کنید.");
      return;
    }
    if (!currentUser) {
      openAuthModal("/checkout");
    } else {
      navigate("/checkout");
    }
  };

  const handleClubToggle = (checked: boolean) => {
    setUseClubToggle(checked);
    if (checked && currentUser) {
      // Allow using up to all available club points, capped by half of subtotal
      const maxPoints = Math.min(
        currentUser.clubPoints,
        Math.floor(subtotalAmount / 2000),
      );
      setClubPointsUsage(maxPoints);
    } else {
      setClubPointsUsage(0);
    }
  };

  const isEmpty =
    cart.length === 0 && savedForLater.length === 0 && inquiries.length === 0;

  if (quoteCheckoutId) {
    const official = approvedQuoteCart(quoteCheckout,currentUser?.id);
    const currencyLabel = official?.document.currency === 'IRR' ? 'ریال' : 'تومان';
    const money = (amount: number) => amount.toLocaleString('fa-IR') + ' ' + currencyLabel;
    return <section dir="rtl" className="max-w-3xl mx-auto my-6 space-y-4">
      <header className="flex items-center justify-between gap-3"><h1 className="text-lg font-black text-[#55565A]">سبد خرید پیش‌فاکتور</h1><button type="button" onClick={clearCart} className="text-xs text-red-700 underline">خارج کردن پیش‌فاکتور از سبد</button></header>
      {!official ? <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">پیش‌فاکتور در حال دریافت است یا اعتبار آن پایان یافته است. برای بررسی مجدد به سفارش‌های من مراجعه کنید.</div> :
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
        <div><p className="text-xs text-slate-500">سند رسمی سپیدار</p><p className="font-bold">شماره {official.document.number}</p></div>
        <div className="divide-y divide-slate-100">{official.document.lines.map((line,i)=><div key={line.sku+'-'+i} className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm"><div><p className="font-bold">{line.title}</p><p className="text-xs text-slate-500">{line.sku} · {line.quantity.toLocaleString('fa-IR')} {line.unit}</p></div><b className="tabular-nums">{money(line.totalAmount)}</b></div>)}</div>
        <div className="space-y-2 border-t pt-3 text-sm"><div className="flex justify-between"><span>جمع اقلام</span><span>{money(official.document.subtotal)}</span></div><div className="flex justify-between"><span>مالیات</span><span>{money(official.document.taxAmount)}</span></div><div className="flex justify-between font-black text-[#E56B1E]"><span>مبلغ رسمی پیش‌فاکتور</span><span>{money(official.document.totalAmount)}</span></div><p className="text-xs text-slate-500">هزینه ارسال هنوز محاسبه نشده است؛ مبلغ سند رسمی تغییر نمی‌کند.</p></div>
        <div className="rounded-lg bg-slate-50 p-3 text-xs leading-6"><strong>روش‌های پرداخت مجاز</strong><p>نقدی آنلاین</p>{official.policy.methods.includes('credit') && <p>اعتباری، مهلت {official.policy.creditDays} روز</p>}{official.policy.methods.includes('check') && <p>چکی، مهلت {official.policy.checkDays} روز</p>}</div>
        <QuoteShippingSelector key={quoteCheckoutId+':'+String(quoteCheckout?.revision)} quoteTotal={official.document.totalAmount} currency={official.document.currency} inquiryId={quoteCheckoutId} quoteRevision={Number(quoteCheckout?.revision)} policy={official.policy}/>
        <p role="status" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">ثبت درخواست پرداخت به حسابداری ارسال می‌شود. سفارش قطعی فقط پس از تعیین تکلیف پرداخت ایجاد خواهد شد.</p>
      </div>}
      <p className="text-xs text-slate-500">سبد درخواست‌های قبلی شما بدون تغییر حفظ شده است.</p>
    </section>;
  }

  if (isEmpty) {
    return (
      <div className="cart-empty bg-white rounded-[12px] border border-[#CBD2D8] p-12 text-center space-y-4 max-w-xl mx-auto shadow-sm my-6">
        <div className="w-16 h-16 bg-orange-50 text-[#E06518] rounded-full flex items-center justify-center mx-auto">
          <ShoppingBag className="w-8 h-8" />
        </div>
        <h1>سبد خرید شما هنوز خالی است</h1>
        <p className="text-xs text-[#777A7D] leading-relaxed">
          می‌توانید از طریق منوی دسته‌بندی‌ها یا جستجوی فنی کدهای تسمه و غلتک،
          اقلام مورد نیاز کارخانه یا واحد صنعتی خود را انتخاب نمایید.
        </p>
        <Link
          to="/products"
          className="inline-flex px-6 py-2.5 bg-[#E06518] hover:bg-[#C95210] text-white text-xs font-bold rounded-lg transition-colors shadow-sm"
        >
          مشاهده کاتالوگ محصولات
        </Link>
      </div>
    );
  }

  return (
    <div className="cart-page space-y-6">
      <div className="cart-steps" aria-label="مراحل خرید">
        <span>
          <b>۱</b>سبد خرید
        </span>
        <span>
          <b>۲</b>آدرس و ارسال
        </span>
        <span>
          <b>۳</b>تأیید سفارش
        </span>
      </div>
      {/* Breadcrumb & Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#CBD2D8]">
        <div>
          <nav className="flex items-center gap-2 text-xs text-[#777A7D] mb-1">
            <Link to="/" className="hover:text-[#E06518]">
              صفحه اصلی
            </Link>
            <ChevronLeft className="w-3.5 h-3.5" />
            <span className="text-[#55565A] font-bold">سبد خرید</span>
          </nav>
          <h1 className="text-xl font-black text-[#55565A] flex items-center gap-2">
            <ShoppingBag className="w-6 h-6 text-[#E06518]" />
            <span>{quoteCheckoutId ? "اقلام پیش‌فاکتور تأییدشده" : "سبد خرید شما"}</span>
            <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-orange-100 text-[#C95210]">
              {toPersianDigits(itemCount)} قلم کالا
            </span>
          </h1>
        </div>

        {cart.length > 0 && (
          <button
            onClick={clearCart}
            className="text-xs text-red-600 hover:text-red-700 hover:underline flex items-center gap-1 cursor-pointer self-start sm:self-auto"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{quoteCheckoutId ? "لغو خرید از پیش‌فاکتور" : "خالی کردن کل سبد"}</span>
          </button>
        )}
      </div>

      {quoteCheckoutId ? (
        <div className="rounded-xl border border-orange-200 bg-orange-50/70 px-4 py-3 text-xs leading-6 text-slate-700">
          <div className="font-black text-[#E06518]">خرید بر اساس پیش‌فاکتور تأییدشده</div>
          <div>شماره: <bdi dir="ltr">{quoteCheckout?.quoteExternalReference || quoteCheckout?.requestNumber || quoteCheckoutId}</bdi></div>
          <div>تعداد و قیمت اقلام ثابت است؛ تخفیف، کوپن و امتیاز باشگاه روی این پیش‌فاکتور اعمال نمی‌شود.</div>
          {quoteCheckout?.paymentTerms && <div>شرایط پرداخت: {quoteCheckout.paymentTerms}</div>}
        </div>
      ) : (
        <div className="cart-savings-info flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-[#E06518] shrink-0" />
            <span>
              قیمت‌های فعال حساب شما:{" "}
              <strong className="text-[#A96536] font-bold">لیست قیمت من</strong>
            </span>
          </div>
          {!quoteCheckoutId && b2bSavings > 0 && (
            <div className="text-emerald-400 font-bold bg-emerald-950/80 px-3 py-1 rounded border border-emerald-800 self-start sm:self-auto">
              صرفه‌جویی خرید: {formatPrice(b2bSavings)}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Main Column: Cart Items & Inquiries & Saved For Later */}
        <div className="lg:col-span-8 space-y-6">
          {/* Active Cart Items */}
          {cart.length > 0 ? (
            <div className="space-y-3">
              <h2 className="text-xs font-bold text-[#55565A] uppercase tracking-wider">
                اقلام سبد خرید ({toPersianDigits(cart.length)})
              </h2>

              {cart.map((item) => {
                const stock = getProductStock(item.product);
                const isOverStock = item.product.inquiryOnly !== true && item.quantity > stock;
                const unitPrice =
                  item.product.prices[priceLayer as keyof PriceTiers] ||
                  item.product.prices.retail;
                const lineTotal = unitPrice * item.quantity;

                return (
                  <div
                    key={item.product.code}
                    className={`cart-item-card bg-white rounded-[12px] border ${
                      isOverStock
                        ? "border-amber-300 ring-1 ring-amber-100"
                        : "border-[#CBD2D8]"
                    } p-4 shadow-sm space-y-3 transition-all`}
                  >
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                      {/* Product Thumb + Info */}
                      <div className="flex items-start gap-3.5 flex-1">
                        <div className="w-16 h-16 rounded-xl bg-slate-50 border border-[#CBD2D8] shrink-0 overflow-hidden flex items-center justify-center p-1">
                          {item.product.images[0] ? (
                            <ProductImage
                              src={item.product.images[0]}
                              alt={item.product.name}
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <Layers className="w-8 h-8 text-slate-300" />
                          )}
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            
                            {item.product.vitrinCode && (
                              <span className="font-mono text-[10px] text-[#C65A16]" dir="ltr">
                                ویترین: {item.product.vitrinCode}
                              </span>
                            )}
                            <span className="text-[11px] font-semibold text-[#777A7D]">
                              {item.product.brand}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              واحد: {item.product.unit}
                            </span>
                          </div>

                          <Link
                            to={`/product/${item.product.code}`}
                            className="font-bold text-xs sm:text-sm text-[#55565A] hover:text-[#E06518] line-clamp-2"
                          >
                            {item.product.name}
                          </Link>
                          {item.product.variantSize && (
                            <div className="text-[10px] font-semibold text-slate-500">
                              مدل انتخاب‌شده: {item.product.variantSize}
                            </div>
                          )}

                          <div className="text-[11px] text-[#777A7D]">
                            قیمت واحد:{" "}
                            <strong className="text-[#55565A]">
                              {item.product.inquiryOnly ? "نیازمند استعلام" : formatPrice(unitPrice)}
                            </strong>
                          </div>
                        </div>
                      </div>

                      {/* Quantity control + Line Total */}
                      <div className="flex items-center justify-between sm:justify-end gap-5 w-full sm:w-auto pt-3 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                        {quoteCheckoutId ? (
                          <div className="inline-flex items-center gap-2 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-xs font-bold text-[#A84D13]">
                            تعداد قطعی: {toPersianDigits(item.quantity)} {item.product.unit}
                            <span className="rounded bg-white px-2 py-0.5 text-[10px]">قفل‌شده</span>
                          </div>
                        ) : (
                          <div className="flex items-center border border-[#CBD2D8] rounded-xl overflow-hidden bg-slate-50">
                          <button
                            aria-label={`کاهش تعداد ${item.product.code}`}
                            onClick={() =>
                              updateQuantity(
                                item.product.code,
                                item.quantity - 1,
                              )
                            }
                            className="w-8 h-8 flex items-center justify-center hover:bg-slate-200 text-[#55565A] font-bold text-sm cursor-pointer transition-colors"
                          >
                            -
                          </button>
                          <input
                            type="number"
                            aria-label={`تعداد ${item.product.code}`}
                            min={1}
                            max={9999}
                            value={item.quantity}
                            onChange={(e) => {
                              const val = parseInt(e.target.value, 10);
                              updateQuantity(
                                item.product.code,
                                isNaN(val) ? 1 : val,
                              );
                            }}
                            className="w-12 h-8 text-center text-xs font-bold font-mono bg-white border-x border-[#CBD2D8] focus:outline-none"
                          />
                          <button
                            aria-label={`افزایش تعداد ${item.product.code}`}
                            onClick={() =>
                              updateQuantity(
                                item.product.code,
                                item.quantity + 1,
                              )
                            }
                            className="w-8 h-8 flex items-center justify-center hover:bg-slate-200 text-[#55565A] font-bold text-sm cursor-pointer transition-colors"
                          >
                            +
                          </button>
                        </div>
                        )}

                        {/* Line total */}
                        <div className="text-left min-w-[110px]">
                          <div className="text-sm font-black text-[#55565A]">
                            {item.product.inquiryOnly ? "پس از بررسی کارشناسی" : formatPrice(lineTotal)}
                          </div>
                          <div className="text-[10px] text-[#777A7D]">
                            {toPersianDigits(item.quantity)} {item.product.unit}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Stock Alert Warning if quantity > stock */}
                    {isOverStock && (
                      <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                        <div>
                          <strong>هشدار موجودی: </strong>
                          تعداد درخواستی شما ({toPersianDigits(item.quantity)})
                          بیش از موجودی فوری انبار یزد ({toPersianDigits(stock)}{" "}
                          {item.product.unit}) است.
                          <span className="text-[11px] text-amber-700 block mt-0.5">
                            تأمین مابقی تعداد کسری ظرف ۲۴ تا ۴۸ ساعت کاری از خط
                            کارخانه انجام می‌پذیرد.
                          </span>
                        </div>
                      </div>
                    )}

                    {!quoteCheckoutId && (
                      <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                        <button
                          type="button"
                          onClick={() => saveForLater(item.product.code)}
                          className="flex items-center gap-1 text-[#777A7D] hover:text-[#E06518] transition-colors cursor-pointer"
                        >
                          <Bookmark className="w-3.5 h-3.5" />
                          <span>ذخیره برای بعد</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => removeFromCart(item.product.code)}
                          className="flex items-center gap-1 text-slate-400 hover:text-red-600 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>حذف از سبد</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="bg-slate-50 border border-dashed border-slate-300 rounded-[12px] p-6 text-center text-xs text-[#777A7D]">
              سبد خرید جاری شما خالی است. اقلام زیر در وضعیت استعلام یا
              ذخیره‌شده قرار دارند.
            </div>
          )}

          {/* Inquiry Items Section (Distinct Row with "در انتظار استعلام") */}
          {inquiries.length > 0 && (
            <div className="bg-white rounded-[12px] border border-amber-200 p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between border-b border-amber-100 pb-2.5">
                <h3 className="font-bold text-xs sm:text-sm text-[#55565A] flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#F59E0B]" />
                  <span>
                    اقلام دارای وضعیت «در انتظار استعلام قیمت» (
                    {toPersianDigits(inquiries.length)})
                  </span>
                </h3>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                  در حال بررسی کارشناس
                </span>
              </div>
              <p className="text-[11px] text-[#777A7D]">
                این قطعات شامل تسمه‌ها یا قطعات خاص با سایزهای سفارشی هستند که
                پس از تعیین قیمت در انبار اطلس، مستقیماً به سبد خرید شما اضافه
                می‌شوند.
              </p>

              <div className="divide-y divide-slate-100">
                {inquiries.map((inq) => (
                  <div
                    key={inq.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-[#55565A] bg-slate-100 px-1.5 py-0.5 rounded">
                          {inq.product.vitrinCode || ''}
                        </span>
                        <span className="font-bold text-[#55565A]">
                          {inq.product.name}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#777A7D] mt-1">
                        تعداد درخواستی:{" "}
                        <strong className="text-[#55565A]">
                          {toPersianDigits(inq.quantity)}
                        </strong>{" "}
                        {inq.product.unit} | تاریخ: {inq.date}
                      </div>
                      {inq.notes && (
                        <div className="text-[10px] text-slate-500 italic mt-0.5">
                          یادداشت فنی: {inq.notes}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-3 self-end sm:self-auto">
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 bg-amber-50 px-2.5 py-1 rounded-full border border-amber-200">
                        <Clock className="w-3 h-3 animate-spin" />
                        <span>در انتظار استعلام</span>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Saved for Later Section */}
          {savedForLater.length > 0 && (
            <div className="bg-white rounded-[12px] border border-[#CBD2D8] p-5 shadow-sm space-y-3">
              <h3 className="font-bold text-xs sm:text-sm text-[#55565A] flex items-center gap-2 border-b border-[#CBD2D8] pb-2.5">
                <Bookmark className="w-4 h-4 text-[#E06518]" />
                <span>
                  ذخیره شده برای بعد ({toPersianDigits(savedForLater.length)}{" "}
                  کالا)
                </span>
              </h3>
              <p className="text-[11px] text-[#777A7D]">
                اقلامی که برای خریدهای آتی کنار گذاشته‌اید. هر زمان که مایل
                باشید می‌توانید آن‌ها را به سبد خرید منتقل کنید.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                {savedForLater.map((product) => {
                  const unitPrice =
                    product.prices[priceLayer as keyof PriceTiers] ||
                    product.prices.retail;
                  return (
                    <div
                      key={product.code}
                      className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1 flex-1 min-w-0">
                        <div className="font-mono text-[10px] text-[#777A7D]">
                          {product.vitrinCode || ''}
                        </div>
                        <div className="font-bold text-[#55565A] truncate">
                          {product.name}
                        </div>
                        <div className="text-orange-600 font-bold">
                          {formatPrice(unitPrice)}
                        </div>
                      </div>

                      <div className="flex flex-col gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveToCartFromSaved(product)}
                          className="px-2.5 py-1.5 bg-[#E06518] hover:bg-[#C95210] text-white rounded-lg font-bold text-[11px] flex items-center gap-1 cursor-pointer transition-colors shadow-xs"
                        >
                          <ShoppingBag className="w-3 h-3" />
                          <span>انتقال به سبد</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => removeFromSaved(product.code)}
                          className="text-[10px] text-slate-400 hover:text-red-600 transition-colors"
                        >
                          حذف
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Sidebar Summary & Discount / Shipping */}
        <div className="cart-summary-column lg:col-span-4 space-y-4">
          {quoteCheckoutId ? (
            <div className="rounded-xl border border-orange-200 bg-orange-50/70 p-4 text-xs leading-6 text-slate-700">
              <div className="font-bold text-[#E06518]">قیمت پیش‌فاکتور قطعی است</div>
              کد تخفیف یا امتیاز باشگاه نمی‌تواند مبلغ تأییدشده CRM را تغییر دهد.
            </div>
          ) : (
            <>
              <div className="bg-white rounded-[12px] border border-[#CBD2D8] p-4 shadow-sm space-y-3">
                <h3 className="font-bold text-xs text-[#55565A] flex items-center gap-1.5">
                  <Tag className="w-4 h-4 text-[#E06518]" />
                  <span>کد تخفیف همکاری / جشنواره</span>
                </h3>
                {appliedDiscount ? (
                  <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-bold text-emerald-800 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>کد {appliedDiscount.code} اعمال شد</span>
                      </div>
                      <div className="text-[11px] text-emerald-700 mt-0.5">
                        {appliedDiscount.discountPercent}٪ تخفیف (تا سقف{" "}
                        {formatPrice(appliedDiscount.maxDiscount)})
                      </div>
                    </div>
                    <button type="button" onClick={removeDiscountCode} className="text-xs text-red-600 hover:underline cursor-pointer">حذف کد</button>
                  </div>
                ) : (
                  <form onSubmit={handleDiscountSubmit} className="cart-discount-form space-y-2">
                    <div className="flex gap-1.5">
                      <input type="text" dir="ltr" value={discountInput} onChange={(e) => setDiscountInput(e.target.value)} placeholder="مثلاً ATLAS1366" className="flex-1 h-9 px-3 text-xs font-mono border border-[#CBD2D8] rounded-lg focus:outline-none focus:border-[#E06518] bg-slate-50 focus:bg-white uppercase" />
                      <button type="submit" className="px-3.5 h-9 bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs rounded-lg transition-colors cursor-pointer">ثبت</button>
                    </div>
                    {discountError && <p className="text-[11px] text-red-600">{discountError}</p>}
                    <p className="cart-discount-hint">اگر کد تخفیف دارید، اینجا وارد کنید.</p>
                  </form>
                )}
              </div>
            </>
          )}

          {/* Club Points Redemption Box */}
          {!quoteCheckoutId && currentUser && currentUser.clubPoints > 0 && (
            <div className="bg-white rounded-[12px] border border-[#CBD2D8] p-4 shadow-sm space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 font-bold text-[#55565A]">
                  <Sparkles className="w-4 h-4 text-[#E06518]" />
                  <span>استفاده از امتیاز باشگاه</span>
                </div>
                <span className="font-bold text-[#E06518]">
                  {toPersianDigits(currentUser.clubPoints)} امتیاز
                </span>
              </div>

              <label className="flex items-center gap-2 cursor-pointer p-2 rounded-lg bg-orange-50/60 border border-orange-100 hover:bg-orange-50 transition-colors">
                <input
                  type="checkbox"
                  checked={useClubToggle}
                  onChange={(e) => handleClubToggle(e.target.checked)}
                  className="rounded text-[#E06518]"
                />
                <span className="text-[11px] text-[#55565A]">
                  تبدیل امتیاز به تخفیف نقدی فاکتور (
                  {formatPrice(
                    Math.min(currentUser.clubPoints * 1000, subtotalAmount / 2),
                  )}{" "}
                  تخفیف)
                </span>
              </label>
            </div>
          )}

          {/* Shipping Method Selector in Cart */}
          <div className="bg-white rounded-[12px] border border-[#CBD2D8] p-4 shadow-sm space-y-2.5 text-xs">
            <h3 className="font-bold text-[#55565A] border-b border-slate-100 pb-2">
              برآورد روش و هزینه ارسال
            </h3>
            <div className="space-y-2">
              {SHIPPING_METHODS.map((m) => (
                <label
                  key={m.id}
                  className={`flex items-start justify-between p-2.5 rounded-lg border cursor-pointer transition-colors ${
                    selectedShippingId === m.id
                      ? "border-[#E06518] bg-orange-50/40 text-[#55565A]"
                      : "border-slate-200 hover:bg-slate-50 text-[#777A7D]"
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <input
                      type="radio"
                      name="shipping"
                      checked={selectedShippingId === m.id}
                      onChange={() => setSelectedShippingId(m.id)}
                      className="mt-0.5 text-[#E06518]"
                    />
                    <div>
                      <div className="font-bold text-[#55565A]">{m.name}</div>
                      <div className="text-[10px] text-[#777A7D]">
                        {m.estimatedTime}
                      </div>
                    </div>
                  </div>
                  <div className="text-left font-bold text-[#55565A] text-[11px]">
                    {m.cost === 0 ? "پس‌کرایه" : formatPrice(m.cost)}
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* Order Final Summary */}
          <div className="cart-total-card bg-white rounded-[12px] border border-[#CBD2D8] p-5 space-y-4">
            <h3 className="font-bold text-sm text-[#55565A] border-b border-[#CBD2D8] pb-2.5">
              خلاصه نهایی صورتحساب
            </h3>

            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between text-[#777A7D]">
                <span>جمع اقلام سبد:</span>
                <span className="font-bold text-[#55565A]">
                  {formatPrice(quoteCheckout?.subtotalAmount ?? subtotalAmount)}
                </span>
              </div>
              {quoteCheckoutId && quoteCheckout && (
                <div className="flex items-center justify-between text-[#777A7D]">
                  <span>{quoteCheckout.taxEnabled ? `مالیات ${quoteCheckout.taxPercent ?? 10}٪` : "مالیات"}</span>
                  <span className="font-bold text-[#55565A]">{formatPrice(quoteCheckout.taxAmount ?? 0)}</span>
                </div>
              )}

              {!quoteCheckoutId && isB2B && (
                <div className="flex items-center justify-between text-[#777A7D]">
                  <span>مجموع طبق نرخ مصرف‌کننده:</span>
                  <span className="font-mono line-through">
                    {formatPrice(totalRetailAmount)}
                  </span>
                </div>
              )}

              {!quoteCheckoutId && b2bSavings > 0 && (
                <div className="flex items-center justify-between text-emerald-600 font-bold">
                  <span>صرفه‌جویی خرید:</span>
                  <span>- {formatPrice(b2bSavings)}</span>
                </div>
              )}

              {!quoteCheckoutId && discountAmount > 0 && (
                <div className="flex items-center justify-between text-emerald-600 font-bold">
                  <span>تخفیف کوپن:</span>
                  <span>- {formatPrice(discountAmount)}</span>
                </div>
              )}

              {!quoteCheckoutId && tierDiscountAmount > 0 && (
                <div className="flex items-center justify-between text-emerald-600 font-bold">
                  <span>
                    تخفیف سبد خرید ({toPersianDigits(tierDiscountPercent)}٪):
                  </span>
                  <span>- {formatPrice(tierDiscountAmount)}</span>
                </div>
              )}

              {!quoteCheckoutId && clubPointsDiscount > 0 && (
                <div className="flex items-center justify-between text-orange-600 font-bold">
                  <span>تخفیف امتیاز باشگاه:</span>
                  <span>- {formatPrice(clubPointsDiscount)}</span>
                </div>
              )}

              <div className="flex items-center justify-between text-[#777A7D]">
                <span>هزینه حمل و ارسال:</span>
                <span className="font-bold text-[#55565A]">
                  {quoteCheckoutId
                    ? quoteShippingCost === 0 ? "پس‌کرایه به مقصد" : formatPrice(quoteShippingCost)
                    : isFreeShippingByTier ? (
                      <span className="text-emerald-600 font-bold">
                        رایگان (مزیت سطح طلایی باشگاه)
                      </span>
                    ) : shippingCost === 0 ? (
                      "پس‌کرایه به مقصد"
                    ) : (
                      formatPrice(shippingCost)
                    )}
                </span>
              </div>

              <div className="border-t border-[#CBD2D8] pt-3 flex items-baseline justify-between">
                <span className="font-bold text-sm text-[#55565A]">
                  مبلغ نهایی فاکتور:
                </span>
                <div className="text-xl font-black text-[#E06518]">
                  {formatPrice(quoteCheckout ? Number(quoteCheckout.answeredPrice || 0) + quoteShippingCost : finalTotalAmount)}
                </div>
              </div>
            </div>

            {quoteOnlyCartItems.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-2.5">
                <div className="font-bold text-xs text-amber-900">
                  {toPersianDigits(quoteOnlyCartItems.length)} قلم کالا نیازمند استعلام قیمت است
                </div>
                <p className="text-[11px] leading-6 text-amber-800">
                  این اقلام پس از بررسی مشخصات و موجودی توسط کارشناسان، قیمت‌گذاری می‌شوند. پس از ورود به حساب کاربری، می‌توانید درخواست پیش‌فاکتور همه آن‌ها را یکجا ارسال و در سفارش‌های من پیگیری کنید.
                </p>
                <button
                  type="button"
                  disabled={quoteBusy}
                  onClick={() => void handleCartQuoteRequest()}
                  className="w-full h-10 rounded-lg bg-[#E06518] hover:bg-[#C95210] disabled:opacity-50 text-white text-xs font-bold transition-colors"
                >
                  {quoteBusy ? "در حال ثبت پیش‌فاکتور…" : "ثبت پیش‌فاکتور اقلام استعلامی"}
                </button>
              </div>
            )}
            {quoteFeedback && (
              <p role={quoteFeedbackError ? "alert" : "status"} className={`rounded-lg border p-3 text-[11px] leading-6 ${quoteFeedbackError ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>
                {quoteFeedback}
              </p>
            )}

            {/* Orange Button: ادامه فرایند خرید */}
            <button
              type="button"
              onClick={handleCheckoutProceed}
              disabled={cart.length === 0 || quoteOnlyCartItems.length > 0}
              className="w-full h-12 bg-[#E06518] hover:bg-[#C95210] disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs sm:text-sm rounded-xl transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>ادامه فرایند خرید و ثبت آدرس</span>
              <ArrowLeft className="w-4 h-4" />
            </button>

            {!currentUser && (
              <p className="text-center text-[10px] text-[#777A7D]">
                کاربر مهمان گرامی، برای ادامه خرید، وارد حساب خود شوید.
              </p>
            )}

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-[11px] text-[#777A7D] space-y-1">
              <div className="flex items-center gap-1 font-bold text-[#55565A]">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>گارانتی اصالت و سلامت فیزیکی قطعات اطلس</span>
              </div>
              <p>
                تضمین تعویض تا ۷ روز در صورت مغایرت فنی یا مشخصات با دیتاشیت
                رسمی کارخانه SWR و FORZA.
              </p>
            </div>
          </div>
        </div>
      </div>
      {cart.length > 0 && (
        <div className="cart-mobile-total">
          <div>
            <small>جمع سبد خرید</small>
            <strong>{formatPrice(finalTotalAmount)}</strong>
          </div>
          <button
            type="button"
            onClick={() => quoteOnlyCartItems.length ? void handleCartQuoteRequest() : handleCheckoutProceed()}
            disabled={quoteBusy}
          >
            {quoteOnlyCartItems.length
              ? (quoteBusy ? "در حال ثبت پیش‌فاکتور…" : "ثبت پیش‌فاکتور")
              : "ادامه خرید"}
            <ArrowLeft size={15} className="inline mr-2" />
          </button>
        </div>
      )}
    </div>
  );
};
