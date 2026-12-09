import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  LoaderCircle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileSpreadsheet,
  Heart,
  Layers,
  PackageCheck,
  PhoneCall,
  Share2,
  Truck,
  ZoomIn,
} from 'lucide-react';
import type { Product, ProductGalleryImage } from '../types';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { portalContentService } from '../services/portalContentService';
import { useCatalogPanelMode } from '../hooks/useCatalogPanelMode';
import { useWishlist } from '../context/WishlistContext';
import { ProductImage } from '../components/product/ProductImage';
import { ProductVariants } from '../components/product/PopdProductVariants';
import { NonBeltFamilyGrid } from '../components/product/NonBeltFamilyGrid';
import { useForzaProductAssistant } from '../components/common/AiFloatingButton';
import { Modal } from '../components/ui/Modal';
import { formatPrice, toPersianDigits } from '../utils/formatters';
import { resolveDisplayBrand } from '../utils/catalogBrands';
import { getCleanVariantSpecs, getNonBeltFamilyReferenceImages, isNonBeltFamilyProduct } from '../utils/nonBeltFamilyDisplay';
import {
  buildBeltGalleryImages,
  getBeltFamilyMedia,
} from '../utils/beltCatalogMedia';
type TechnicalReviewPayload = {
  categoryPath?: string[];
  note?: string;
  ownerCatalogue?: { printedPage?: string | number; pdfPage?: string | number };
  researchWarnings?: string[];
  references?: Array<{ title: string; url: string }>;
  comparisonReferences?: Array<{ title: string; url: string; condition?: string }>;
  missing?: string[];
  summary?: string;
  standards?: string[];
  applications?: string[];
  notes?: string;
};

type ProductDetailResponse = {
  success: boolean;
  product: Product;
  categoryMeta?: { slug: string; name: string };
  similarProducts?: Product[];
};

interface ZoomModalPayload {
  title: string;
  imageUrl: string;
  subtitle?: string;
}

function buildDefaultGalleryImages(product: Product): ProductGalleryImage[] {
  if (product.galleryImages && product.galleryImages.length > 0) {
    return product.galleryImages;
  }
  return (product.images || []).map((url, idx) => {
    const skuOwner = product.variants?.find(variant => (variant.images || []).includes(url));
    const exactSkuImage = product.imageScope === 'sku-verified' && Boolean(skuOwner);
    return {
      id: exactSkuImage ? `sku-default-${skuOwner!.code}-${idx}` : `fam-default-${idx}`,
      url,
      scope: exactSkuImage ? 'variant' as const : 'family' as const,
      variantCode: exactSkuImage ? skuOwner!.code : undefined,
      identityVerified: product.imageScope === 'family-example' || exactSkuImage,
      title: exactSkuImage ? skuOwner!.name || product.name : product.name,
      order: idx + 1,
    };
  });
}

const detailCache=new Map<string,{data:ProductDetailResponse;at:number}>();
export const ProductDetailPage: React.FC = () => {
  const { code = '' } = useParams<{ code: string }>();
  const { setProductContext } = useForzaProductAssistant();
  const location = useLocation();
  const navigate = useNavigate();
  const decodedCode = decodeURIComponent(code).trim();

  const { cart, submitInquiry } = useCart();
  const { currentUser, openAuthModal } = useAuth();
  const { toggleWishlist, isInWishlist } = useWishlist();
  const [panelMode] = useCatalogPanelMode();

  const isPortalRoute =
    location.pathname.startsWith('/consumer-dashboard/') ||
    location.pathname.startsWith('/account/');
  const canViewCommercial = !!currentUser && currentUser.canViewPrices === true && isPortalRoute;
  const buyingAllowed = currentUser
    ? portalContentService.getResolvedConfigForCustomer(
        currentUser.approvedB2B ? 'high_volume' : 'consumer',
        currentUser.id,
      ).permissions.allowQuickSkuOrder !== false
    : false;
  const showCommercial = panelMode && canViewCommercial;

  const [detail, setDetail] = useState<ProductDetailResponse | null>(null);
  const [loadedCode,setLoadedCode]=useState('');
  const [status, setStatus] = useState<'loading' | 'ready' | 'not-found' | 'error'>('loading');
  const [selectedVariantCode, setSelectedVariantCode] = useState('');
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [failedThumbUrls, setFailedThumbUrls] = useState<Record<string, boolean>>({});
  const [quantity, setQuantity] = useState(1);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [quoteFeedback, setQuoteFeedback] = useState('');
  const [quoteFeedbackError, setQuoteFeedbackError] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [activeTab, setActiveTab] = useState<'specs' | 'delivery'>('specs');
  const [zoomModal, setZoomModal] = useState<ZoomModalPayload | null>(null);
  const [lazyReviews, setLazyReviews] = useState<Record<string, TechnicalReviewPayload | null>>({});
  const [sepidarCommercial, setSepidarCommercial] = useState<{ price?: any; stock?: any } | null>(null);
  const [sepidarCommercialLoading, setSepidarCommercialLoading] = useState(false);
  const [sepidarCommercialError, setSepidarCommercialError] = useState('');

  const pendingVariantFocusRef = useRef<string | null>(null);

  useEffect(() => {
    if (!decodedCode) {
      setStatus('not-found');
      return;
    }
    const controller = new AbortController();
    let mounted = true;
    setFailedThumbUrls({});
    const cached=detailCache.get(decodedCode);
    if(cached&&Date.now()-cached.at<60000){setDetail(cached.data);setLoadedCode(decodedCode);setStatus('ready');return;}
    setStatus('loading');
    setDetail(null);

    fetch(`/api/catalog/reference/product/${encodeURIComponent(decodedCode)}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (res) => {
        if (res.status === 404) {
          const legacyCatalog = await import('../data/mockGenerator');
          const normalizedCode = decodedCode.toLowerCase().replace(/[^a-z0-9]/g, '');
          const legacyFamily = legacyCatalog.getProductByCode(decodedCode);
          const legacySkuFamily = legacyCatalog.searchProductsBySkuCode(decodedCode, 12).find((candidate) =>
            (candidate.variants || []).some((variant) =>
              String(variant.code || '').toLowerCase().replace(/[^a-z0-9]/g, '') === normalizedCode,
            ),
          );
          const legacyProduct = legacyFamily || legacySkuFamily;
          if (!legacyProduct) {
            if (mounted) { setLoadedCode(decodedCode); setStatus('not-found'); }
            return null;
          }
          return {
            success: true,
            product: legacyProduct,
            categoryMeta: { slug: legacyProduct.categorySlug, name: legacyProduct.categoryName },
            similarProducts: legacyCatalog.getSimilarProducts(legacyProduct, 4),
          } as ProductDetailResponse;
        }
        if (!res.ok) throw new Error('Product fetch failed');
        return (await res.json()) as ProductDetailResponse;
      })
      .then((json) => {
        if (!mounted || !json?.product) return;
        if(detailCache.size>=32)detailCache.delete(detailCache.keys().next().value!);
        detailCache.set(decodedCode,{data:json,at:Date.now()});
        setDetail(json);
        setLoadedCode(decodedCode);
        setStatus('ready');
      })
      .catch((err) => {
        if (!mounted || (err instanceof Error && err.name === 'AbortError')) return;
        setLoadedCode(decodedCode);
        setStatus('error');
      });

    return () => {
      mounted = false;
      controller.abort();
    };
  }, [decodedCode]);

  const product = loadedCode===decodedCode ? detail?.product : undefined;
  const visibleVariants = useMemo(
    () => (product?.variants || []).filter((v) => v.active !== false),
    [product],
  );
  const familyGridProduct = useMemo(() => {
    if (!product) return undefined;
    return {
      ...product,
      prices: { base: 0, retail: 0, wholesale: 0, dealer: 0 },
      stock: 0,
      stockKnown: false,
      variants: visibleVariants.map((variant) => ({
        ...variant,
        price: 0,
        prices: undefined,
        stock: 0,
        stockKnown: false,
        inquiryOnly: true,
      })),
    };
  }, [product, visibleVariants]);

  useEffect(() => {
    const currentProduct = detail?.product;
    if (status !== 'ready' || !currentProduct) {
      setSepidarCommercial(null);
      setSepidarCommercialError('');
      return;
    }
    const selected = currentProduct.variants?.find((variant) => variant.code === selectedVariantCode) ||
      currentProduct.variants?.filter((variant) => variant.active !== false)[0];
    const sku = String(selected?.accountingCode || selected?.code || '').trim();
    const canReadPrice = Boolean(currentUser && currentUser.canViewPrices === true && isPortalRoute);
    const canReadStock = Boolean(currentUser && currentUser.canViewStock === true && isPortalRoute);
    if (!sku || (!canReadPrice && !canReadStock)) {
      setSepidarCommercial(null);
      setSepidarCommercialError('');
      return;
    }
    let active = true;
    let loadingCommercial = false;
    const controller = new AbortController();
    const read = async (url: string) => {
      const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', signal:controller.signal });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.success) {
        const error = new Error(body.message || body.error || 'اطلاعات تجاری سپیدار در دسترس نیست.');
        (error as any).code = body.code || 'SEPIDAR_READ_FAILED';
        (error as any).status = response.status;
        throw error;
      }
      return body.data;
    };
    const load = async () => {
      if(!active || loadingCommercial) return;
      loadingCommercial=true;
      setSepidarCommercialLoading(true);
      setSepidarCommercialError('');
      try {
        let price: any = null;
        let stock: any = null;
        // Independent reads: an unmapped customer price must not hide valid stock.
        const [priceResult, stockResult] = await Promise.allSettled([
          canReadPrice ? read('/api/portal/sepidar/products/' + encodeURIComponent(sku) + '/price') : Promise.resolve(null),
          canReadStock ? read('/api/portal/sepidar/products/' + encodeURIComponent(sku) + '/stock') : Promise.resolve(null),
        ]);
        price=priceResult.status==='fulfilled'?priceResult.value:null;
        stock=stockResult.status==='fulfilled'?stockResult.value:null;
        if(!price && !stock){if(stockResult.status==='rejected')throw stockResult.reason;if(priceResult.status==='rejected')throw priceResult.reason;}
        if (active) setSepidarCommercial({ price, stock });
      } catch (error: any) {
        if (!active) return;
        setSepidarCommercial(null);
        const code = String(error?.code || '');
        setSepidarCommercialError(code === 'SEPIDAR_READ_ONLY_NOT_CONFIGURED'
          ? 'اتصال API سپیدار هنوز پیکربندی نشده است.'
          : code.includes('CUSTOMER') || code.includes('LINK')
            ? 'برای نمایش اطلاعات تجاری، حساب مشتری باید در CRM به کد حساب سپیدار متصل شود.'
            : 'دریافت قیمت و موجودی از سپیدار انجام نشد.');
      } finally {
        loadingCommercial=false;
        if (active) setSepidarCommercialLoading(false);
      }
    };
    setSepidarCommercial(null);
    void load();
    const timer=setInterval(()=>{if(document.visibilityState==='visible')void load();},15000);
    const expire=setInterval(()=>{if(active)setSepidarCommercial(old=>old?.stock&&Date.now()-Date.parse(old.stock.asOf)>60000?{...old,stock:null}:old);},1000);
    return () => { active = false; controller.abort(); clearInterval(timer); clearInterval(expire); };
  }, [detail, status, selectedVariantCode, currentUser?.id, currentUser?.canViewPrices, currentUser?.canViewStock, isPortalRoute]);

  useEffect(() => {
    const currentProduct = detail?.product;
    if (status !== 'ready' || !currentProduct) return;
    const currentCategorySlug = detail?.categoryMeta?.slug || currentProduct.resolvedAssignment?.categorySlug || currentProduct.categorySlug;
    const currentIsNonBelt = isNonBeltFamilyProduct(currentProduct, currentCategorySlug);
    const isFamilyLanding = currentIsNonBelt && !(currentProduct.variants || []).some(
      (variant) => variant.code.toLowerCase() === decodedCode.toLowerCase(),
    );
    if (isFamilyLanding) return;
    document.body.classList.add('sanat-popd-product-detail-open');
    return () => document.body.classList.remove('sanat-popd-product-detail-open');
  }, [status, detail, decodedCode]);

  const productAssistantContext = useMemo(() => {
    if (!product) return null;
    const selected = visibleVariants.find((variant) => variant.code === selectedVariantCode) || visibleVariants[0];
    const specs = selected ? getCleanVariantSpecs(selected).slice(0, 10) : [];
    return {
      productCode: selected?.code || product.code,
      familyCode: product.code,
      productName: selected?.name || product.name,
      categoryName: detail?.categoryMeta?.name || product.categoryName || "قطعات صنعتی",
      brand: resolveDisplayBrand(selected?.brand || product.brand, selected?.name || product.name),
      size: [selected?.size, selected?.model].map(value => String(value || "").trim()).filter(Boolean).join(" · "),
      specs: specs.map(spec => ({ key: String(spec.key), value: String(spec.value) })),
    };
  }, [product, visibleVariants, selectedVariantCode, detail?.categoryMeta?.name]);

  useEffect(() => {
    setProductContext(productAssistantContext);
    return () => setProductContext(null);
  }, [productAssistantContext, setProductContext]);

  // Sync initial selected SKU from ?sku= query param, URL code, or first variant
  useEffect(() => {
    if (!product) return;
    const searchParams = new URLSearchParams(location.search);
    const querySku = (searchParams.get('sku') || searchParams.get('variant') || '').trim().toLowerCase();
    const lowerDecoded = decodedCode.toLowerCase();
    const aliasSkuHint = lowerDecoded.replace(/^fam-/i, '');
    const matched =
      (querySku ? visibleVariants.find((v) => v.code.toLowerCase() === querySku) : undefined) ||
      visibleVariants.find((v) => v.code.toLowerCase() === lowerDecoded) ||
      visibleVariants.find((v) => v.code.toLowerCase() === aliasSkuHint);
    const initial = matched?.code || visibleVariants[0]?.code || '';
    setSelectedVariantCode(initial);
    pendingVariantFocusRef.current = initial || null;
    setQuantity(1);
  }, [decodedCode, location.search, product?.code, visibleVariants]);

  const rawGalleryImages = useMemo(() => {
    if (!product) return [];
    const baseImgs = buildDefaultGalleryImages(product);
    const isNonBeltProduct = isNonBeltFamilyProduct(
      product,
      detail?.categoryMeta?.slug || product.resolvedAssignment?.categorySlug || product.categorySlug,
    );
    if (isNonBeltProduct) {
      const selected = product.variants?.find(variant => variant.code === selectedVariantCode);
      const familyImages = baseImgs.filter(image => image.scope === 'family' && image.identityVerified === true);
      const sharedFamilyImages = familyImages.length
        ? familyImages
        : getNonBeltFamilyReferenceImages(product).map((url, index) => ({
            id: 'shared-family-reference-' + index,
            url,
            scope: 'family' as const,
            identityVerified: false,
            title: 'تصویر مرجع خانواده؛ ابعاد دقیق با SKU انتخاب‌شده کنترل شود',
            order: index,
          }));
      const skuImages: ProductGalleryImage[] = (selected?.images || [])
        .filter((url): url is string => typeof url === 'string' && Boolean(url.trim()))
        .map((url, index) => ({
          id: 'sku-' + selectedVariantCode + '-' + index,
          url,
          scope: 'variant',
          variantCode: selectedVariantCode,
          identityVerified: true,
          order: index,
        }));
      return [...skuImages, ...sharedFamilyImages];
    }
    return buildBeltGalleryImages(product, baseImgs, selectedVariantCode);
  }, [product, selectedVariantCode, detail?.categoryMeta?.slug]);

  // Filter out any image URLs that failed to load so users NEVER see broken placeholder cubes
  const galleryImages = useMemo(
    () => rawGalleryImages.filter((img) => img.url && !failedThumbUrls[img.url]),
    [rawGalleryImages, failedThumbUrls],
  );

  // Focus gallery to newly selected SKU photo once selectedVariantCode is synced
  useEffect(() => {
    if (!galleryImages.length) {
      setActiveImageIndex(0);
      return;
    }
    const pending = pendingVariantFocusRef.current;
    if (pending && pending === selectedVariantCode) {
      pendingVariantFocusRef.current = null;
      const realIdx = galleryImages.findIndex(
        (img) => img.scope === 'variant' && img.variantCode === pending,
      );
      if (realIdx >= 0) {
        setActiveImageIndex(realIdx);
        return;
      }
      const famIdx = galleryImages.findIndex((img) => img.scope === 'family');
      setActiveImageIndex(famIdx >= 0 ? famIdx : 0);
      return;
    }
    if (activeImageIndex >= galleryImages.length) {
      setActiveImageIndex(0);
    }
  }, [galleryImages, activeImageIndex, selectedVariantCode]);

  // Lazy load technical review for selected variant
  useEffect(() => {
    if (activeTab !== 'specs' || !selectedVariantCode) return;
    const selected = visibleVariants.find((v) => v.code === selectedVariantCode);
    if (
      !selected ||
      selected.technicalReview ||
      Object.prototype.hasOwnProperty.call(lazyReviews, selectedVariantCode)
    ) {
      return;
    }
    const controller = new AbortController();
    fetch(`/api/catalog/variant-review/${encodeURIComponent(selectedVariantCode)}`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!controller.signal.aborted) {
          setLazyReviews((prev) => ({
            ...prev,
            [selectedVariantCode]: data?.success ? (data.technicalReview ?? null) : null,
          }));
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLazyReviews((prev) => ({ ...prev, [selectedVariantCode]: null }));
        }
      });
    return () => controller.abort();
  }, [activeTab, selectedVariantCode, visibleVariants, lazyReviews]);

  const handleSelectVariant = (newCode: string) => {
    setSelectedVariantCode(newCode);
    setQuantity(1);
    pendingVariantFocusRef.current = newCode;
  };

  const handleSelectImage = (idx: number) => {
    setActiveImageIndex(idx);
    const clicked = galleryImages[idx];
    if (clicked?.scope === 'variant' && clicked.variantCode) {
      if (visibleVariants.some((v) => v.code === clicked.variantCode)) {
        setSelectedVariantCode(clicked.variantCode);
      }
    }
  };

  const scrollToSkuSelector = () => {
    const el = document.getElementById('related-sku-products') || document.getElementById('belt-sku-selector');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  if (status === 'loading' || (decodedCode && loadedCode!==decodedCode)) {
    return (
      <div className="min-h-[65vh] bg-[#F8FAFC] flex items-center justify-center px-4" role="status" dir="rtl">
        <div className="rounded-2xl border border-slate-200 bg-white px-8 py-10 text-center space-y-3 max-w-md w-full">
          <div className="w-9 h-9 border-3 border-orange-200 border-t-[#E06518] rounded-full animate-spin mx-auto" />
          <h2 className="text-sm font-black text-slate-900">در حال دریافت اطلاعات محصول...</h2>
          <p className="text-xs text-slate-500">مشخصات فنی و سایزها از پایگاه داده کاتالوگ بارگذاری می‌شود.</p>
        </div>
      </div>
    );
  }

  if (status === 'error' || !product) {
    return (
      <div
        dir="rtl"
        className="bg-white rounded-3xl border border-slate-200 p-8 sm:p-10 text-center space-y-4 max-w-xl w-full mx-auto my-8 sm:my-12 shadow-xs"
      >
        <div className="w-14 h-14 bg-slate-100 rounded-2xl flex items-center justify-center mx-auto text-slate-500">
          <AlertCircle className="w-7 h-7" />
        </div>
        <h2 className="text-lg font-black text-[#2B313A]">کالای مورد نظر یافت نشد</h2>
        <p className="text-xs text-slate-500 leading-6">
          کد کالای وارد شده در کاتالوگ جامع قطعات ثبت نشده است یا موقتاً غیرفعال شده است.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Link
            to="/products"
            className="inline-flex items-center justify-center h-11 px-5 bg-[#E06518] text-white text-xs font-bold rounded-xl hover:bg-[#c85612]"
          >
            بازگشت به کاتالوگ محصولات
          </Link>
          <Link
            to="/categories"
            className="inline-flex items-center justify-center h-11 px-5 border border-slate-200 text-slate-700 text-xs font-bold rounded-xl hover:bg-slate-50"
          >
            دسته‌بندی قطعات
          </Link>
        </div>
      </div>
    );
  }

  const categorySlug = detail?.categoryMeta?.slug || product.resolvedAssignment?.categorySlug || product.categorySlug;
  const categoryTitle = detail?.categoryMeta?.name || product.categoryName || 'قطعات صنعتی';

  const nonBelt = isNonBeltFamilyProduct(product, categorySlug);
  const isNonBeltSkuRoute = nonBelt && visibleVariants.some(
    variant => variant.code.toLowerCase() === decodedCode.toLowerCase(),
  );
  const isNonBeltFamilyRoute = nonBelt && !isNonBeltSkuRoute;

  if (isNonBeltFamilyRoute) {
    return (
      <NonBeltFamilyGrid
        product={familyGridProduct || product}
        categorySlug={categorySlug}
        categoryTitle={categoryTitle}
        showPrices={showCommercial}
      />
    );
  }

  const selectedVariant =
    visibleVariants.find((v) => v.code === selectedVariantCode) || visibleVariants[0];
  const selectedVariantLabel = selectedVariant
    ? (nonBelt ? [selectedVariant.size] : [selectedVariant.size, selectedVariant.model])
        .map(value => String(value || '').trim())
        .filter(Boolean)
        .join(' · ')
    : '';
  const activeSkuCode = selectedVariant?.code || product.code;
  const displaySkuCode = nonBelt ? String(selectedVariant?.vitrinCode || '') : activeSkuCode;
  const activeUnitPrice = canViewCommercial && sepidarCommercial?.price
    ? Number(sepidarCommercial.price.unitPrice || 0)
    : 0;
  const activeCurrency = sepidarCommercial?.price?.currency === 'TOMAN' ? 'تومان' : 'ریال';
  const isSelectedInquiryOnly = !sepidarCommercial?.price || activeUnitPrice <= 0;
  const stockRecord=sepidarCommercial?.stock;
  const expectedStockSku=String(selectedVariant?.accountingCode || selectedVariant?.code || '').trim();
  const isStockKnown = Boolean(currentUser?.canViewStock === true && isPortalRoute && stockRecord && stockRecord.sku===expectedStockSku && typeof stockRecord.availableQuantity==='number' && Number.isFinite(stockRecord.availableQuantity) && stockRecord.availableQuantity>=0 && Number.isFinite(Date.parse(stockRecord.asOf)) && Date.now()-Date.parse(stockRecord.asOf)<=60000 && Date.parse(stockRecord.asOf)<=Date.now()+5000);
  const activeStockCount = isStockKnown ? Number(sepidarCommercial?.stock?.availableQuantity || 0) : 0;

  const activeBrand = resolveDisplayBrand(
    selectedVariant?.brand || product.brand,
    selectedVariant?.name || product.name,
  );
  const activeUnit = selectedVariant?.unit || product.unit || 'عدد';
  const cleanVariantSpecs = selectedVariant ? getCleanVariantSpecs(selectedVariant) : [];
  const cleanFamilySpecs = (product.technicalSpecs || []).filter((s) => {
    const val = String(s?.value || '').trim();
    return Boolean(
      s?.key &&
        val &&
        !/^(?:NOT_APPLICABLE|N\/A|NA|NONE|NULL|UNKNOWN|UNDEFINED|-|—)$/i.test(val) &&
        !/^[A-Z0-9]+_[A-Z0-9_]+$/.test(val),
    );
  });
  const selectedTechnicalReview =
    (selectedVariant?.technicalReview as TechnicalReviewPayload | undefined) ||
    lazyReviews[activeSkuCode];

  const beltHints = {
    variants: product.variants,
    legacyFamilyCodes: product.legacyFamilyCodes,
  };
  const beltFamilyMedia = getBeltFamilyMedia(
    product.code,
    product.images?.[0] || product.image,
    beltHints,
  );

  const currentGalleryImage = galleryImages[activeImageIndex] || galleryImages[0];
  const activeImageUrl = currentGalleryImage?.url || (nonBelt
    ? ''
    : beltFamilyMedia?.primaryThumbnail || product.images?.[0] || product.image || '');

  const displayTitle = selectedVariant?.name || product.name;
  const isFavorited = isInWishlist(product.code);
  const similarProducts = (detail?.similarProducts || []).slice(0, 4);
  const inCartQty =
    cart.find((entry) => entry.product.code === activeSkuCode)?.quantity || 0;
  const hasVisiblePrice = showCommercial && !isSelectedInquiryOnly && activeUnitPrice > 0;

  const copyProductCode = () => {
    if (!displaySkuCode) return;
    navigator.clipboard?.writeText(displaySkuCode).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  const shareCurrentLink = () => {
    navigator.clipboard?.writeText(window.location.href).catch(() => {});
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleQuoteRequest = async () => {
    if (!product || quoteBusy) return;
    if (!currentUser) {
      openAuthModal(window.location.pathname + window.location.search);
      setQuoteFeedback("برای ثبت درخواست پیش‌فاکتور ابتدا وارد حساب کاربری شوید.");
      setQuoteFeedbackError(true);
      return;
    }
    setQuoteBusy(true);
    setQuoteFeedback('');
    setQuoteFeedbackError(false);
    try {
      const result = await submitInquiry({
        ...product,
        code: activeSkuCode || product.code,
        accountingCode: selectedVariant?.accountingCode || (activeSkuCode.startsWith('OWNER-') ? undefined : activeSkuCode),
        vitrinCode: selectedVariant?.vitrinCode,
        variantSize: selectedVariantLabel,
        technicalSpecs: selectedVariant?.technicalSpecs || [],
        name: displayTitle || product.name,
        unit: activeUnit || product.unit,
      }, quantity);
      setQuoteFeedback(`درخواست پیش‌فاکتور شما ثبت شد. شماره پیگیری: ${result.requestNumber}. تا آماده شدن قیمت منتظر بمانید؛ وضعیت در سفارش‌های من نمایش داده می‌شود.`);
      navigate(window.location.pathname.startsWith("/account") ? "/account?tab=orders_pricelist&filter=quote_pending" : "/consumer-dashboard?tab=orders&filter=quote_pending");
    } catch (error) {
      setQuoteFeedbackError(true);
      setQuoteFeedback(error instanceof Error ? error.message : 'ثبت درخواست پیش‌فاکتور انجام نشد.');
    } finally {
      setQuoteBusy(false);
    }
  };

  const markThumbFailed = (url: string) => {
    setFailedThumbUrls((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  };

  const detailHrefFor = (famCode: string) =>
    panelMode
      ? `/consumer-dashboard/product/${encodeURIComponent(famCode)}`
      : `/product/${encodeURIComponent(famCode)}`;

  const resolveSimilarImage = (sim: Product): string => {
    const similarIsNonBelt = isNonBeltFamilyProduct(
      sim,
      sim.resolvedAssignment?.categorySlug || sim.categorySlug,
    );
    if (similarIsNonBelt) {
      const skuImage = sim.variants?.find(variant => variant.active !== false && variant.images?.some(Boolean))?.images?.find(Boolean);
      const verifiedFamilyImage = sim.galleryImages?.find(image => image.scope === 'family' && image.identityVerified === true)?.url;
      return skuImage || verifiedFamilyImage || '';
    }
    const bm = getBeltFamilyMedia(sim.code, sim.images?.[0] || sim.image, {
      variants: sim.variants,
      legacyFamilyCodes: sim.legacyFamilyCodes,
    });
    return bm?.primaryThumbnail || sim.images?.[0] || sim.image || '';
  };

  return (
    <div data-testid="popd-product-detail" className="min-h-[75vh] bg-[#F8FAFC] pt-3 sm:pt-7 pb-[190px] sm:pb-28 lg:pb-10" dir="rtl">
      <div className="mx-auto max-w-[1320px] px-3.5 sm:px-6 space-y-4 sm:space-y-6">
        {/* MOBILE (< sm): Single-Line Native Context & Action Strip */}
        <div
          data-testid="belt-mobile-topbar"
          className="sm:hidden flex items-center justify-between gap-2"
        >
          <button
            type="button"
            onClick={() =>
              categorySlug
                ? navigate(`/category/${encodeURIComponent(categorySlug)}`)
                : navigate(-1)
            }
            className="min-h-[40px] pr-1 pl-2 inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 active:text-[#E06518] min-w-0 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
            <span className="truncate">{categoryTitle}</span>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => toggleWishlist(product.code)}
              aria-pressed={isFavorited}
              aria-label={isFavorited ? 'حذف از نشان‌شده‌ها' : 'نشان کردن محصول'}
              className={`w-10 h-10 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                isFavorited
                  ? 'border-red-200 bg-red-50 text-red-600'
                  : 'border-slate-200 bg-white text-slate-600 active:bg-slate-50'
              }`}
            >
              <Heart className={`w-4 h-4 ${isFavorited ? 'fill-red-500 text-red-500' : ''}`} />
            </button>
            <button
              type="button"
              onClick={shareCurrentLink}
              aria-label="اشتراک‌گذاری لینک صفحه"
              className={`w-10 h-10 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                copiedLink
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-slate-200 bg-white text-slate-600 active:bg-slate-50'
              }`}
            >
              {copiedLink ? <Check className="w-4 h-4" /> : <Share2 className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* DESKTOP / TABLET (>= sm): Clean Breadcrumb + Quick Utility Actions */}
        <div className="hidden sm:flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <nav
            aria-label="مسیر صفحه"
            className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap"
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

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => toggleWishlist(product.code)}
              aria-pressed={isFavorited}
              className={`h-8 px-3 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                isFavorited
                  ? 'border-red-200 bg-red-50 text-red-600'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${isFavorited ? 'fill-red-500 text-red-500' : ''}`} />
              <span>{isFavorited ? 'نشان‌شده' : 'نشان کردن'}</span>
            </button>
            <button
              type="button"
              onClick={shareCurrentLink}
              className="h-8 px-3 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:border-slate-300 hover:text-slate-900 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>{copiedLink ? 'کپی شد' : 'اشتراک‌گذاری'}</span>
            </button>
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="h-8 px-3 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:border-slate-300 hover:text-slate-900 cursor-pointer"
            >
              بازگشت
            </button>
          </div>
        </div>

        {/* Compact Industrial Belt Family Header */}
        <header
          data-testid="belt-family-header"
          className="rounded-2xl border border-slate-200/90 bg-white px-4 py-3.5 sm:px-6 sm:py-5 shadow-2xs"
        >
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2.5 sm:gap-3">
            <div className="space-y-1.5 min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] sm:text-xs font-semibold text-slate-500 truncate">
                  {product.name}
                </div>
                {/* Mobile inline SKU copy control (saves vertical space) */}
                {(!nonBelt || displaySkuCode) && (
                <button
                  type="button"
                  onClick={copyProductCode}
                  aria-label={nonBelt ? "کپی کد ویترین" : "کپی کد کالا"}
                  className="md:hidden h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50/90 active:border-[#E06518] text-[11px] font-bold text-slate-700 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Copy className="w-3 h-3 text-slate-400" />
                  <span className="font-mono tabular-nums" dir="ltr">
                    {copiedCode ? 'کپی شد' : displaySkuCode}
                  </span>
                </button>
                )}
              </div>

              <h1 className="text-lg sm:text-2xl font-black text-slate-900 tracking-tight leading-snug text-balance">
                {displayTitle}
              </h1>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] sm:text-xs text-slate-500">
                {activeBrand && (
                  <>
                    <span>
                      برند: <strong className="font-bold text-slate-800">{activeBrand}</strong>
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                  </>
                )}
                <span className="hidden sm:inline">
                  دسته: <strong className="font-semibold text-slate-700">{categoryTitle}</strong>
                </span>
                <span aria-hidden="true" className="hidden sm:inline text-slate-300">
                  ·
                </span>
                <span className="tabular-nums">
                  <strong className="font-bold text-slate-800">
                    {toPersianDigits(Math.max(1, visibleVariants.length))}
                  </strong>{' '}
                  {nonBelt ? 'SKU مستقل' : 'سایز و کد کالا'}
                </span>
                {selectedVariantLabel && (
                  <>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span>
                      {nonBelt ? 'مشخصات این SKU:' : 'سایز و مدل انتخابی:'}{' '}
                      <strong className="font-mono font-bold text-[#E06518]" dir="auto">
                        {selectedVariantLabel}
                      </strong>
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Desktop SKU copy button */}
            {(!nonBelt || displaySkuCode) && (
            <div className="hidden md:flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={copyProductCode}
                aria-label={nonBelt ? "کپی کد ویترین" : "کپی کد کالا"}
                className="h-9 px-3.5 rounded-xl border border-slate-200 bg-slate-50/80 hover:border-[#E06518] hover:bg-white text-xs font-bold text-slate-700 inline-flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-slate-400" />
                <span className="font-mono tabular-nums" dir="ltr">
                  {copiedCode ? 'کپی شد' : displaySkuCode}
                </span>
              </button>
            </div>
            )}
          </div>
        </header>

        {/* Main 2-Column Workspace: Right = Sticky Image & Purchase Card | Left = Clean SKU Selector */}
        <section className="grid grid-cols-1 lg:grid-cols-[430px_minmax(0,1fr)] gap-4 sm:gap-6 items-start">
          {/* Column 1 (Right in RTL): Sticky Studio Showcase + Purchase Box */}
          <div data-testid="product-detail-gallery-sticky" className="lg:sticky lg:top-24 space-y-4">
            {/* Pure White Studio Image Card (Zero broken thumbnails, zero cluttered overlays) */}
            <div data-testid="product-detail-image" className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden shadow-2xs">
              <div className="relative aspect-[16/10] sm:aspect-[4/3] w-full bg-white flex items-center justify-center p-4 sm:p-6 overflow-hidden">
                <button
                  type="button"
                  disabled={!activeImageUrl}
                  onClick={() =>
                    setZoomModal({
                      title: displayTitle,
                      imageUrl: activeImageUrl,
                       subtitle: nonBelt
                         ? (displaySkuCode ? `کد ویترین ${displaySkuCode}` : selectedVariantLabel || displayTitle)
                         : selectedVariant?.size
                           ? `کد ${activeSkuCode} · سایز ${selectedVariant.size}`
                           : `کد ${activeSkuCode}`,
                    })
                  }
                   aria-label="بزرگ‌نمایی تصویر محصول"
                  className="group w-full h-full flex items-center justify-center cursor-zoom-in focus-visible:outline-none"
                >
                  <ProductImage
                    src={activeImageUrl}
                    alt={displayTitle}
                    disableFallback={true}
                    className="max-h-full max-w-full object-contain transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute bottom-2.5 left-2.5 sm:bottom-3 sm:left-3 h-8 px-2.5 rounded-lg border border-slate-200 bg-white/95 text-slate-600 shadow-2xs text-[11px] font-bold inline-flex items-center gap-1 opacity-90 group-hover:opacity-100 group-hover:border-[#E06518] group-hover:text-[#E06518] transition-all"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                    <span>بزرگ‌نمایی</span>
                  </span>
                </button>

                {currentGalleryImage?.scope === 'family' && (
                  <span
                    className="absolute top-3 right-3 z-10 rounded-lg border border-slate-200 bg-white/95 px-2.5 py-1.5 text-[10px] font-bold text-slate-600 shadow-2xs"
                  >
                    تصویر مرجع خانواده
                  </span>
                )}

                {galleryImages.length > 1 && (
                  <span
                    aria-hidden="true"
                    className="sm:hidden absolute bottom-2.5 right-2.5 h-7 px-2 rounded-lg bg-slate-900/75 text-white text-[11px] font-bold tabular-nums inline-flex items-center"
                  >
                    {toPersianDigits(activeImageIndex + 1)} / {toPersianDigits(galleryImages.length)}
                  </span>
                )}
              </div>

              {/* Valid-Only Thumbnails Strip (auto-hides any missing image files) */}
              {galleryImages.length > 1 && (
                <div
                  aria-label="تصاویر محصول"
                  className="px-3.5 py-2.5 sm:px-4 sm:py-3 border-t border-slate-100 bg-slate-50/50 flex items-center gap-2 sm:gap-2.5 overflow-x-auto snap-x [scrollbar-width:none]"
                >
                  {galleryImages.map((img, idx) => {
                    const isCurrent = activeImageIndex === idx;
                    return (
                      <button
                        key={img.id || `${img.url}-${idx}`}
                        type="button"
                        aria-pressed={isCurrent}
                         aria-label={
                           img.scope === 'variant' && img.variantCode
                             ? nonBelt
                               ? (visibleVariants.find(variant => variant.code === img.variantCode)?.vitrinCode
                                 ? `انتخاب تصویر مدل با کد ویترین ${visibleVariants.find(variant => variant.code === img.variantCode)?.vitrinCode}`
                                 : 'انتخاب تصویر مدل انتخاب‌شده')
                               : `انتخاب تصویر کد ${img.variantCode}`
                             : `نمایش تصویر مرجع خانواده ${product.name}`
                         }
                        onClick={() => handleSelectImage(idx)}
                        className={`w-14 h-12 sm:w-16 sm:h-14 rounded-xl border bg-white p-1.5 shrink-0 snap-start flex items-center justify-center overflow-hidden transition-all cursor-pointer ${
                          isCurrent
                            ? 'border-[#E06518] ring-2 ring-[#E06518]/20'
                            : 'border-slate-200 hover:border-slate-300 opacity-80 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={img.url}
                          alt=""
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={() => markThumbFailed(img.url)}
                          className="w-full h-full object-contain"
                        />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Mobile Quick-Jump Strip to Size/SKU Selector (visible only on < lg) */}
            {visibleVariants.length > 1 && (
              <button
                type="button"
                onClick={scrollToSkuSelector}
                data-testid="mobile-jump-to-sizes"
                className="lg:hidden w-full min-h-[54px] px-4 py-3 rounded-2xl border border-orange-200/90 bg-orange-50/70 active:bg-orange-100/70 flex items-center justify-between gap-3 text-right transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-slate-600">
                    {isNonBeltSkuRoute ? 'محصولات مشابه' : 'تغییر سایز یا کد کالا'}
                  </div>
                  <div className="text-xs font-black text-slate-900 mt-0.5 truncate">
                    {isNonBeltSkuRoute ? 'SKU فعلی:' : 'سایز فعلی:'}{' '}
                    <span className="font-mono text-[#E06518]" dir="ltr">
                      {selectedVariant?.size || displaySkuCode || displayTitle}
                    </span>{' '}
                    <span className="font-semibold text-slate-500">
                      {isNonBeltSkuRoute ? `(از ${toPersianDigits(visibleVariants.length)} محصول مستقل)` : `(از ${toPersianDigits(visibleVariants.length)} سایز)`}
                    </span>
                  </div>
                </div>
                <span className="shrink-0 h-8 px-2.5 rounded-lg bg-white border border-orange-200 text-[11px] font-bold text-[#E06518] inline-flex items-center gap-1">
                  <span>{isNonBeltSkuRoute ? 'مشاهده مشابه‌ها' : 'لیست سایزها'}</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </span>
              </button>
            )}

            {/* Clean Action & Order Card */}
            <div
              data-testid="belt-purchase-card"
              className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 space-y-4 shadow-2xs"
            >
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 pb-3.5 border-b border-slate-100">
                <div className="space-y-1 min-w-0">
                  <div className="text-[11px] font-semibold text-slate-500">
                    {displaySkuCode ? (nonBelt ? 'کد ویترین:' : 'کد انتخاب‌شده:') : 'مدل انتخاب‌شده:'}{' '}
                    <strong data-testid="active-sku-code" className="font-mono text-slate-900 tabular-nums" dir="ltr">
                      {displaySkuCode || (nonBelt ? selectedVariantLabel || displayTitle : activeSkuCode)}
                    </strong>
                    {selectedVariant?.size && (
                      <>
                        {' '}· سایز{' '}
                        <strong className="font-mono text-[#E06518]" dir="ltr">
                          {selectedVariant.size}
                        </strong>
                      </>
                    )}
                  </div>

                  {hasVisiblePrice ? (
                    <div className="flex items-baseline gap-1.5">
                      <strong className="text-xl font-black text-slate-900 tabular-nums">
                        {formatPrice(activeUnitPrice)}
                      </strong>
                      <span className="text-xs font-semibold text-slate-500">
                        {activeCurrency} / {activeUnit}
                      </span>
                    </div>
                  ) : (
                    <div className="text-sm font-black text-slate-900">
                      قیمت از سپیدار دریافت می‌شود؛ برای این کالا درخواست پیش‌فاکتور ثبت کنید
                    </div>
                  )}
                  {sepidarCommercialLoading && <p className="text-[10px] text-slate-500">در حال دریافت قیمت و موجودی از سپیدار…</p>}
                  {sepidarCommercialError && <p className="text-[10px] leading-5 text-amber-700">{sepidarCommercialError}</p>}
                </div>

                <div
                  className={`text-[11px] font-bold shrink-0 sm:pt-0.5 ${
                    isStockKnown && activeStockCount > 0 ? 'text-emerald-700' : 'text-slate-600'
                  }`}
                >
                  {isStockKnown && activeStockCount > 0
                    ? `موجود (${toPersianDigits(activeStockCount)} ${activeUnit})`
                    : isStockKnown
                      ? 'ناموجود در انبار سپیدار'
                      : 'موجودی از سپیدار استعلام می‌شود'}
                  {isStockKnown && <div className="font-normal text-[10px] text-slate-500 mt-1">زمان داده: {new Date(stockRecord.asOf).toLocaleTimeString('fa-IR')}</div>}
                </div>
              </div>

              {/* Quantity + In-Cart Indicator */}
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="text-xs font-bold text-slate-600">تعداد:</span>
                  <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50">
                    <button
                      type="button"
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                      aria-label="کاهش تعداد"
                      className="w-11 h-11 sm:w-9 sm:h-9 text-base sm:text-sm font-bold text-slate-700 hover:bg-white hover:text-[#E06518] rounded-r-xl transition-colors cursor-pointer"
                    >
                      −
                    </button>
                    <span className="w-10 text-center text-sm sm:text-xs font-black text-slate-900 tabular-nums">
                      {toPersianDigits(quantity)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setQuantity((q) => q + 1)}
                      aria-label="افزایش تعداد"
                      className="w-11 h-11 sm:w-9 sm:h-9 text-base sm:text-sm font-bold text-slate-700 hover:bg-white hover:text-[#E06518] rounded-l-xl transition-colors cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>

                {inCartQty > 0 && (
                  <span className="text-xs font-bold text-emerald-700 tabular-nums">
                    در سبد شما: {toPersianDigits(inCartQty)} {activeUnit}
                  </span>
                )}
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  data-testid="belt-request-quote"
                  disabled={quoteBusy}
                  onClick={() => void handleQuoteRequest()}
                  className="w-full h-12 sm:h-11 rounded-xl px-4 text-sm font-bold flex items-center justify-center gap-2 transition-colors active:scale-[0.99] cursor-pointer bg-[#E06518] hover:bg-[#c85612] text-white"
                >
                  {quoteBusy ? <LoaderCircle className="w-4 h-4 shrink-0 animate-spin" /> : <FileSpreadsheet className="w-4 h-4 shrink-0" />}
                  <span>{quoteBusy ? 'در حال ثبت درخواست…' : 'ثبت درخواست پیش‌فاکتور'}</span>
                </button>

                {quoteFeedback && <p role={quoteFeedbackError ? 'alert' : 'status'} className={`rounded-xl border p-3 text-[11px] leading-6 ${quoteFeedbackError ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>{quoteFeedback}</p>}
              </div>

              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-[#E06518]" />
                  <span>ارسال از انبار مرکزی یزد</span>
                </span>
                <a
                  href="tel:03538739900"
                  className="min-h-[36px] inline-flex items-center gap-1 font-bold text-slate-700 hover:text-[#E06518]"
                >
                  <PhoneCall className="w-3.5 h-3.5 text-[#E06518]" />
                  <span dir="ltr" className="font-mono">۰۳۵-۳۸۷۳۹۹۰۰</span>
                </a>
              </div>
            </div>
          </div>

          <div className="min-w-0" id="belt-sku-selector">
            {!isNonBeltSkuRoute && (
              <ProductVariants
                variants={visibleVariants.map((variant) => ({
                  ...variant,
                  price: 0,
                  prices: undefined,
                  stock: 0,
                  stockKnown: false,
                  inquiryOnly: true,
                }))}
                selected={activeSkuCode}
                onSelect={handleSelectVariant}
                showPrices={showCommercial}
                familyCode={product.code}
                galleryImages={galleryImages}
                showAccountingCodes={!nonBelt}
              />
            )}
          </div>
        </section>

        {/* Clean 2-Tab Technical Specs & Delivery Section (No bloated 4-photo or SKU-marking blocks) */}
        <section className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden shadow-2xs">
          <div
            className="grid grid-cols-2 sm:flex border-b border-slate-100 bg-slate-50/60"
            role="tablist"
          >
            {[
              { id: 'specs' as const, shortLabel: 'مشخصات فنی', label: 'مشخصات فنی کد و خانواده', icon: Layers },
              { id: 'delivery' as const, shortLabel: 'برش و ارسال', label: 'شرایط تأمین، برش و ارسال', icon: PackageCheck },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={tab.label}
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[46px] flex items-center justify-center sm:justify-start gap-2 px-3 sm:px-5 py-3 text-xs font-black border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'border-[#E06518] text-[#E06518] bg-white'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="sm:hidden">{tab.shortLabel}</span>
                  <span className="hidden sm:inline">{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="p-4 sm:p-6">
            {activeTab === 'specs' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6">
                {selectedVariant && (
                  <div className="space-y-3">
                    <h3 className="text-xs sm:text-sm font-black text-slate-900">
                      {nonBelt ? 'مشخصات مدل انتخاب‌شده' : `مشخصات کد انتخاب‌شده (${toPersianDigits(selectedVariant.code)})`}
                    </h3>
                    <div className="overflow-hidden rounded-xl border border-slate-200/90">
                      <table className="w-full text-xs text-right">
                        <tbody className="divide-y divide-slate-100">
                          {!nonBelt && (
                          <tr className="bg-white">
                            <td className="py-2.5 px-3.5 sm:px-4 font-semibold text-slate-500 w-2/5">کد حسابداری</td>
                            <td className="py-2.5 px-3.5 sm:px-4 font-mono font-bold text-[#E06518]" dir="ltr">
                              {selectedVariant.accountingCode || (selectedVariant.code.startsWith('OWNER-') ? 'ثبت نشده' : selectedVariant.code)}
                            </td>
                          </tr>
                          )}
                          {selectedVariant.vitrinCode && (
                            <tr className="bg-slate-50/50">
                              <td className="py-2.5 px-3.5 sm:px-4 font-semibold text-slate-500">کد ویترین</td>
                              <td className="py-2.5 px-3.5 sm:px-4 font-mono font-bold text-slate-900" dir="ltr">
                                {selectedVariant.vitrinCode}
                              </td>
                            </tr>
                          )}
                          <tr className="bg-slate-50/50">
                            <td className="py-2.5 px-3.5 sm:px-4 font-semibold text-slate-500">شرح کالا</td>
                            <td className="py-2.5 px-3.5 sm:px-4 font-bold text-slate-900">{selectedVariant.name}</td>
                          </tr>
                          <tr className="bg-white">
                            <td className="py-2.5 px-3.5 sm:px-4 font-semibold text-slate-500">{nonBelt ? 'ابعاد / مشخصه مدل' : 'سایز / پروفیل'}</td>
                            <td className="py-2.5 px-3.5 sm:px-4 font-mono font-bold text-slate-900" dir="ltr">
                              {selectedVariant.size || '—'}
                            </td>
                          </tr>
                          {activeBrand && (
                            <tr className="bg-slate-50/50">
                              <td className="py-2.5 px-3.5 sm:px-4 font-semibold text-slate-500">برند سازنده</td>
                              <td className="py-2.5 px-3.5 sm:px-4 font-bold text-slate-900">{activeBrand}</td>
                            </tr>
                          )}
                          {cleanVariantSpecs.map((spec, idx) => (
                            <tr
                              key={`${spec.key}-${idx}`}
                              className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}
                            >
                              <td className="py-2.5 px-3.5 sm:px-4 font-semibold text-slate-500">{spec.key}</td>
                              <td className="py-2.5 px-3.5 sm:px-4 font-bold text-slate-800">{spec.value}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                <div className="space-y-3">
                  <h3 className="text-xs sm:text-sm font-black text-slate-900">
                    مشخصات مشترک خانواده
                  </h3>
                  {cleanFamilySpecs.length > 0 ? (
                    <div className="overflow-hidden rounded-xl border border-slate-200/90">
                      <table className="w-full text-xs text-right">
                        <tbody className="divide-y divide-slate-100">
                          {cleanFamilySpecs.map((spec, idx) => (
                            <tr
                              key={`${spec.key}-${idx}`}
                              className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}
                            >
                              <td className="py-2.5 px-3.5 sm:px-4 font-semibold text-slate-500 w-2/5">{spec.key}</td>
                              <td className="py-2.5 px-3.5 sm:px-4 font-bold text-slate-900">{spec.value}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-slate-200/90 bg-slate-50/50 p-4 text-xs text-slate-600 leading-6">
                      مشخصات مشترک مهندسی این خانواده در دسترس نیست؛ مشخصات اختصاصی هر SKU در جدول مربوط به همان محصول نمایش داده می‌شود.
                    </div>
                  )}

                  {selectedTechnicalReview?.note && (
                    <div className="rounded-xl border border-slate-200/90 bg-slate-50/60 p-4 text-xs text-slate-700 leading-6 space-y-1">
                      <h4 className="font-black text-slate-900">یادداشت فنی</h4>
                      <p>{selectedTechnicalReview.note}</p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'delivery' && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 sm:gap-4 text-xs">
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 space-y-1.5">
                  <strong className="text-slate-900 block">ارسال فوری از انبار مرکزی یزد</strong>
                  <p className="text-slate-600 leading-6">
                    سفارش‌های تأییدشده تا ساعت ۱۶ در همان روز کاری از طریق باربری، تیپاکس یا پست پیشتاز ارسال می‌شوند.
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 space-y-1.5">
                  <strong className="text-slate-900 block">{nonBelt ? 'تأمین متناسب با نیاز خط تولید' : 'برش و آپارات سفارشی تسمه'}</strong>
                  <p className="text-slate-600 leading-6">
                    {nonBelt ? 'برای انتخاب دقیق قطعه، ابعاد، جنس، ساختار و شرایط کاری دستگاه در زمان استعلام بررسی می‌شود.' : 'امکان برش تسمه در عرض دلخواه و اتصال حرارتی یا مکانیکی مطابق نقشه دستگاه وجود دارد.'}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 space-y-1.5">
                  <strong className="text-slate-900 block">تطبیق فنی و معادل‌یابی دقیق</strong>
                  <p className="text-slate-600 leading-6">
                    {nonBelt ? 'کدهای فنی با تطبیق ابعاد، جنس، ساختار و برند موردنیاز کارخانه بررسی و تأمین می‌شوند.' : 'کلیه کدهای فنی با تطبیق دقیق ابعاد، پروفیل، گام و برند کارخانه تأمین و ارسال می‌گردند.'}
                  </p>
                </div>
              </div>
            )}
          </div>
        </section>

        {isNonBeltSkuRoute && visibleVariants.length > 1 && (
          <section
            id="related-sku-products"
            data-testid="nonbelt-related-sku-links"
            className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 space-y-4"
          >
            <div className="space-y-1">
              <h2 className="text-sm font-black text-slate-900">محصولات مشابه</h2>
              <p className="text-[11px] leading-6 text-slate-500">
                هر محصول، SKU و صفحه مستقل خودش را دارد. برای دیدن مشخصات و ثبت سفارش، محصول موردنظر را جداگانه باز کنید.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {visibleVariants.filter((variant) => variant.code !== activeSkuCode).map((variant) => {
                const exactImage = (variant.images || []).find(Boolean) || '';
                const familyReferenceImage = galleryImages.find((image) => image.scope === 'family')?.url
                  || getNonBeltFamilyReferenceImages(product)[0];
                const cardImage = exactImage || familyReferenceImage;
                const basePath = location.pathname.startsWith('/consumer-dashboard/')
                  ? '/consumer-dashboard/product/'
                  : location.pathname.startsWith('/account/')
                    ? '/account/product/'
                    : '/product/';
                return (
                  <Link
                    key={variant.code}
                    to={basePath + encodeURIComponent(variant.code)}
                    className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 hover:border-[#E06518] hover:bg-orange-50/30 transition-colors"
                  >
                    <span className="w-[76px] h-[68px] shrink-0 rounded-lg border border-slate-100 bg-slate-50 flex items-center justify-center overflow-hidden">
                      {cardImage ? <img src={cardImage} alt="" loading="lazy" className="w-full h-full object-contain p-1.5" /> : <PackageCheck className="w-5 h-5 text-slate-300" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <strong className="block text-xs font-black text-slate-800 group-hover:text-[#C85612]">{variant.name || product.name}</strong>
                      <span className="block mt-1 text-[11px] text-slate-600">ابعاد / مشخصات: <b dir="ltr" className="font-mono">{variant.size || 'ثبت نشده'}</b></span>
                      {variant.vitrinCode && <span className="block mt-1 text-[10px] text-slate-500">کد ویترین: <b dir="ltr" className="font-mono">{variant.vitrinCode}</b></span>}
                      {!exactImage && familyReferenceImage && <span className="block mt-1 text-[9px] text-slate-400">تصویر مرجع خانواده</span>}
                    </span>
                    <ChevronLeft className="w-4 h-4 shrink-0 text-slate-400 group-hover:text-[#E06518]" />
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        {/* Clean Minimal Similar Families Grid (2-col on mobile, 4-col on desktop) */}
        {similarProducts.length > 0 && (
          <section className="space-y-3.5 sm:space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm sm:text-base font-black text-slate-900">
                سایر خانواده‌های مشابه
              </h2>
              {categorySlug && (
                <Link
                  to={`/category/${encodeURIComponent(categorySlug)}`}
                  className="min-h-[36px] inline-flex items-center text-xs font-bold text-[#E06518] hover:underline shrink-0"
                >
                  مشاهده همه
                </Link>
              )}
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
              {similarProducts.map((sim) => {
                const href = detailHrefFor(sim.code);
                const countVal = Math.max(1, sim.variants?.length || 0);
                return (
                  <article
                    key={sim.code}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md"
                  >
                    <Link
                      to={href}
                      className="aspect-[4/3] w-full bg-white border-b border-slate-100 p-3 sm:p-5 flex items-center justify-center overflow-hidden"
                    >
                      <ProductImage
                        src={resolveSimilarImage(sim)}
                        alt={sim.name}
                        disableFallback={true}
                        className="w-full h-full object-contain transition-transform duration-200 group-hover:scale-[1.04]"
                      />
                    </Link>
                    <div className="flex flex-1 flex-col p-3 sm:p-4 gap-2.5 sm:gap-3">
                      <div className="space-y-1">
                        <Link
                          to={href}
                          className="block text-xs sm:text-sm font-bold text-slate-900 leading-5 sm:leading-6 line-clamp-2 min-h-[2.5rem] sm:min-h-[3rem] hover:text-[#E06518] transition-colors"
                        >
                          {sim.name}
                        </Link>
                        <p className="text-[11px] sm:text-xs text-slate-500 tabular-nums">
                          {toPersianDigits(countVal)} کد کالا
                        </p>
                      </div>
                      <Link
                        to={href}
                        className="mt-auto h-9 w-full rounded-xl bg-[#E06518] hover:bg-[#c85612] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <span>مشاهده</span>
                        <ArrowLeft size={14} />
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}
      </div>

      {/* MOBILE STICKY THUMB-ZONE ACTION BAR (< lg only) */}
      <div
        data-testid="belt-mobile-sticky-bar"
        className="lg:hidden fixed inset-x-0 z-30 border-t border-slate-200/90 bg-white/95 backdrop-blur-md shadow-[0_-4px_20px_rgba(15,23,42,0.06)] px-3.5 py-2.5 pb-2.5" style={{ bottom: 'calc(88px + env(safe-area-inset-bottom))' }}
      >
        <div className="mx-auto max-w-xl flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={scrollToSkuSelector}
            className="min-w-0 text-right py-1 cursor-pointer"
          >
            <div className="flex items-center gap-1.5 text-xs font-black text-slate-900 truncate">
              <span className="font-mono text-[#E06518]" dir="ltr">
                {selectedVariant?.size || displaySkuCode || displayTitle}
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
               {displaySkuCode && (
              <span className="font-mono text-[11px] font-bold text-slate-600 tabular-nums" dir="ltr">
                  {displaySkuCode}
              </span>
               )}
            </div>
            <div className="text-[11px] font-semibold text-slate-500 truncate mt-0.5 tabular-nums">
              {hasVisiblePrice
                ? `${formatPrice(activeUnitPrice)} ${activeCurrency}`
                : inCartQty > 0
                  ? `در سبد: ${toPersianDigits(inCartQty)} ${activeUnit}`
                  : `تعداد: ${toPersianDigits(quantity)} ${activeUnit} · ${isNonBeltSkuRoute ? 'مشاهده محصولات مشابه' : 'تغییر سایز'}`}
            </div>
          </button>

          <button
            type="button"
            data-testid="belt-mobile-request-quote"
            disabled={quoteBusy}
            onClick={() => void handleQuoteRequest()}
            className="h-11 px-5 rounded-xl text-xs font-bold shrink-0 inline-flex items-center justify-center gap-2 transition-colors active:scale-[0.98] cursor-pointer bg-[#E06518] active:bg-[#c85612] text-white shadow-xs"
          >
            {quoteBusy ? <LoaderCircle className="w-4 h-4 shrink-0 animate-spin" /> : <FileSpreadsheet className="w-4 h-4 shrink-0" />}
            <span>{quoteBusy ? 'در حال ثبت…' : 'ثبت درخواست پیش‌فاکتور'}</span>
          </button>
        </div>
      </div>

      {/* Enlarged Image Zoom Modal */}
      <Modal
        isOpen={Boolean(zoomModal)}
        onClose={() => setZoomModal(null)}
        title={zoomModal?.title || ''}
        size="xl"
      >
        {zoomModal && (
          <div className="space-y-3" dir="rtl">
            {zoomModal.subtitle && (
              <p className="text-xs font-semibold text-slate-500">{zoomModal.subtitle}</p>
            )}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 grid place-items-center max-h-[70vh] overflow-auto">
              <img
                src={zoomModal.imageUrl}
                alt={zoomModal.title}
                referrerPolicy="no-referrer"
                className="max-h-[60vh] w-auto object-contain"
              />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
