import { PortalInquiries } from "../components/portal/PortalInquiries";
import { PortalRecentOrders } from "../components/portal/PortalRecentOrders";
import { PortalTools } from "../components/portal/PortalTools";
import { PortalShell } from "../components/portal/PortalShell";
import { PortalClub } from "../components/portal/PortalClub";
import React, { useState, useMemo, useEffect } from "react";
import * as XLSX from "xlsx";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Award,
  FileSpreadsheet,
  Download,
  ShoppingCart,
  Search,
  Gift,
  TrendingUp,
  CheckCircle2,
  Package,
  FileText,
  Sparkles,
  ShieldCheck,
  ArrowLeft,
  Plus,
  Clock,
  Building2,
  LogOut,
  Layers,
  CreditCard,
  BarChart3,
  Tag,
  Bell,
  MapPin,
  Truck,
  Printer,
  RefreshCw,
  User,
  Lock,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { databaseStorageEnabled } from "../services/durableStorage";
import { projectCustomerCrmOrders } from "../utils/customerCrmOrders";
import { orderStatusLabels } from "../components/portal/ConsumerOrderTimeline";
import { CustomerOrderFilters } from "../components/portal/CustomerOrderFilters";
import { customerOrderFilters, matchesCustomerOrderFilter, matchesQuoteFilter, parseCustomerOrderFilter, type CustomerOrderFilter } from "../utils/customerOrderFilters";
import {
  pricingCreditService,
  CatalogSkuPriceItem,
  CustomerRewardAssignment,
} from "../services/pricingCreditService";
import {
  portalContentService,
  PortalBannerItem,
  PortalAnnouncementItem,
  ClubTierMilestoneConfig,
} from "../services/portalContentService";
import { getManagedCatalogProducts, subscribeCatalogChanges } from "../data/mockGenerator";
import { CATEGORIES } from "../data/categories";
import { Customer, Product } from "../types";
import { toPersianDigits } from "../utils/formatters";

const formatPrice = (amount: number | undefined) =>
  new Intl.NumberFormat("fa-IR").format(amount ?? 0);

type AccountSepidarSku = CatalogSkuPriceItem & {
  currency: 'IRR' | 'TOMAN';
  availableQuantity: number | null;
  priceAvailable: boolean;
  stockAvailable: boolean;
};

export const AccountPage: React.FC = () => {
  const { currentUser, logout } = useAuth();
  const { submitInquiryItems, inquiries, orders: portalOrders } = useCart();
  const navigate = useNavigate();

  // اگر کاربر عادی (ثبت‌نامی) باشد، اجازه ورود به پنل خرید بالا (/account) را ندارد و به /consumer-dashboard هدایت می‌شود
  useEffect(() => {
    if (
      currentUser &&
      !portalContentService.isHighVolumeCustomer(currentUser)
    ) {
      navigate("/consumer-dashboard", { replace: true });
    }
  }, [currentUser, navigate]);

  // Commercial data is never read from local price lists. Product master,
  // customer prices and stock are loaded from the authenticated Sepidar bridge.
  const [catalogSkus, setCatalogSkus] = useState<AccountSepidarSku[]>([]);
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const [catalogCommercialWarning, setCatalogCommercialWarning] = useState('');
  const [isDownloadingPriceList, setIsDownloadingPriceList] = useState(false);
  const [sepidarInvoices, setSepidarInvoices] = useState<any[]>([]);
  const [sepidarInvoicesLoading, setSepidarInvoicesLoading] = useState(false);
  const [sepidarInvoicesError, setSepidarInvoicesError] = useState('');
  const [clubMilestones, setClubMilestones] = useState<ClubTierMilestoneConfig[]>(
    () => portalContentService.getClubMilestones(),
  );
  const [portalTick, setPortalTick] = useState(0);

  const refreshData = () => {
    setClubMilestones(portalContentService.getClubMilestones());
    setPortalTick((t) => t + 1);
  };

  useEffect(() => {
    window.addEventListener("atlas-portal-content-updated", refreshData);
    const unsubscribeCatalog = subscribeCatalogChanges(refreshData);
    return () => {
      unsubscribeCatalog();
      window.removeEventListener("atlas-portal-content-updated", refreshData);
    };
  }, []);

  // مشتری فعلی بر اساس کاربر لاگین‌شده از CRM (بدون هیچ‌گونه سوئیچر دستی برای مشتری)
  const currentCustomer = currentUser!;
  const canViewCustomerPrices = currentCustomer.canViewPrices === true;

  const activePriceListCode = 'SEPIDAR';

  // تنظیمات محتوا و دسترسی‌های پنل (ترکیب عمومی + تکی برای این مشتری)
  const resolvedConfig = useMemo(
    () =>
      portalContentService.getResolvedConfigForCustomer(
        "high_volume",
        currentCustomer.id,
      ),
    [currentCustomer.id, portalTick],
  );

  const portalLabel = (text: string) => resolvedConfig.labels[text] ?? text;

  const activeBanners: PortalBannerItem[] = useMemo(
    () =>
      portalContentService.getBannersForCustomer(
        "high_volume",
        currentCustomer.id,
        activePriceListCode,
      ),
    [currentCustomer.id, activePriceListCode, portalTick],
  );

  const activeAnnouncements: PortalAnnouncementItem[] = useMemo(
    () =>
      portalContentService.getAnnouncementsForCustomer(
        "high_volume",
        currentCustomer.id,
        activePriceListCode,
      ),
    [currentCustomer.id, activePriceListCode, portalTick],
  );

  const enabledMenus = useMemo(
    () =>
      resolvedConfig.menus.filter(
        (m) =>
          m.enabled &&
          (m.id !== "purchase_list" ||
            resolvedConfig.permissions.allowQuickSkuOrder),
      ),
    [resolvedConfig.menus, resolvedConfig.permissions.allowQuickSkuOrder],
  );

  const [entryParams] = useSearchParams();
  const [orderFilter, setOrderFilter] = useState<CustomerOrderFilter>(() => parseCustomerOrderFilter(entryParams.get("filter")));
  useEffect(() => { setOrderFilter(parseCustomerOrderFilter(entryParams.get("filter"))); }, [entryParams]);
  const [activeTab, setActiveTabState] = useState<string>("overview");
  useEffect(() => {
    const requested = entryParams.get("tab");
    if (requested && enabledMenus.some((m) => m.id === requested))
      setActiveTabState(requested);
  }, [entryParams, enabledMenus]);

  const setActiveTab = (id: string) => {
    if (enabledMenus.some((m) => m.id === id)) setActiveTabState(id);
  };
  useEffect(() => {
    if (!enabledMenus.some((m) => m.id === activeTab)) {
      setActiveTabState(enabledMenus[0]?.id || "");
    }
  }, [enabledMenus, activeTab]);

  const myRewards: CustomerRewardAssignment[] = useMemo(() => {
    const res = pricingCreditService.getRewardsForCustomer(currentCustomer);
    return Array.isArray(res) ? res : [];
  }, [currentCustomer, portalTick]);

  // محاسبه دقیق وضعیت حجم خرید و نمودار میله‌ای باشگاه مشتریان (بدون امکان تغییر دستی سطح توسط مشتری)
  const clubChartData = useMemo(() => {
    // Purchase volume is financial data; do not use stale website-local values.
    const vol = 0;
    const milestones = [...clubMilestones].sort(
      (a, b) => a.minPurchaseVolume - b.minPurchaseVolume,
    );
    const maxVolume = Math.max(
      ...milestones.map((m) => m.minPurchaseVolume),
      vol,
      1200000000,
    );

    // پیدا کردن سطح فعلی بر اساس حجم خرید یا تخصیص مدیریت
    let currentMilestone: ClubTierMilestoneConfig | undefined;
    for (const m of milestones) {
      if (vol >= m.minPurchaseVolume) {
        currentMilestone = m;
      }
    }

    const nextMilestone = milestones.find((m) => m.minPurchaseVolume > vol);
    const remainingToNext = nextMilestone
      ? Math.max(0, nextMilestone.minPurchaseVolume - vol)
      : 0;
    const overallProgressPercent =
      milestones.length === 0
        ? 0
        : nextMilestone
          ? Math.min(
              100,
              Math.round((vol / nextMilestone.minPurchaseVolume) * 100),
            )
          : 100;

    return {
      vol,
      milestones,
      maxVolume,
      currentMilestone,
      nextMilestone,
      remainingToNext,
      overallProgressPercent,
    };
  }, [currentCustomer, clubMilestones, activePriceListCode]);

  // Search, Category Filter & Pagination for "لیست قیمت من"
  const [skuSearch, setSkuSearch] = useState("");
  const [selectedCategoryName, setSelectedCategoryName] =
    useState<string>("all");
  const [skuPage, setSkuPage] = useState(1);
  const [orderQuantities, setOrderQuantities] = useState<
    Record<string, number>
  >({});
  // The order list is operational; official documents require a verified Sepidar match.
  const orders = useMemo(() => projectCustomerCrmOrders(portalOrders, currentUser?.id, databaseStorageEnabled()), [portalOrders, currentUser?.id]);
  const filteredOrders = orders.filter((o) => matchesCustomerOrderFilter(o, orderFilter));
  const filterCounts = Object.fromEntries(customerOrderFilters.map(([key]) => [key, orders.filter((o) => matchesCustomerOrderFilter(o, key)).length + inquiries.filter((q) => matchesQuoteFilter(q, key)).length])) as Record<CustomerOrderFilter, number>;
  const [toast, setToast] = useState<string | null>(null);
  const skusPerPage = 14;

  useEffect(() => {
    let active = true;
    const loadSepidarCatalogPage = async () => {
      setCatalogLoading(true);
      setCatalogError('');
      setCatalogCommercialWarning('');
      try {
        const params = new URLSearchParams({
          q: skuSearch.trim(),
          limit: String(skusPerPage),
          offset: String((skuPage - 1) * skusPerPage),
        });
        const response = await fetch('/api/portal/sepidar/products?' + params.toString(), {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.success) {
          throw new Error(payload.message || 'فهرست کالا از سپیدار در دسترس نیست.');
        }
        const products = Array.isArray(payload.data?.items) ? payload.data.items : [];
        const total = Math.max(0, Number(payload.data?.total) || products.length);
        const localMetadata = pricingCreditService.getAllCatalogSkuItems();
        let mappingRequired = false;
        const enriched: AccountSepidarSku[] = await Promise.all(products.map(async (product: any) => {
          let price: any = null;
          let stock: any = null;
          const readJson = async (url: string) => {
            try {
              const result = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
              const body = await result.json().catch(() => ({}));
              if (!result.ok || !body.success) {
                if (['CRM_SITE_CUSTOMER_NOT_LINKED','SEPIDAR_CUSTOMER_MAPPING_REQUIRED','PORTAL_CUSTOMER_LINK_REQUIRED'].includes(String(body.code || ''))) mappingRequired = true;
                return null;
              }
              return body.data;
            } catch {
              return null;
            }
          };
          if (canViewCustomerPrices && currentCustomer.canViewStock === true) {
            const commercial = await readJson('/api/portal/sepidar/products/' + encodeURIComponent(String(product.sku)) + '/commercial');
            price = commercial?.price || null;
            stock = commercial?.stock || null;
          } else {
            const [priceResult, stockResult] = await Promise.all([
              canViewCustomerPrices ? readJson('/api/portal/sepidar/products/' + encodeURIComponent(String(product.sku)) + '/price') : Promise.resolve(null),
              currentCustomer.canViewStock === true ? readJson('/api/portal/sepidar/products/' + encodeURIComponent(String(product.sku)) + '/stock') : Promise.resolve(null),
            ]);
            price = priceResult;
            stock = stockResult;
          }
          const meta = localMetadata.find((item) => item.code === String(product.sku) || item.code === String(product.accountingCode || ''));
          return {
            code: String(product.sku || ''),
            name: String(product.name || meta?.name || product.sku || ''),
            familyCode: meta?.familyCode || String(product.sku || ''),
            familyName: meta?.familyName || String(product.name || ''),
            categoryName: meta?.categoryName || String(product.category || 'سایر'),
            size: meta?.size || '',
            brand: meta?.brand || '',
            unit: String(product.unit || meta?.unit || 'عدد'),
            baseRetailPrice: 0,
            basePrice: price && Number.isFinite(Number(price.unitPrice)) ? Number(price.unitPrice) : 0,
            currency: price?.currency === 'TOMAN' ? 'TOMAN' as const : 'IRR' as const,
            availableQuantity: stock && Number.isFinite(Number(stock.availableQuantity)) ? Number(stock.availableQuantity) : null,
            priceAvailable: Boolean(price),
            stockAvailable: Boolean(stock),
          };
        }));
        if (!active) return;
        setCatalogTotal(total);
        setCatalogSkus(enriched);
        if (mappingRequired) setCatalogCommercialWarning('برای نمایش قیمت و موجودی، پرونده مشتری باید در CRM به کد حساب دقیق سپیدار متصل شود.');
      } catch (error) {
        if (!active) return;
        setCatalogSkus([]);
        setCatalogTotal(0);
        setCatalogError(error instanceof Error ? error.message : 'دریافت کالاهای سپیدار ناموفق بود.');
      } finally {
        if (active) setCatalogLoading(false);
      }
    };
    void loadSepidarCatalogPage();
    return () => { active = false; };
  }, [skuSearch, skuPage, currentCustomer.id, canViewCustomerPrices, currentCustomer.canViewStock]);

  useEffect(() => {
    if (activeTab !== 'orders_pricelist' && activeTab !== 'overview') return;
    let active = true;
    const loadSepidarInvoices = async () => {
      setSepidarInvoicesLoading(true);
      setSepidarInvoicesError('');
      try {
        const response = await fetch('/api/portal/sepidar/invoices?limit=20&offset=0', {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.success) throw new Error(payload.message || 'فاکتورهای سپیدار در دسترس نیستند.');
        if (active) setSepidarInvoices(Array.isArray(payload.data?.items) ? payload.data.items : []);
      } catch (error) {
        if (active) {
          setSepidarInvoices([]);
          setSepidarInvoicesError(error instanceof Error ? error.message : 'دریافت فاکتورهای سپیدار ناموفق بود.');
        }
      } finally {
        if (active) setSepidarInvoicesLoading(false);
      }
    };
    void loadSepidarInvoices();
    return () => { active = false; };
  }, [activeTab, currentCustomer.id]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const availableFamilyCategories = useMemo(() => {
    const set = new Set<string>();
    catalogSkus.forEach((s) => {
      if (s.categoryName) set.add(s.categoryName);
    });
    return Array.from(set);
  }, [catalogSkus]);

  const filteredSkus = useMemo(() =>
    selectedCategoryName === "all"
      ? catalogSkus
      : catalogSkus.filter((s) => s.categoryName === selectedCategoryName),
  [catalogSkus, selectedCategoryName]);

  useEffect(() => {
    setSkuPage(1);
  }, [skuSearch, selectedCategoryName]);
  const totalSkuPages = Math.max(1, Math.ceil(catalogTotal / skusPerPage));
  const paginatedSkus = filteredSkus;

  const handleRequestSkuQuote = async (skuItem: CatalogSkuPriceItem) => {
    if (
      !resolvedConfig.permissions.allowQuickSkuOrder ||
      !enabledMenus.some((m) => m.id === "orders_pricelist")
    ) return;
    const qty = Math.max(1, orderQuantities[skuItem.code] || 5);
    const catalog = getManagedCatalogProducts();
    const family = catalog.find((product) => product.code === skuItem.familyCode);
    const variant = family?.variants?.find((item: any) =>
      [item.code, item.accountingCode, item.vitrinCode]
        .some((value) => String(value || "").trim().toLowerCase() === skuItem.code.toLowerCase()),
    );
    const inquiryProduct: Product = family ? {
      ...family,
      code: skuItem.code,
      name: skuItem.name,
      brand: skuItem.brand || family.brand,
      unit: skuItem.unit,
      variantSize: skuItem.size,
      accountingCode: variant?.accountingCode || skuItem.code,
      vitrinCode: variant?.vitrinCode,
      technicalSpecs: variant?.technicalSpecs || [],
      inquiryOnly: true,
      stock: 0,
      prices: { base: 0, retail: 0, wholesale: 0, dealer: 0 },
    } : {
      code: skuItem.code,
      name: skuItem.name,
      brand: skuItem.brand || '',
      categorySlug: 'sepidar',
      categoryName: skuItem.categoryName || 'سایر',
      subcategory: '',
      technicalSpecs: [],
      prices: { base: 0, retail: 0, wholesale: 0, dealer: 0 },
      stock: 0,
      inquiryOnly: true,
      images: [],
      tags: [],
      unit: skuItem.unit || 'عدد',
      accountingCode: skuItem.code,
      variantSize: skuItem.size,
    };
    try {
      const result = await submitInquiryItems([{
        product: inquiryProduct,
        quantity: qty,
      }]);
      showToast(`درخواست پیش‌فاکتور ${result.requestNumber} برای ${toPersianDigits(qty)} ${skuItem.unit} ثبت شد؛ نتیجه را در سفارش‌های من ببینید.`);
      navigate("/account?tab=orders_pricelist&filter=quote_pending");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "ثبت درخواست پیش‌فاکتور انجام نشد.");
    }
  };

  // دانلود اکسل لیست قیمت من (بدون کلمه «اختصاصی» یا کدهای داخلی)
  const handleDownloadMyPriceListExcel = async () => {
    if (!resolvedConfig.permissions.allowExcelPriceListDownload || !enabledMenus.some((m) => m.id === "orders_pricelist")) return;
    if (!canViewCustomerPrices) {
      showToast("دسترسی مشاهده قیمت برای این حساب فعال نیست؛ با پشتیبانی تماس بگیرید.");
      return;
    }
    setIsDownloadingPriceList(true);
    try {
      const rows: any[] = [];
      let offset = 0;
      const limit = 100;
      for (let pageIndex = 0; pageIndex < 100; pageIndex++) {
        const response = await fetch('/api/portal/sepidar/prices?limit=' + limit + '&offset=' + offset, {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.success) throw new Error(payload.message || 'دریافت قیمت‌های سپیدار ناموفق بود.');
        const items = Array.isArray(payload.data?.items) ? payload.data.items : [];
        rows.push(...items.map((item: any) => ({
          'کد کالا': item.sku,
          'قیمت واحد': item.unitPrice,
          'واحد پول': item.currency === 'TOMAN' ? 'تومان' : 'ریال',
          'گروه قیمت سپیدار': item.priceListCode || '',
          'اعتبار از': item.validFrom || '',
          'اعتبار تا': item.validUntil || '',
          'زمان دریافت': item.asOf || '',
        })));
        if (!items.length || items.length < limit || rows.length >= Number(payload.data?.total || 0)) break;
        offset += items.length;
      }
      if (!rows.length) throw new Error('قیمت فعالی برای این حساب در سپیدار پیدا نشد.');
      const sheet = XLSX.utils.json_to_sheet(rows);
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, 'Sepidar Prices');
      XLSX.writeFile(book, 'Sepidar-Customer-Prices.xlsx');
      showToast('فایل قیمت اختصاصی از سپیدار دریافت و آماده شد.');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'دریافت فایل قیمت سپیدار ناموفق بود.');
    } finally {
      setIsDownloadingPriceList(false);
    }
  };

  const handleBannerAction = (banner: PortalBannerItem) => {
    if (banner.ctaLinkOrTab.startsWith("/")) {
      navigate(banner.ctaLinkOrTab);
    } else if (enabledMenus.some((m) => m.id === banner.ctaLinkOrTab)) {
      setActiveTab(banner.ctaLinkOrTab);
    } else {
      setActiveTab("orders_pricelist");
    }
  };

  // رندر نمودار میله‌ای بصری باشگاه مشتریان (قابل استفاده در پیشخوان و تب باشگاه)
  const renderClubMilestoneBarChart = (showEnterClubButton: boolean) =>
    enabledMenus.some((m) => m.id === "club_rewards") ? (
      <PortalClub
        portal="high_volume"
        user={currentCustomer}
        texts={resolvedConfig.uiTexts}
        labels={resolvedConfig.labels}
        onDetails={
          showEnterClubButton ? () => setActiveTab("club_rewards") : undefined
        }
      />
    ) : null;

  return (
    <div dir="rtl">
      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 left-5 z-50 max-w-md bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-2xl border border-amber-500/40 flex items-center gap-2.5 text-xs font-bold">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* =====================================================================
          TOP HEADER FOR HIGH-VOLUME CUSTOMERS (/account)
         ===================================================================== */}
      <PortalShell
        user={currentCustomer}
        menus={enabledMenus}
        activeTab={activeTab}
        onTab={setActiveTab}
        onLogout={() => {
          logout();
          navigate("/");
        }}
        texts={resolvedConfig.uiTexts}
        labels={resolvedConfig.labels}
        appearance={resolvedConfig.appearance}
        showDiscovery={resolvedConfig.permissions.showPromotionalBanners}
        discountRule={
          resolvedConfig.permissions.showPromotionalBanners
            ? resolvedConfig.customCartDiscountRule
            : undefined
        }
        banners={
          resolvedConfig.permissions.showPromotionalBanners ? activeBanners : []
        }
        onBanner={handleBannerAction}
        metrics={[
          {
            label: resolvedConfig.uiTexts.kpi1Title,
            value: clubChartData.currentMilestone?.publicTitle || "عضو باشگاه",
            visible: resolvedConfig.permissions.showKpi1,
          },
          {
            label: resolvedConfig.uiTexts.kpi2Title,
            value: `${formatPrice(clubChartData.vol)} تومان`,
            visible: resolvedConfig.permissions.showKpi2,
          },
          {
            label: resolvedConfig.uiTexts.kpi3Title,
            value: 'در انتظار دریافت از سپیدار',
            visible: false,
          },
          {
            label: resolvedConfig.uiTexts.kpi4Title,
            value: toPersianDigits(myRewards.length),
            visible: resolvedConfig.permissions.showKpi4,
          },
        ]}
      >
        {/* ===================================================================
            TAB 1: OVERVIEW (پیشخوان، نمودار میله‌ای باشگاه مشتریان، اطلاعیه‌ها و خلاصه سفارشات)
           =================================================================== */}
        {["saved_products", "purchase_list"].includes(activeTab) && (
          <PortalTools tab={activeTab} labels={resolvedConfig.labels} />
        )}
        {activeTab === "overview" && (
          <div className="space-y-6">
            {enabledMenus.some((m) => m.id === "orders_pricelist") && (
              <>
                <PortalInquiries labels={resolvedConfig.labels} />
                <PortalRecentOrders
                  title="سفارش‌های من"
                  labels={resolvedConfig.labels}
                  onOrders={() => setActiveTab("orders_pricelist")}
                />
              </>
            )}
            {/* Active Announcements */}
            {resolvedConfig.permissions.showAnnouncements &&
              activeAnnouncements.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {activeAnnouncements.map((ann) => {
                    const endLabel =
                      ann.showEndTimeToCustomer && ann.endsAt
                        ? new Date(ann.endsAt).toLocaleString("fa-IR", {
                            dateStyle: "short",
                            timeStyle: "short",
                          })
                        : null;
                    return (
                      <div
                        key={ann.id}
                        className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex items-start justify-between gap-3"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2 flex-wrap text-[11px] text-[#E06518] font-bold">
                            <Bell className="w-3.5 h-3.5" />
                            <span>
                              {ann.tag ||
                                (ann.priority === "urgent"
                                  ? "اطلاعیه فوری"
                                  : ann.priority === "important"
                                    ? "اطلاعیه مهم"
                                    : "اطلاعیه پنل خرید بالا")}
                            </span>
                            {ann.highlightValue && (
                              <>
                                <span className="text-slate-300">•</span>
                                <span className="text-emerald-700">
                                  {ann.highlightValue}
                                </span>
                              </>
                            )}
                          </div>
                          <h4 className="font-black text-xs sm:text-sm text-slate-900">
                            {ann.title}
                          </h4>
                          <p className="text-xs text-slate-600 leading-relaxed">
                            {ann.body}
                          </p>
                          {endLabel && (
                            <div className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-lg">
                              <Clock className="w-3 h-3 text-amber-600" />
                              <span>اعتبار تا: {endLabel}</span>
                            </div>
                          )}
                        </div>
                        {ann.actionLabel && ann.actionTab && (
                          <button
                            type="button"
                            onClick={() => setActiveTab(ann.actionTab!)}
                            className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-[#E06518] text-white text-[11px] font-bold shrink-0 cursor-pointer transition"
                          >
                            {ann.actionLabel}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

            {/* نمودار میله‌ای حجم خرید و سطوح باشگاه مشتریان + دکمه ورود به صفحه جوایز در زیر آن */}
            {resolvedConfig.permissions.showClubBarChart &&
              renderClubMilestoneBarChart(true)}

            {/* Quick Access Card to Orders & My Price List Excel */}
            <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <h3 className="font-black text-base text-slate-900 flex items-center gap-2">
                  <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
                  <span>
                    {portalLabel("بخش سفارشات و «اکسل لیست قیمت من»")}
                  </span>
                </h3>
                <p className="text-xs text-slate-500">
                  {portalLabel(
                    "در بخش سفارشات می‌توانید فایل اکسل کامل لیست قیمت من را دانلود کرده و اقلام مورد نیاز خود را به صورت سریع ثبت نمایید.",
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {resolvedConfig.permissions.allowExcelPriceListDownload && (
                  <button
                    type="button"
                    onClick={handleDownloadMyPriceListExcel}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center gap-2 cursor-pointer transition"
                  >
                    <Download className="w-4 h-4" />
                    <span>
                      {resolvedConfig.uiTexts.excelDownloadButtonLabel}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveTab("orders_pricelist")}
                  className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-[#E06518] text-white text-xs font-black flex items-center gap-2 cursor-pointer transition"
                >
                  <span>{portalLabel("ورود به سفارشات و لیست قیمت من")}</span>
                  <ArrowLeft className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ===================================================================
            TAB 2: ORDERS & MY PRICE LIST (سفارشات و لیست قیمت من + دانلود اکسل لیست قیمت من در همینجا)
           =================================================================== */}
        {activeTab === "orders_pricelist" && (
          <div className="space-y-6">
            {/* بخش ۱: سفارش‌های ثبت‌شده و دانلود لیست قیمت در صورت انتشار */}
            <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
                <div>
                  <h3 className="font-black text-base text-slate-900 flex items-center gap-2">
                    <Package className="w-5 h-5 text-[#E06518]" />
                    <span>سفارش‌های من</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {portalLabel(
                      "مشاهده وضعیت سفارش‌های ثبت‌شده، پیش‌فاکتورها و دریافت مستقیم فایل اکسل لیست قیمت من",
                    )}
                  </p>
                </div>

                {resolvedConfig.permissions.allowExcelPriceListDownload && (
                  <button
                    type="button"
                    onClick={handleDownloadMyPriceListExcel}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center gap-2 cursor-pointer shadow-md transition"
                  >
                    <Download className="w-4 h-4" />
                    <span>
                      {resolvedConfig.uiTexts.excelDownloadButtonLabel} (.xlsx)
                    </span>
                  </button>
                )}
              </div>

              <CustomerOrderFilters value={orderFilter} onChange={setOrderFilter} counts={filterCounts} />
              <PortalInquiries labels={resolvedConfig.labels} filter={orderFilter} hideHeader />
              {filterCounts[orderFilter] === 0 && <p className="rounded-xl bg-slate-50 p-6 text-sm text-slate-500">درخواست یا سفارشی با این وضعیت یافت نشد.</p>}
              <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-black text-slate-800">فاکتورهای رسمی سپیدار</h3>
                    <p className="mt-1 text-[11px] text-slate-500">شماره، مبلغ، وضعیت پرداخت و PDF مستقیماً از حسابداری سپیدار خوانده می‌شوند.</p>
                  </div>
                  <span className="text-[10px] font-bold text-slate-400">{toPersianDigits(sepidarInvoices.length)} سند</span>
                </div>
                {sepidarInvoicesLoading && <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">در حال دریافت فاکتورها از سپیدار…</p>}
                {sepidarInvoicesError && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-xs leading-6 text-amber-800">{sepidarInvoicesError}</p>}
                {!sepidarInvoicesLoading && !sepidarInvoicesError && sepidarInvoices.length === 0 && <p className="rounded-lg bg-slate-50 p-4 text-xs text-slate-500">فاکتور رسمی برای این حساب در سپیدار پیدا نشد.</p>}
                {sepidarInvoices.map((invoice) => (
                  <div key={invoice.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                    <div>
                      <strong className="font-mono text-sm text-slate-800" dir="ltr">{invoice.number}</strong>
                      <p className="mt-1 text-[11px] text-slate-500">{invoice.issueDate} · {invoice.paymentStatus || invoice.status || 'ثبت‌شده در سپیدار'}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <strong className="text-sm font-black text-[#E56B1E]">{formatPrice(Number(invoice.totalAmount || 0))} {invoice.currency === 'TOMAN' ? 'تومان' : 'ریال'}</strong>
                      {invoice.pdfUrl && String(invoice.pdfUrl).startsWith('https://') && <a href={invoice.pdfUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-bold text-slate-600"><FileText className="h-3.5 w-3.5" /> PDF</a>}
                    </div>
                  </div>
                ))}
              </section>
              {filteredOrders.length > 0 && <div className="overflow-x-auto rounded-2xl border border-slate-200">
                <table className="w-full text-xs text-right border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-700">
                    <tr>
                      <th className="py-3 px-4 font-bold">
                        {portalLabel("شماره سفارش / فاکتور")}
                      </th>
                      <th className="py-3 px-4 font-bold">
                        {portalLabel("تاریخ ثبت")}
                      </th>
                      <th className="py-3 px-4 font-bold">
                        {portalLabel("تعداد اقلام")}
                      </th>
                      <th className="py-3 px-4 font-bold">
                        {portalLabel("مبلغ کل سفارش (تومان)")}
                      </th>
                      <th className="py-3 px-4 font-bold">
                        {portalLabel("کد رهگیری باربری")}
                      </th>
                      <th className="py-3 px-4 font-bold">
                        {portalLabel("وضعیت ارسال")}
                      </th>
                      <th className="py-3 px-4 font-bold">وضعیت پرداخت</th>
                      <th className="py-3 px-4 font-bold">فاکتور نهایی</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {orders.length === 0 && (
                      <tr>
                        <td
                          colSpan={8}
                          className="p-6 text-center text-sm text-slate-500"
                        >
                          هنوز سفارشی برای این حساب ثبت نشده است.
                        </td>
                      </tr>
                    )}
                    {filteredOrders.map((ord) => (
                      <tr key={ord.id} className="hover:bg-slate-50">
                        <td
                          className="py-3 px-4 font-mono font-black text-slate-900"
                          dir="ltr"
                        >
                          {ord.orderNumber}
                        </td>
                        <td className="py-3 px-4">{new Date(ord.date).toLocaleDateString("fa-IR")}{ord.requestedDeliveryDate && <small className="block">تحویل درخواستی: {new Date(ord.requestedDeliveryDate + "T12:00:00Z").toLocaleDateString("fa-IR", {timeZone:"Asia/Tehran"})}</small>}{ord.deliveryNotes && <small className="block break-words">{ord.deliveryNotes}</small>}</td>
                        <td className="py-3 px-4 font-mono">
                          {toPersianDigits(ord.items.length)}
                          {portalLabel("قلم کالا")}
                        </td>
                        <td className="py-3 px-4 font-mono font-black text-emerald-700">
                          {formatPrice(ord.totalAmount)}
                          {portalLabel("تومان")}
                        </td>
                        <td
                          className="py-3 px-4 font-mono text-slate-600"
                          dir="ltr"
                        >
                          {ord.trackingCode}
                        </td>
                        <td className="py-3 px-4">
                          <span className="text-emerald-700 font-bold text-xs">
                            {orderStatusLabels[ord.status]}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs font-bold">
                          {ord.paymentStatus === "paid" ? "پرداخت تأییدشده"
                            : ord.paymentStatus === "credit_approved" ? "اعتبار تأییدشده"
                            : ord.paymentStatus === "check_approved" ? "شرایط چکی تأییدشده"
                            : ord.paymentStatus === "refunded" ? "وجه برگشت داده شده"
                            : ord.paymentStatus === "credit_rejected" ? "اعتبار ردشده"
                            : "در انتظار تأیید"}
                          {ord.paymentMethod === "credit" ? " · اعتباری" : ord.paymentMethod === "transfer" ? " · حواله" : ord.paymentMethod === "check" ? " · چکی" : ""}
                        </td>
                        <td className="py-3 px-4">
                          {ord.invoiceDocumentUrl ? (
                            <a href={ord.invoiceDocumentUrl} target="_blank" rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg bg-orange-50 px-2.5 py-1.5 font-bold text-[#E56B1E]">
                              <FileText className="h-3.5 w-3.5" />
                              دانلود PDF
                            </a>
                          ) : (
                            <span className="text-[11px] text-slate-400">هنوز صادر نشده</span>
                          )}
                          {ord.invoiceNumber && <small className="mt-1 block font-mono text-slate-500" dir="ltr">{ord.invoiceNumber}</small>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>}
            </div>

            {/* بخش ۲: جدول کامل «لیست قیمت من» و ثبت سریع در سفارش */}
            <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden space-y-4">
              <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 bg-slate-50/60">
                <div>
                  <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
                    <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
                    <span>{resolvedConfig.uiTexts.priceListSectionTitle}</span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    {portalLabel(
                      "برای هر کد کالا تعداد موردنیاز را انتخاب کنید و درخواست پیش‌فاکتور را ثبت نمایید؛ قیمت و شرایط خرید پس از بررسی کارشناسان در سفارش‌های من نمایش داده می‌شود.",
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-2.5 flex-wrap w-full sm:w-auto">
                  <div className="relative flex-1 sm:w-80">
                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={skuSearch}
                      onChange={(e) => {
                        setSkuSearch(e.target.value);
                        setSkuPage(1);
                      }}
                      placeholder="جستجوی کد کالا (مثلاً 34265) یا نام قطعه..."
                      className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-300 bg-white text-xs focus:border-[#E06518] focus:outline-none"
                    />
                  </div>
                  {resolvedConfig.permissions.allowExcelPriceListDownload && (
                    <button
                      type="button"
                      disabled={isDownloadingPriceList || !canViewCustomerPrices}
                      onClick={() => void handleDownloadMyPriceListExcel()}
                      className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                    >
                      <Download className="w-4 h-4" />
                      <span>
                        {isDownloadingPriceList ? 'در حال دریافت از سپیدار…' : resolvedConfig.uiTexts.excelDownloadButtonLabel}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* فیلتر دسته‌بندی کالاها */}
              <div className="px-5 flex items-center gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategoryName("all");
                    setSkuPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 cursor-pointer transition ${
                    selectedCategoryName === "all"
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {portalLabel("همه دسته‌بندی‌ها (")}
                  {toPersianDigits(catalogTotal)})
                </button>
                {availableFamilyCategories.map((catName) => (
                  <button
                    key={catName}
                    type="button"
                    onClick={() => {
                      setSelectedCategoryName(catName);
                      setSkuPage(1);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 cursor-pointer transition ${
                      selectedCategoryName === catName
                        ? "bg-[#E06518] text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {catName}
                  </button>
                ))}
              </div>

              {catalogCommercialWarning && <p className="mx-5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-6 text-amber-800">{catalogCommercialWarning}</p>}
              {catalogError && <p role="alert" className="mx-5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs leading-6 text-rose-700">{catalogError}</p>}
              {catalogLoading && <p className="mx-5 rounded-xl bg-slate-50 p-3 text-xs text-slate-500">در حال دریافت کالا، قیمت و موجودی از سپیدار…</p>}
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right border-collapse">
                  <thead className="bg-slate-100 border-b border-slate-200 text-slate-700">
                    <tr>
                      <th className="py-3 px-4 font-bold">
                        {portalLabel("کد کالا (SKU)")}
                      </th>
                      <th className="py-3 px-4 font-bold">
                        {portalLabel("شرح و مشخصات قطعه")}
                      </th>
                      <th className="py-3 px-4 font-bold">
                        {portalLabel("گروه کالا")}
                      </th>
                      <th className="py-3 px-4 font-bold">
                        {portalLabel("واحد")}
                      </th>
                      <th className="py-3 px-4 font-bold">موجودی قابل فروش سپیدار</th>
                      <th className="py-3 px-4 font-bold">
                        {portalLabel("قیمت واحد فعلی حساب شما")}
                      </th>
                      <th className="py-3 px-4 font-bold">
                        {portalLabel("ثبت در سفارش")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {!catalogLoading && !catalogError && paginatedSkus.length === 0 && <tr><td colSpan={7} className="p-8 text-center text-sm text-slate-500">کالایی از سپیدار برای این جست‌وجو دریافت نشد.</td></tr>}
                    {paginatedSkus.map((sku) => {
                      const myPrice = canViewCustomerPrices && sku.priceAvailable ? sku.basePrice : 0;
                      const qty = orderQuantities[sku.code] ?? 5;

                      return (
                        <tr key={sku.code} className="hover:bg-orange-50/30">
                          <td
                            className="py-3 px-4 font-mono font-black text-[#E06518]"
                            dir="ltr"
                          >
                            {sku.code}
                          </td>
                          <td className="py-3 px-4 font-bold text-slate-900">
                            <Link
                              to={`/account/product/${encodeURIComponent(sku.familyCode)}`}
                              className="hover:text-[#E06518]"
                            >
                              {sku.name}
                            </Link>
                          </td>
                          <td className="py-3 px-4 text-slate-500">
                            {sku.categoryName || sku.familyName}
                          </td>
                          <td className="py-3 px-4 text-slate-600">
                            {sku.unit}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-700">
                            {sku.stockAvailable && sku.availableQuantity !== null
                              ? toPersianDigits(sku.availableQuantity)
                              : currentCustomer.canViewStock === true ? "استعلام موجودی" : "دسترسی موجودی فعال نیست"}
                          </td>
                          <td className="py-3 px-4 font-mono font-black text-emerald-700 text-sm">
                            {myPrice > 0
                              ? `${formatPrice(myPrice)} ${sku.currency === 'TOMAN' ? 'تومان' : 'ریال'}`
                              : canViewCustomerPrices ? "در انتظار قیمت سپیدار" : "دسترسی قیمت فعال نیست"}
                          </td>
                          <td className="py-3 px-4">
                            {resolvedConfig.permissions.allowQuickSkuOrder ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min={1}
                                  value={qty}
                                  onChange={(e) =>
                                    setOrderQuantities({
                                      ...orderQuantities,
                                      [sku.code]: Math.max(
                                        1,
                                        Number(e.target.value) || 1,
                                      ),
                                    })
                                  }
                                  className="w-16 px-2 py-1.5 rounded-lg border border-slate-300 text-center font-mono font-bold bg-white"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleRequestSkuQuote(sku)}
                                  className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-[#E06518] text-white font-bold text-[11px] flex items-center gap-1 cursor-pointer transition-colors"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>{portalLabel("ثبت درخواست پیش‌فاکتور")}</span>
                                </button>
                              </div>
                            ) : (
                              <span className="text-slate-400">
                                {portalLabel("فعال")}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs">
                <span className="text-slate-500">
                  {portalLabel("صفحه")}
                  {toPersianDigits(skuPage)}
                  {portalLabel("از")}
                  {toPersianDigits(totalSkuPages)}
                  {portalLabel("(کل کدهای کالا:")}{" "}
                  {toPersianDigits(catalogTotal)})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={skuPage <= 1}
                    onClick={() => setSkuPage((p) => Math.max(1, p - 1))}
                    className="px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white disabled:opacity-40 font-bold cursor-pointer"
                  >
                    {portalLabel("قبلی")}
                  </button>
                  <button
                    type="button"
                    disabled={skuPage >= totalSkuPages}
                    onClick={() =>
                      setSkuPage((p) => Math.min(totalSkuPages, p + 1))
                    }
                    className="px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white disabled:opacity-40 font-bold cursor-pointer"
                  >
                    {portalLabel("بعدی")}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ===================================================================
            TAB 3: CUSTOMER CLUB, BAR CHART & FULL REWARDS / EVENTS PAGE
           =================================================================== */}
        {activeTab === "club_rewards" && (
          <PortalClub
            portal="high_volume"
            user={currentCustomer}
            texts={resolvedConfig.uiTexts}
            labels={resolvedConfig.labels}
            details
            showChart={resolvedConfig.permissions.showClubBarChart}
          />
        )}

        {activeTab === "profile_addresses" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-4">
              <h3 className="font-black text-base text-slate-900 flex items-center gap-2">
                <User className="w-5 h-5 text-[#E06518]" />
                <span>{portalLabel("مشخصات حساب کاربری و اطلاعات ورود")}</span>
              </h3>
              <div className="space-y-3 text-xs">
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                  <span className="text-slate-500">
                    {portalLabel("نام مجموعه / شرکت:")}
                  </span>
                  <strong className="text-slate-900">
                    {currentCustomer.companyName ||
                      currentCustomer.company ||
                      "—"}
                  </strong>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                  <span className="text-slate-500">
                    {portalLabel("نام مسئول خرید:")}
                  </span>
                  <strong className="text-slate-900">
                    {currentCustomer.fullName}
                  </strong>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                  <span className="text-slate-500">
                    {portalLabel("نام کاربری ورود به پنل:")}
                  </span>
                  <strong className="font-mono text-[#E06518]" dir="ltr">
                    {currentCustomer.username || currentCustomer.phone}
                  </strong>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                  <span className="text-slate-500">
                    {portalLabel("شماره تماس ثبت‌شده:")}
                  </span>
                  <strong className="font-mono text-slate-900" dir="ltr">
                    {currentCustomer.phone}
                  </strong>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-4">
              <h3 className="font-black text-base text-slate-900 flex items-center gap-2">
                <MapPin className="w-5 h-5 text-[#E06518]" />
                <span>{portalLabel("آدرس‌های تحویل باربری و انبار")}</span>
              </h3>
              <div className="space-y-3 text-xs">
                <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-1.5">
                  {(currentCustomer.addresses || []).length === 0 && (
                    <p>{portalLabel("آدرس تحویل هنوز ثبت نشده است.")}</p>
                  )}
                  {(currentCustomer.addresses || []).map((address) => (
                    <div
                      key={address.id}
                      className="space-y-2 border-b border-slate-200 py-3 last:border-0"
                    >
                      <strong>{address.title}</strong>
                      <p>{address.fullAddress}</p>
                      <p>
                        {address.recipientName} — {address.recipientPhone}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </PortalShell>
    </div>
  );
};
