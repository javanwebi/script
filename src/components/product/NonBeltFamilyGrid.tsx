import React, { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  Cog,
  LoaderCircle,
  RotateCcw,
  Search,
  FileText,
  X,
  ZoomIn,
} from 'lucide-react';
import type { Product } from '../../types';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { customerQuoteOrdersPath, isValidQuoteQuantity, MAX_QUOTE_QUANTITY } from '../../utils/customerQuoteNavigation';
import { useCatalogPanelMode } from '../../hooks/useCatalogPanelMode';
import { Modal } from '../ui/Modal';
import { formatPrice, toPersianDigits } from '../../utils/formatters';
import {
  buildNonBeltGridItems,
  filterNonBeltGridItems,
  getCleanVariantSpecs,
  getNonBeltFamilyReferenceImages,
  canShareNonBeltFamilyPhoto,
  type NonBeltGridItem,
} from '../../utils/nonBeltFamilyDisplay';

interface NonBeltFamilyGridProps {
  product: Product;
  categorySlug: string;
  categoryTitle: string;
  initialHighlightCode?: string;
  /** Render only the addressed SKU when the URL itself is a SKU code. */
  singleSkuMode?: boolean;
  showPrices?: boolean;
}

const PAGE_STEP = 24;

export const NonBeltFamilyGrid: React.FC<NonBeltFamilyGridProps> = ({
  product,
  categorySlug,
  categoryTitle,
  initialHighlightCode = '',
  singleSkuMode = false,
  showPrices,
}) => {
  const navigate = useNavigate();
  const { submitInquiryItems } = useCart();
  const { currentUser, openAuthModal } = useAuth();
  const [panelMode] = useCatalogPanelMode();
  const canShowPrices = showPrices ?? panelMode;
  const location = useLocation();
  const productPathPrefix = location.pathname.startsWith('/consumer-dashboard/')
    ? '/consumer-dashboard/product/'
    : location.pathname.startsWith('/account/')
      ? '/account/product/'
      : '/product/';
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_STEP);
  const [previewItem, setPreviewItem] = useState<NonBeltGridItem | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [quoteFeedback, setQuoteFeedback] = useState<string | null>(null);

  const familyReferenceImages = useMemo(
    () => getNonBeltFamilyReferenceImages(product),
    [product.galleryImages, product.images, product.imageScope, product.variants],
  );
  const allowSiblingPhotoFallback = canShareNonBeltFamilyPhoto(product);
  const allItems = useMemo(
    () =>
      buildNonBeltGridItems(
        product.variants || [],
        product.name,
        product.prices?.retail || 0,
        familyReferenceImages,
        allowSiblingPhotoFallback,
      ),
    [product.variants, product.name, product.prices?.retail, familyReferenceImages, allowSiblingPhotoFallback],
  );
  const selectedSkuItem = useMemo(
    () => allItems.find(item => item.variant.code.toLowerCase() === initialHighlightCode.toLowerCase()) || null,
    [allItems, initialHighlightCode],
  );

  const uniquePhotoCount = useMemo(
    () => allItems.filter((item) => item.hasRealPhoto).length,
    [allItems],
  );
  const familyReferenceImage = familyReferenceImages[0] ||
    allItems.find(item => item.hasRealPhoto && item.uniqueImageUrl)?.uniqueImageUrl || '';

  const filteredItems = useMemo(
    () => filterNonBeltGridItems(allItems, searchQuery),
    [allItems, searchQuery],
  );

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount],
  );

  const quantityFor = (code: string) => Math.max(1, Math.floor(Number(quantities[code] || 1)));
  const setSkuQuantity = (code: string, value: number) => {
    setQuantities((previous) => ({ ...previous, [code]: Math.max(1, Math.min(MAX_QUOTE_QUANTITY, Math.floor(value || 1))) }));
  };
  const handleRequestQuote = async (item: NonBeltGridItem, quantity: number) => {
    const { variant, displayTitle, uniqueImageUrl } = item;
    if (busyCode) return;
    if (!isValidQuoteQuantity(quantity)) {
      setQuoteFeedback('تعداد کالا معتبر نیست.');
      return;
    }
    setBusyCode(variant.code);
    setQuoteFeedback(null);
    const quoteProduct: Product = {
      ...product,
      code: variant.code,
      name: displayTitle,
      brand: variant.brand || product.brand,
      unit: variant.unit || product.unit || 'عدد',
      accountingCode: variant.accountingCode || (variant.code.startsWith('OWNER-') ? undefined : variant.code),
      vitrinCode: variant.vitrinCode,
      vitrinCodeAliases: variant.vitrinCodeAliases || [],
      variantSize: variant.size,
      technicalSpecs: variant.technicalSpecs || [],
      images: uniqueImageUrl ? [uniqueImageUrl] : [],
      image: uniqueImageUrl || undefined,
      inquiryOnly: true,
    };
    try {
      const result = await submitInquiryItems([{ product: quoteProduct, quantity }]);
      setQuoteFeedback(`درخواست پیش‌فاکتور ${result.requestNumber} ثبت شد.`);
      if (currentUser && ['retail', 'wholesale', 'dealer'].includes(currentUser.role))
        navigate(customerQuoteOrdersPath(currentUser));
    } catch (error) {
      if (error instanceof Error && 'status' in error && error.status === 401)
        openAuthModal(window.location.pathname + window.location.search);
      setQuoteFeedback(error instanceof Error ? error.message : 'ثبت درخواست پیش‌فاکتور انجام نشد.');
    } finally {
      setBusyCode(null);
    }
  };

  if (singleSkuMode && selectedSkuItem) {
    const { variant, uniqueImageUrl, displayTitle, specSummary, unitPrice } = selectedSkuItem;
    const specs = getCleanVariantSpecs(variant);
    const stockLabel = variant.stockKnown === true
      ? (Number(variant.stock || 0) > 0 ? 'موجود در انبار' : 'ناموجود')
      : 'موجودی نیازمند استعلام';

    return (
      <div className="min-h-[70vh] bg-[#F8FAFC] py-4 pb-[190px] sm:py-8 lg:pb-12" dir="rtl" data-testid="nonbelt-sku-detail">
        <div className="mx-auto max-w-[1180px] px-3.5 sm:px-6 space-y-4 sm:space-y-6">
          <nav aria-label="مسیر صفحه" className="flex items-center gap-1.5 text-xs text-slate-500 overflow-x-auto whitespace-nowrap">
            <Link to="/categories" className="hover:text-[#E06518]">دسته‌بندی‌ها</Link>
            <ChevronLeft className="w-3.5 h-3.5 shrink-0 text-slate-400" />
            <Link to={`/category/${encodeURIComponent(categorySlug)}`} className="hover:text-[#E06518]">{categoryTitle}</Link>
            <ChevronLeft className="w-3.5 h-3.5 shrink-0 text-slate-400" />
            <Link to={productPathPrefix + encodeURIComponent(product.code)} className="hover:text-[#E06518]">{product.name}</Link>
            <ChevronLeft className="w-3.5 h-3.5 shrink-0 text-slate-400" />
            <span className="font-bold text-slate-900">{displayTitle}</span>
          </nav>

          <section className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-6 shadow-xs">
            <div className="mb-4 flex items-center justify-between gap-3">
              <Link
                to={productPathPrefix + encodeURIComponent(product.code)}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:border-[#E06518] hover:text-[#E06518]"
              >
                <ChevronLeft className="h-4 w-4" />
                بازگشت به خانواده {product.name}
              </Link>
              <span className="rounded-full bg-orange-50 px-3 py-1 text-[11px] font-bold text-[#E06518]">صفحه SKU</span>
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-8">
              <div className="flex min-h-[260px] items-center justify-center overflow-hidden rounded-2xl border border-slate-100 bg-[#F8FAFC] p-4 sm:min-h-[420px]">
                {uniqueImageUrl ? (
                  <img
                    src={uniqueImageUrl}
                    alt={displayTitle}
                    loading="eager"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="max-h-[54vh] w-full object-contain"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-3 text-center text-slate-400">
                    <Cog className="h-10 w-10" aria-hidden="true" />
                    <span className="text-xs font-semibold">تصویر اختصاصی برای این SKU ثبت نشده است</span>
                    <span className="text-xs text-slate-500">{variant.size ? `ابعاد ${variant.size}` : 'مشخصات تصویری در حال تکمیل'}</span>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-4">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-500">{categoryTitle} · {product.name}</p>
                  <h1 className="text-xl font-black leading-8 text-slate-900 sm:text-2xl">{displayTitle}</h1>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {variant.vitrinCode && (
                      <>
                        <span className="rounded-lg bg-slate-100 px-3 py-2 text-slate-600">کد ویترین</span>
                        <strong className="rounded-lg bg-orange-50 px-3 py-2 font-mono font-bold text-[#C85612]" dir="ltr">{variant.vitrinCode}</strong>
                      </>
                    )}
                    {variant.size && <span className="rounded-lg bg-orange-50 px-3 py-2 font-semibold text-[#C85612]">{variant.size}</span>}
                  </div>
                  <p className="text-xs font-semibold text-slate-500">{stockLabel}</p>
                </div>

                {specs.length > 0 ? (
                  <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
                    {specs.map((spec, index) => (
                      <div key={`${spec.key}-${index}`} className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs">
                        <span className="text-slate-500">{spec.key}</span>
                        <strong className="text-slate-800">{spec.value}</strong>
                      </div>
                    ))}
                  </div>
                ) : specSummary ? (
                  <p className="rounded-xl bg-slate-50 p-3 text-xs leading-6 text-slate-600">{specSummary}</p>
                ) : null}

                {canShowPrices && unitPrice > 0 && (
                  <p className="text-lg font-black text-slate-900 tabular-nums">
                    {formatPrice(unitPrice)} <span className="text-xs font-semibold text-slate-500">تومان</span>
                  </p>
                )}

                <div className="mt-auto flex items-center gap-3">
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-600">
                    تعداد
                    <input type="number" min={1} max={100000} value={quantityFor(variant.code)}
                      onChange={(event) => setSkuQuantity(variant.code, Number(event.target.value))}
                      className="h-10 w-20 rounded-lg border border-slate-200 bg-white px-2 text-center font-bold" />
                  </label>
                  <button type="button" disabled={busyCode === variant.code}
                    onClick={() => void handleRequestQuote(selectedSkuItem, quantityFor(variant.code))}
                    className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#E56B1E] px-4 text-xs font-black text-white hover:bg-[#c85612] disabled:opacity-50">
                    {busyCode === variant.code ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
                    ثبت درخواست پیش‌فاکتور
                  </button>
                </div>
                {quoteFeedback && <p role="status" className="mt-2 text-xs text-[#E56B1E]">{quoteFeedback}</p>}
              </div>
            </div>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[70vh] bg-[#F8FAFC] py-6 pb-[190px] sm:py-8 lg:pb-12" dir="rtl">
      <div className="mx-auto max-w-[1320px] px-4 sm:px-6 space-y-6">
        {/* Clean Breadcrumb */}
        <nav
          aria-label="مسیر صفحه"
          className="flex items-center gap-1.5 text-xs text-slate-500 overflow-x-auto whitespace-nowrap"
        >
          <Link to="/" className="hover:text-[#E06518] transition-colors">
            صفحه اصلی
          </Link>
          <ChevronLeft className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <Link to="/categories" className="hover:text-[#E06518] transition-colors">
            دسته‌بندی‌ها
          </Link>
          {categorySlug && (
            <>
              <ChevronLeft className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <Link
                to={`/category/${encodeURIComponent(categorySlug)}`}
                className="hover:text-[#E06518] transition-colors"
              >
                {categoryTitle}
              </Link>
            </>
          )}
          <ChevronLeft className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span className="font-semibold text-slate-900">{product.name}</span>
        </nav>

        {/* Minimal Industrial Family Header */}
        <header className="rounded-2xl border border-slate-200 bg-white px-4 py-4 sm:px-7 sm:py-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {familyReferenceImage && (
              <figure className="w-[88px] shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-1.5">
                <img
                  src={familyReferenceImage}
                  alt={`تصویر مرجع خانواده ${product.name}`}
                  loading="eager"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="h-[62px] w-full object-contain"
                />
                <figcaption className="pt-1 text-center text-[9px] font-semibold text-slate-500">تصویر مرجع خانواده</figcaption>
              </figure>
            )}
            <div className="space-y-1.5 min-w-0">
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight text-balance">
                {product.name}
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>{categoryTitle}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums font-medium text-slate-700">
                  {toPersianDigits(allItems.length)} کد کالا
                </span>
                {uniquePhotoCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums text-slate-600">
                      {toPersianDigits(uniquePhotoCount)} کد با تصویر معتبر
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Single Clean Quick Search inside Family */}
          <div className="relative w-full md:w-80 shrink-0">
            <Search
              className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setVisibleCount(PAGE_STEP);
              }}
              placeholder={`جستجوی کد یا سایز در ${product.name}...`}
              aria-label={`جستجوی کد کالا در ${product.name}`}
              className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/70 pr-10 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#E06518] focus:outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="پاک کردن جستجو"
                className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </header>

        {/* Clean Card-by-Card SKU Grid */}
        {filteredItems.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white py-14 px-6 text-center space-y-3">
            <p className="text-sm font-bold text-slate-900">
              کد کالایی مطابق جستجوی شما در خانواده «{product.name}» پیدا نشد.
            </p>
            <p className="text-xs text-slate-500">
              عبارت جستجو را کوتاه‌تر وارد کنید یا همه کدهای این خانواده را ببینید.
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#E06518] px-4 py-2 text-xs font-bold text-white hover:bg-[#c85612] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>نمایش همه کدها</span>
            </button>
          </div>
        ) : (
          <>
            {quoteFeedback && <p role="alert" className="rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-700">{quoteFeedback}</p>}
            <section
              aria-label={`کدهای کالای ${product.name}`}
              data-testid="nonbelt-sku-grid"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5"
            >
              {visibleItems.map((item) => {
                const { variant, uniqueImageUrl, displayTitle, specSummary, unitPrice } = item;
                const imgBroken = Boolean(failedImages[variant.code]);
                const showPhoto = Boolean(uniqueImageUrl && !imgBroken);
                const isHighlighted =
                  Boolean(initialHighlightCode) &&
                  variant.code.toLowerCase() === initialHighlightCode.toLowerCase();

                return (
                  <article
                    key={variant.code}
                    data-testid="nonbelt-sku-card"
                    className={`group flex flex-col overflow-hidden rounded-2xl border bg-white transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${
                      isHighlighted
                        ? 'border-[#E06518] ring-2 ring-[#E06518]/15'
                        : 'border-slate-200/90 hover:border-slate-300'
                    }`}
                  >
                    {/* 4:3 Pure White Image Canvas */}
                    <button
                      type="button"
                      onClick={() => setPreviewItem(item)}
                      aria-label={`بزرگ‌نمایی و مشخصات ${displayTitle}`}
                      className="relative aspect-[4/3] w-full bg-white border-b border-slate-100 flex items-center justify-center overflow-hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#E06518]"
                    >
                      {showPhoto ? (
                        <>
                          <img
                            src={uniqueImageUrl!}
                            alt={displayTitle}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedImages((prev) => ({ ...prev, [variant.code]: true }))
                            }
                            className="w-full h-full object-contain p-5 transition-transform duration-200 group-hover:scale-[1.04]"
                          />
                          <span
                            aria-hidden="true"
                            className="absolute bottom-2.5 left-2.5 w-7 h-7 rounded-lg bg-slate-900/5 text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity grid place-items-center"
                          >
                            <ZoomIn className="w-3.5 h-3.5" />
                          </span>
                        </>
                      ) : (
                        <div className="w-full h-full bg-[#F8FAFC] flex flex-col items-center justify-center gap-2.5 px-4 text-center">
                          <div className="w-12 h-12 rounded-xl border border-slate-200 bg-white text-slate-400 grid place-items-center">
                            <Cog className="w-5 h-5 stroke-[1.6]" aria-hidden="true" />
                          </div>
                          <span className="text-[11px] font-semibold text-slate-500">
                            {variant.size ? `ابعاد ${variant.size}` : 'تصویر مرجع در حال تکمیل'}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            برای این مدل تصویر اختصاصی ثبت نشده است
                          </span>
                        </div>
                      )}
                      {item.imageScope === 'family' && (
                        <span className="absolute top-2.5 right-2.5 rounded-lg border border-slate-200 bg-white/95 px-2 py-1 text-[9px] font-bold text-slate-600 shadow-sm">
                          تصویر مرجع خانواده
                        </span>
                      )}
                    </button>

                    {/* Clean Minimal Content */}
                    <div className="flex flex-1 flex-col p-4 gap-3">
                      <div className="space-y-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewItem(item)}
                          className="text-right text-[14px] font-bold text-slate-900 leading-6 line-clamp-2 hover:text-[#E06518] transition-colors cursor-pointer"
                        >
                          {displayTitle}
                        </button>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                          {variant.vitrinCode && (
                            <span className="truncate">
                              کد ویترین:{' '}
                              <strong dir="ltr" className="font-mono tabular-nums font-semibold text-[#C85612]">
                                {variant.vitrinCode}
                              </strong>
                            </span>
                          )}

                        </div>

                        {specSummary && (
                          <p className="text-[11px] text-slate-500 line-clamp-1">
                            {specSummary}
                          </p>
                        )}
                      </div>

                      {/* Price Line (when commercial price exists) */}
                      {canShowPrices && unitPrice > 0 && (
                        <div className="text-sm font-black text-slate-900 tabular-nums">
                          {formatPrice(unitPrice)}{' '}
                          <span className="text-[11px] font-medium text-slate-500">تومان</span>
                        </div>
                      )}

                      <div className="mt-auto space-y-2 pt-1">
                        <Link
                          to={productPathPrefix + encodeURIComponent(variant.code)}
                          className="w-full h-10 rounded-xl border border-orange-200 bg-orange-50 hover:bg-orange-100 px-4 text-xs font-bold text-[#A84C14] flex items-center justify-center gap-2 transition-colors"
                        >
                          <span>مشاهده محصول مستقل و مشخصات SKU</span>
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </Link>
<div className="flex items-center gap-2">
                          <label className="flex items-center gap-1 text-[10px] font-bold text-slate-500">
                            تعداد
                            <input type="number" min={1} max={100000} value={quantityFor(variant.code)}
                              onChange={(event) => setSkuQuantity(variant.code, Number(event.target.value))}
                              className="h-9 w-16 rounded-lg border border-slate-200 bg-white px-1 text-center text-xs font-bold" />
                          </label>
                          <button type="button" disabled={busyCode === variant.code}
                            onClick={() => void handleRequestQuote(item, quantityFor(variant.code))}
                            className="flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-[#E56B1E] px-3 text-[11px] font-black text-white transition-colors hover:bg-[#c85612] disabled:opacity-50">
                            {busyCode === variant.code ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
                            ثبت پیش‌فاکتور
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </section>

            {/* Load More Button for Large Families */}
            {filteredItems.length > visibleCount && (
              <div className="flex flex-col items-center gap-2 pt-2">
                <p className="text-xs text-slate-500 tabular-nums">
                  نمایش {toPersianDigits(visibleItems.length)} از{' '}
                  {toPersianDigits(filteredItems.length)} کد کالا
                </p>
                <button
                  type="button"
                  onClick={() => setVisibleCount((c) => c + PAGE_STEP)}
                  className="h-10 rounded-xl border border-slate-300 bg-white px-6 text-xs font-bold text-slate-800 hover:border-[#E06518] hover:text-[#E06518] transition-colors cursor-pointer"
                >
                  نمایش کدهای بیشتر ({toPersianDigits(filteredItems.length - visibleItems.length)}{' '}
                  کد باقی‌مانده)
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Clean Enlarged Preview & Specs Modal */}
      {previewItem && (
        <Modal
          isOpen={Boolean(previewItem)}
          onClose={() => setPreviewItem(null)}
          title={previewItem.displayTitle}
        >
          <div className="space-y-5" dir="rtl">
            <div className="aspect-[4/3] w-full rounded-xl border border-slate-200 bg-white flex items-center justify-center overflow-hidden p-6">
              {previewItem.uniqueImageUrl && !failedImages[previewItem.variant.code] ? (
                <img
                  src={previewItem.uniqueImageUrl}
                  alt={previewItem.displayTitle}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="text-center space-y-2 text-slate-400">
                  <Cog className="w-10 h-10 mx-auto stroke-[1.5]" />
                  <p className="text-xs text-slate-500">
                    {previewItem.variant.size ? `ابعاد ${previewItem.variant.size}` : 'تصویر مرجع خانواده'}
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-2 text-xs text-slate-600">
              {previewItem.variant.vitrinCode && (
                <div className="flex items-center justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-500">کد ویترین</span>
                  <strong className="font-mono tabular-nums text-slate-900" dir="ltr">
                    {previewItem.variant.vitrinCode}
                  </strong>
                </div>
              )}
              <div className="flex items-center justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">خانواده قطعه</span>
                <strong className="text-slate-900">{product.name}</strong>
              </div>
              {previewItem.variant.size && (
                <div className="flex items-center justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-500">سایز / ابعاد</span>
                  <strong className="text-slate-900" dir="ltr">
                    {previewItem.variant.size}
                  </strong>
                </div>
              )}
              {getCleanVariantSpecs(previewItem.variant).slice(0, 6).map((spec) => (
                <div
                  key={spec.key}
                  className="flex items-center justify-between py-2 border-b border-slate-100"
                >
                  <span className="text-slate-500">{spec.key}</span>
                  <strong className="text-slate-900">{spec.value}</strong>
                </div>
              ))}
            </div>

            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-600">
                تعداد
                <input type="number" min={1} max={100000} value={quantityFor(previewItem.variant.code)}
                  onChange={(event) => setSkuQuantity(previewItem.variant.code, Number(event.target.value))}
                  className="h-10 w-20 rounded-lg border border-slate-200 bg-white px-2 text-center font-bold" />
              </label>
              <button type="button" disabled={busyCode === previewItem.variant.code}
                onClick={() => void handleRequestQuote(previewItem, quantityFor(previewItem.variant.code))}
                className="h-11 flex-1 rounded-xl bg-[#E56B1E] hover:bg-[#c85612] text-white text-xs font-black flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50">
                {busyCode === previewItem.variant.code ? <LoaderCircle className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
                <span>ثبت درخواست پیش‌فاکتور</span>
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
