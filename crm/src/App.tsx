import { useState, useMemo, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { clearSepidarLiveRead } from './components/SepidarResourcesPreviewPanel';
import { CrmRealtimeClient } from './services/crmRealtime';
import {
  Deal,
  Pipeline,
  ViewMode,
  FilterTimeframe,
  CrmBootstrapData,
  ContactItem,
  PriceList,
  PriceListItem,
  AuthenticatedSession,
  ActiveDossierTarget,
  DossierEntityType,
  PinnedRecord,
} from './types';
import Sidebar from './components/Sidebar';
import TopHeader, { TopNotificationItem, type CrmSearchResult } from './components/TopHeader';
import { canViewModule, canAct, workspaceTitle, permittedWorkspaceRoute, routeFromHash, settingsRouteForTab, settingsTabForRoute } from './navigation';
import type { SettingsTabId } from './components/settings/types';
import AuthGate from './components/AuthGate';
import { crmApi, getAuthToken, setAuthToken, setOnUnauthorizedHandler } from './services/crmApi';
import { FormScopedDirtyTracker } from './services/formScopedDirtyTracker';
import { mergeBootstrapSections } from './services/bootstrapDelta';
import { deriveSalesDashboardMetrics } from './utils/salesDashboardMetrics';
import { CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import ModulePageToolbar from './components/ModulePageToolbar';
import { useModuleDataPage, type ModulePageConfig } from './hooks/useModuleDataPage';

// Route-level code splitting for all heavy CRM modules
const MyWorkspaceView = lazy(() => import('./components/MyWorkspaceView'));
const SalesDashboardView = lazy(() => import('./components/SalesDashboardView'));
const InquiriesInboxView = lazy(() => import('./components/InquiriesInboxView'));
const QuickSaleModal = lazy(() => import('./components/QuickSaleModal'));
const OrdersShippingView = lazy(() => import('./components/OrdersShippingView'));
const FinanceView = lazy(() => import('./components/FinanceView'));
const StaffRolesView = lazy(() => import('./components/StaffRolesView'));
const AutomationView = lazy(() => import('./components/AutomationView'));
const IndustrialProfileView = lazy(() => import('./components/IndustrialProfileView'));
const PipelineToolbar = lazy(() => import('./components/PipelineToolbar'));
const PipelineBoard = lazy(() => import('./components/PipelineBoard'));
const PipelineEditView = lazy(() => import('./components/PipelineEditView'));
const ListView = lazy(() => import('./components/ListView'));
const ForecastView = lazy(() => import('./components/ForecastView'));
const DealModal = lazy(() => import('./components/DealModal'));
const DealDetailDrawer = lazy(() => import('./components/DealDetailDrawer'));
const ActivityModal = lazy(() => import('./components/ActivityModal'));
const FilterDrawer = lazy(() => import('./components/FilterDrawer'));
const CardsView = lazy(() => import('./components/CardsView'));
const ActivitiesView = lazy(() => import('./components/ActivitiesView'));
const ContactsView = lazy(() => import('./components/ContactsView'));
const PriceListsView = lazy(() => import('./components/PriceListsView'));
const ProformasView = lazy(() => import('./components/ProformasView'));
const IntegrationsView = lazy(() => import('./components/IntegrationsView'));
const SepidarConnectionView = lazy(() => import('./components/SepidarConnectionView'));
const SepidarProformaQueueView = lazy(() => import('./components/SepidarProformaQueueView'));
const SMSView = lazy(() => import('./components/SMSView'));
const AnalyticsView = lazy(() => import('./components/AnalyticsView'));
const SettingsView = lazy(() => import('./components/settings/SettingsView'));
const CustomerDossierPage = lazy(() => import('./components/dossier/CustomerDossierPage'));
const DealDossierPage = lazy(() => import('./components/dossier/DealDossierPage'));
const OrderDossierPage = lazy(() => import('./components/dossier/OrderDossierPage'));
const ProformaDossierPage = lazy(() => import('./components/dossier/ProformaDossierPage'));
const PublicProformaPortalView = lazy(() => import('./components/PublicProformaPortalView'));
const WarehouseOperationsView = lazy(() => import('./components/warehouse/WarehouseOperationsView'));
const SalesDocumentsCenterView = lazy(() => import('./components/documents/SalesDocumentsCenterView'));

const MODULE_PAGE_CONFIGS: Record<string, ModulePageConfig> = {
  contacts: { module: 'contacts', key: 'contacts', title: 'مشتریان', filterField: 'type', filterLabel: 'نوع مشتری', filterOptions: [{ value: 'person', label: 'شخص' }, { value: 'company', label: 'شرکت' }], sorts: [{ value: 'name', label: 'نام' }, { value: 'createdAtDate', label: 'تاریخ ایجاد' }, { value: 'updatedAt', label: 'آخرین ویرایش' }] },
  deals: { module: 'deals', key: 'deals', title: 'معاملات', filterField: 'status', filterLabel: 'وضعیت معامله', filterOptions: [{ value: 'Open', label: 'باز' }, { value: 'Won', label: 'موفق' }, { value: 'Lost', label: 'ناموفق' }], sorts: [{ value: 'updatedAt', label: 'آخرین تغییر' }, { value: 'createdAt', label: 'تاریخ ایجاد' }, { value: 'amount', label: 'مبلغ' }, { value: 'title', label: 'عنوان' }] },
  proformas: { module: 'proformas', key: 'proformas', title: 'پیش‌فاکتورها', filterField: 'status', filterLabel: 'وضعیت', filterOptions: [{ value: 'inquiry_new', label: 'استعلام جدید' }, { value: 'proforma_draft', label: 'پیش‌نویس' }, { value: 'proforma_sent', label: 'ارسال‌شده' }, { value: 'customer_approved', label: 'تأیید مشتری' }, { value: 'revision_requested', label: 'درخواست اصلاح' }, { value: 'payment_completed', label: 'پرداخت‌شده' }, { value: 'final_invoice_issued', label: 'فاکتور نهایی' }, { value: 'expired', label: 'منقضی' }, { value: 'rejected', label: 'ردشده' }], sorts: [{ value: 'updatedAt', label: 'آخرین تغییر' }, { value: 'createdAt', label: 'تاریخ ایجاد' }, { value: 'proformaSerial', label: 'شماره پیش‌فاکتور' }, { value: 'payableAmount', label: 'مبلغ' }] },
  orders: { module: 'orders', key: 'orders', title: 'سفارش‌ها', filterField: 'status', filterLabel: 'وضعیت سفارش', filterOptions: [{ value: 'draft', label: 'پیش‌نویس' }, { value: 'confirmed', label: 'تأییدشده' }, { value: 'in_progress', label: 'در حال انجام' }, { value: 'completed', label: 'تکمیل‌شده' }, { value: 'cancelled', label: 'لغوشده' }, { value: 'returned', label: 'مرجوع‌شده' }], sorts: [{ value: 'updatedAt', label: 'آخرین تغییر' }, { value: 'createdAt', label: 'تاریخ ایجاد' }, { value: 'orderNumber', label: 'شماره سفارش' }, { value: 'payableAmount', label: 'مبلغ' }] },
  supply: { module: 'supply', key: 'supplyRequests', title: 'تأمین و انبار', filterField: 'status', filterLabel: 'وضعیت تأمین', filterOptions: [{ value: 'needs_check', label: 'نیازمند بررسی' }, { value: 'available', label: 'موجود' }, { value: 'reserved', label: 'رزرو' }, { value: 'shortage', label: 'کسری' }, { value: 'procuring', label: 'در حال تأمین' }, { value: 'ready_for_delivery', label: 'آماده تحویل' }], sorts: [{ value: 'updatedAt', label: 'آخرین تغییر' }, { value: 'createdAt', label: 'تاریخ ایجاد' }, { value: 'sku', label: 'کد کالا' }] },
  shipments: { module: 'shipments', key: 'shipments', title: 'مرسوله‌ها', filterField: 'status', filterLabel: 'وضعیت ارسال', filterOptions: [{ value: 'preparing', label: 'آماده‌سازی' }, { value: 'ready', label: 'آماده ارسال' }, { value: 'in_transit', label: 'در مسیر' }, { value: 'delivered', label: 'تحویل‌شده' }, { value: 'delayed', label: 'با تأخیر' }, { value: 'cancelled', label: 'لغوشده' }], sorts: [{ value: 'updatedAt', label: 'آخرین تغییر' }, { value: 'createdAt', label: 'تاریخ ایجاد' }, { value: 'code', label: 'شماره مرسوله' }, { value: 'orderNumber', label: 'شماره سفارش' }] },
  returns: { module: 'returns', key: 'returns', title: 'مرجوعی‌ها', filterField: 'status', filterLabel: 'وضعیت مرجوعی', filterOptions: [{ value: 'open', label: 'باز' }, { value: 'inspecting', label: 'در حال بررسی' }, { value: 'approved', label: 'تأییدشده' }, { value: 'rejected', label: 'ردشده' }, { value: 'completed', label: 'تکمیل‌شده' }], sorts: [{ value: 'updatedAt', label: 'آخرین تغییر' }, { value: 'createdAt', label: 'تاریخ ثبت' }, { value: 'code', label: 'شماره مرجوعی' }] },
  finance: { module: 'payments', key: 'payments', title: 'پرداخت‌ها', filterField: 'verificationStatus', filterLabel: 'تأیید مالی', filterOptions: [{ value: 'pending', label: 'منتظر بررسی' }, { value: 'approved', label: 'تأییدشده' }, { value: 'rejected', label: 'ردشده' }], sorts: [{ value: 'createdAt', label: 'تاریخ ثبت' }, { value: 'paidDateJalali', label: 'تاریخ پرداخت' }, { value: 'amount', label: 'مبلغ' }, { value: 'verificationStatus', label: 'وضعیت تأیید' }] },
  'finance-cheques': { module:'cheques',key:'cheques',title:'چک‌ها و اقساط',filterField:'status',filterLabel:'وضعیت چک',filterOptions:[{value:'pending',label:'در انتظار'},{value:'overdue',label:'سررسید گذشته'},{value:'cleared',label:'وصول‌شده'},{value:'bounced',label:'برگشتی'}],sorts:[{value:'dueDateIso',label:'سررسید'},{value:'createdAt',label:'تاریخ ثبت'}] },
  activities: { module: 'activities', key: 'activities', title: 'فعالیت‌ها و پیگیری‌ها', filterField: 'isDone', filterLabel: 'وضعیت پیگیری', filterOptions: [{ value: 'false', label: 'باز' }, { value: 'true', label: 'انجام‌شده' }], sorts: [{ value: 'dueDate', label: 'موعد' }, { value: 'updatedAt', label: 'آخرین تغییر' }, { value: 'createdAt', label: 'تاریخ ثبت' }, { value: 'title', label: 'عنوان' }] },
};

function getModulePageConfig(activeModule: string): ModulePageConfig | null {
  if (activeModule === 'orders-supply') return MODULE_PAGE_CONFIGS.supply;
  if (activeModule === 'orders-shipping') return MODULE_PAGE_CONFIGS.shipments;
  if (activeModule === 'orders-returns') return MODULE_PAGE_CONFIGS.returns;
  if (activeModule.startsWith('orders-')) return MODULE_PAGE_CONFIGS.orders;
  return MODULE_PAGE_CONFIGS[activeModule] || null;
}
const QuickCallLogModal = lazy(() => import('./components/QuickCallLogModal'));

function ModuleLoader() {
  return (
    <div className="flex-1 flex items-center justify-center py-16 text-crm-g500 text-xs gap-2" dir="rtl">
      <Loader2 className="w-5 h-5 animate-spin text-[#E56B1E]" />
      <span>در حال بارگذاری ماژول...</span>
    </div>
  );
}

export default function App() {
  // In-memory authenticated staff session
  const [session, setSession] = useState<AuthenticatedSession | null>(null);

  // Navigation & Sidebar
  const [isSidebarExpanded, setIsSidebarExpanded] = useState(() =>
    typeof window === 'undefined' || window.matchMedia('(min-width: 1024px)').matches,
  );
  const [activeNavModule, setNavRoute] = useState(() => typeof window==='undefined'?'workspace':routeFromHash(window.location.hash));
  const [sepidarQueueSummary, setSepidarQueueSummary] = useState<{configured:boolean; stats:{needsReview:number; readyToSend:number; unmatched:number; revisionRequested:number}} | null>(null);
  const [sepidarQueueError, setSepidarQueueError] = useState(false);
  const [sepidarInitialStatus, setSepidarInitialStatus] = useState('');
  const sepidarQueueBadgeCount = !sepidarQueueError && sepidarQueueSummary?.configured
    ? Object.values(sepidarQueueSummary.stats).reduce((sum, value) => sum + value, 0) : 0;
  const [activeDossier, setActiveDossier] = useState<ActiveDossierTarget | null>(null);
  const dossierTrailRef=useRef<{target:ActiveDossierTarget;snapshot:{type:DossierEntityType;record:any}|null}[]>([]);
  const pageSnapshotRef=useRef<{module:string;data:any[]}|null>(null);
  const dossierSnapshotRef=useRef<{type:DossierEntityType;record:any}|null>(null);

  // Centralized persistent CRM database state (hydrated from /api/crm/bootstrap)
  const [bootstrap, setBootstrap] = useState<CrmBootstrapData | null>(null);
  const [isBootLoading, setIsBootLoading] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [refreshState, setRefreshState] = useState<'fresh' | 'update_available' | 'connection_error'>('fresh');
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const refreshRequestRef = useRef<{ token: string; controller: AbortController; queued: boolean; promise: Promise<void> } | null>(null);
  const versionRequestRef = useRef<{ token: string; controller: AbortController; promise: Promise<void> } | null>(null);
  const bootstrapVersionRef = useRef<string | null>(null);
  const bootstrapSnapshotRef = useRef<CrmBootstrapData | null>(null);
  const bootstrapHashesRef = useRef<Record<string, string>>({});
  const hasBootstrapRef = useRef(false);
  // ISS-021: Scoped dirty state per-form — each form has independent dirty tracking.
  const formDirtyTrackerRef = useRef(new FormScopedDirtyTracker());
  const activeFormIdRef = useRef('app'); // default formId for app-level tracking
  const editedControlsRef = useRef(new Set<Element>());

  // Local pipeline editing & view states
  const [selectedPipelineId, setSelectedPipelineId] = useState('pipeline-site');
  const [isEditingPipeline, setIsEditingPipeline] = useState(false);
  const [isCreatingPipeline, setIsCreatingPipeline] = useState(false);
  const [editingPipelineData, setEditingPipelineData] = useState<Pipeline | null>(null);

  // Toolbar & View state
  const [viewMode, setViewMode] = useState<ViewMode>('kanban');
  const [filterTimeframe, setFilterTimeframe] = useState<FilterTimeframe>('all');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Modal & Drawer states
  const [isQuickSaleOpen, setIsQuickSaleOpen] = useState(false);
  const [isQuickCallLogOpen, setIsQuickCallLogOpen] = useState(false);
  const [isAddDealModalOpen, setIsAddDealModalOpen] = useState(false);
  const [editingDeal, setEditingDeal] = useState<Deal | null>(null);
  const [selectedDealForDetail, setSelectedDealForDetail] = useState<Deal | null>(null);
  const [selectedDealForActivity, setSelectedDealForActivity] = useState<Deal | null>(null);
  const [smsTargetDeal, setSmsTargetDeal] = useState<Deal | null>(null);
  const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState(false);

  // Filter drawer options
  const [warningOnly, setWarningOnly] = useState(false);
  const [selectedStageFilter, setSelectedStageFilter] = useState('all');
  const [minAmount, setMinAmount] = useState('');

  // Global Toast notification
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const showToast = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => {
      setToast((curr) => (curr?.msg === msg ? null : curr));
    }, 3600);
  }, []);

  // Register global 401 handler to return cleanly to AuthGate
  useEffect(() => {
    setOnUnauthorizedHandler(() => {
      clearSepidarLiveRead();
      setSession(null);
      setBootstrap(null);
      setActiveDossier(null);
    });
    return () => setOnUnauthorizedHandler(null);
  }, []);

  const setActiveNavModule = useCallback((requested:string)=>{
    if(!session)return;
    const route=permittedWorkspaceRoute(requested,session.effective);
    if(!route){showToast('این بخش در دسترس نقش شما نیست.','error');return;}
    dossierTrailRef.current=[];dossierSnapshotRef.current=null;
    setActiveDossier(null);setIsEditingPipeline(false);
    setNavRoute(route);
    if(routeFromHash(window.location.hash)!==route)window.history.pushState(null,'','#crm/'+route);
  },[session,showToast]);

  useEffect(()=>{
    if(!session)return;
    const restore=()=>{
      const route=permittedWorkspaceRoute(routeFromHash(window.location.hash),session.effective)||'workspace';
      dossierTrailRef.current=[];dossierSnapshotRef.current=null;
      setActiveDossier(null);setIsEditingPipeline(false);setNavRoute(route);
    };
    window.addEventListener('popstate',restore);
    window.addEventListener('hashchange',restore);
    return ()=>{window.removeEventListener('popstate',restore);window.removeEventListener('hashchange',restore);};
  },[session]);

  const closeDossier=useCallback(()=>{
    const previous=dossierTrailRef.current.pop();
    dossierSnapshotRef.current=previous?.snapshot||null;
    setActiveDossier(previous?.target||null);
  },[]);

  const openDossier = useCallback((entityType: DossierEntityType, entityId: string) => {
    const module={contact:'contacts',deal:'deals',order:'orders',proforma:'proformas'}[entityType] as 'contacts'|'deals'|'orders'|'proformas';
    if(!session||!canViewModule(session.effective,module)){showToast('پرونده در دسترس نقش شما نیست.','error');return;}
    if(activeDossier?.entityType===entityType&&activeDossier.entityId===entityId)return;
    if(activeDossier)dossierTrailRef.current.push({target:activeDossier,snapshot:dossierSnapshotRef.current});
    const page=pageSnapshotRef.current;
    dossierSnapshotRef.current=page?.module===module?{type:entityType,record:page.data.find(row=>row.id===entityId)}:null;
    setActiveDossier({ entityType, entityId, returnModule:activeNavModule });
    setSelectedDealForDetail(null);setIsEditingPipeline(false);
  }, [session,activeDossier,activeNavModule,showToast]);

  const isRecordPinned = useCallback(
    (entityType: DossierEntityType, entityId: string) =>
      (bootstrap?.pinnedRecords || []).some(
        (p) => p.entityType === entityType && p.entityId === entityId
      ),
    [bootstrap?.pinnedRecords]
  );

  // Full refreshes are session-bound, abortable and coalesced. If a refresh is
  // already running, a subsequent successful mutation queues one follow-up pass.
  const refreshBootstrap = useCallback(async (background = false) => {
    if (!session) return;
    const sessionToken = session.token;
    const current = refreshRequestRef.current;
    if (current?.token === sessionToken && !current.controller.signal.aborted) {
      if (!background) current.queued = true;
      return current.promise;
    }
    current?.controller.abort();
    const controller = new AbortController();
    const run = async (state: { token: string; controller: AbortController; queued: boolean; promise: Promise<void> }) => {
      do {
        state.queued = false;
        try {
          const res = await crmApi.bootstrapDelta(controller.signal, bootstrapHashesRef.current);
          if (controller.signal.aborted || getAuthToken() !== sessionToken || refreshRequestRef.current !== state) return;
          if (background && !state.queued && formDirtyTrackerRef.current.isDirty(activeFormIdRef.current)) {
            setRefreshState('update_available');
            break;
          }
          const next = mergeBootstrapSections<CrmBootstrapData>(bootstrapSnapshotRef.current, res.data, res.hashes);
          bootstrapSnapshotRef.current = next;
          bootstrapHashesRef.current = res.hashes || {};
          setBootstrap(next);
          hasBootstrapRef.current = true;
          bootstrapVersionRef.current = String(next.meta?.updatedAt || '');
          setBootError(null);
          setRefreshState('fresh');
          if (next.pipelines.length > 0) {
            setSelectedPipelineId((curr) =>
              next.pipelines.some((pipeline) => pipeline.id === curr) ? curr : next.pipelines[0].id
            );
          }
          setSelectedDealForDetail((curr) =>
            curr ? next.deals.find((deal) => deal.id === curr.id) || null : null
          );
        } catch (err: any) {
          if (controller.signal.aborted || err?.name === 'AbortError' || getAuthToken() !== sessionToken) return;
          setRefreshState('connection_error');
          if (!hasBootstrapRef.current) setBootError(err?.message || 'خطا در اتصال به سرور CRM');
        }
      } while (state.queued && !controller.signal.aborted && getAuthToken() === sessionToken);
      if (refreshRequestRef.current === state) {
        refreshRequestRef.current = null;
        setIsBootLoading(false);
      }
    };
    const state = { token: sessionToken, controller, queued: false, promise: Promise.resolve() };
    refreshRequestRef.current = state;
    setIsBootLoading(!hasBootstrapRef.current);
    state.promise = run(state);
    return state.promise;
  }, [session]);

  useEffect(() => {
    const token = session?.token || null;
    if (!token) {
      // Logout: clear all data immediately
      refreshRequestRef.current?.controller.abort();
      refreshRequestRef.current = null;
      versionRequestRef.current?.controller.abort();
      versionRequestRef.current = null;
      bootstrapVersionRef.current = null;
      bootstrapSnapshotRef.current = null;
      bootstrapHashesRef.current = {};
      hasBootstrapRef.current = false;
      formDirtyTrackerRef.current.resetAll();
      editedControlsRef.current.clear();
      setHasUnsavedChanges(false);
      setBootstrap(null);
      setRefreshState('fresh');
      setIsBootLoading(false);
      return;
    }
    // Session refresh: keep previous bootstrap data until new data arrives.
    // Do NOT setBootstrap(null) here — that causes tables/counters to flicker
    // to empty. The refreshBootstrap() call below will replace data when ready.
    bootstrapVersionRef.current = null;
    bootstrapSnapshotRef.current = null;
    bootstrapHashesRef.current = {};
    activeFormIdRef.current = 'app';
    hasBootstrapRef.current = false;
    formDirtyTrackerRef.current.reset(activeFormIdRef.current);
    editedControlsRef.current.clear();
    setHasUnsavedChanges(false);
    setActiveDossier(null);dossierTrailRef.current=[];dossierSnapshotRef.current=null;
    setNavRoute(permittedWorkspaceRoute(routeFromHash(window.location.hash),session.effective)||'workspace');
    setBootError(null);
    setIsBootLoading(!hasBootstrapRef.current);
    setRefreshState('fresh');
    void refreshBootstrap();
  }, [session?.token, refreshBootstrap]);

  const activeModulePageConfig = session&&permittedWorkspaceRoute(activeNavModule,session.effective)?getModulePageConfig(activeNavModule):null;
  const modulePage = useModuleDataPage(activeModulePageConfig, session?.token || null, bootstrap?.meta?.updatedAt);
  pageSnapshotRef.current=modulePage.result;

  // Track edits independently of focus. A successful write clears the dirty
  // marker only if the user has not edited again since that write began.
  useEffect(() => {
    const markEdited = (event: Event) => {
      const element = event.target;
      if (!(element instanceof Element) || element.closest('[data-crm-filter], input[type="search"]')) return;
      editedControlsRef.current.add(element);
      formDirtyTrackerRef.current.markEdited(activeFormIdRef.current);
      setHasUnsavedChanges(true);
    };
    const onMutationStart = (event: Event) => {
      const requestId = (event as CustomEvent<{ requestId: string }>).detail?.requestId;
      if (requestId) formDirtyTrackerRef.current.beginMutation(activeFormIdRef.current, requestId);
    };
    const onMutationSuccess = (event: Event) => {
      const requestId = (event as CustomEvent<{ requestId: string }>).detail?.requestId;
      if (requestId && formDirtyTrackerRef.current.completeMutation(activeFormIdRef.current, requestId)) {
        editedControlsRef.current.clear();
        setHasUnsavedChanges(false);
      }
    };
    const onMutationFailed = (event: Event) => {
      const requestId = (event as CustomEvent<{ requestId: string }>).detail?.requestId;
      if (requestId) formDirtyTrackerRef.current.failMutation(activeFormIdRef.current, requestId);
    };
    document.addEventListener('input', markEdited, true);
    document.addEventListener('change', markEdited, true);
    window.addEventListener('crm:mutation-start', onMutationStart);
    window.addEventListener('crm:mutation-success', onMutationSuccess);
    window.addEventListener('crm:mutation-failed', onMutationFailed);
    return () => {
      document.removeEventListener('input', markEdited, true);
      document.removeEventListener('change', markEdited, true);
      window.removeEventListener('crm:mutation-start', onMutationStart);
      window.removeEventListener('crm:mutation-success', onMutationSuccess);
      window.removeEventListener('crm:mutation-failed', onMutationFailed);
    };
  }, []);

  // Real-time change notification via WebSocket with polling fallback.
  // WebSocket is the primary channel; polling is kept as a resilient fallback
  // for proxies/load-balancers that do not support WebSocket upgrades.
  //
  // ISS-005/ISS-006: Scoped cache invalidation.
  // Instead of a full refreshBootstrap() on every real-time event, we map each
  // event type to the bootstrap section(s) it affects and only invalidate those
  // section hashes. refreshBootstrap() then uses bootstrapDelta, which returns
  // only sections whose hashes changed — so unrelated modules are not re-fetched.
  const EVENT_TO_SECTIONS: Record<string, string[]> = {
    proforma_created: ['proformas', 'finalInvoices'],
    proforma_approved: ['proformas'],
    proforma_rejected: ['proformas'],
    proforma_revise: ['proformas'],
    contact_created: ['contacts'],
    order_created: ['orders', 'payments'],
    order_updated: ['orders'],
    supply_created: ['supplyRequests'],
    shipment_created: ['shipments'],
    payment_created: ['payments', 'creditReservations'],
  };
  const SEPIDYAR_RESOURCE_TO_SECTIONS: Record<string, string[]> = {
    customers: ['contacts'],
    partyPhones: ['contacts'],
    partyAddresses: ['contacts'],
    quotations: ['proformas'],
    invoices: ['finalInvoices', 'orders', 'payments'],
    returnedInvoices: ['finalInvoices', 'orders', 'payments'],
    products: ['priceLists', 'priceListItems'],
    stockSummary: ['priceLists', 'priceListItems'],
    warehouses: ['priceLists', 'priceListItems'],
    itemStocks: ['priceLists', 'priceListItems'],
    units: ['settingsLists'],
    saleTypes: ['settingsLists'],
    locations: ['settingsLists'],
    currencies: ['settingsLists'],
  };

  useEffect(() => {
    if (!session?.token) return;
    const sessionToken = session.token;
    let disposed = false;
    let realtimeClient: CrmRealtimeClient | null = null;
    let fallbackTimer: number | undefined;
    let refreshDebounceTimer: number | undefined;
    let observedVersion = '';
    let pending = false;
    let consecutiveFailures = 0;
    const MAX_FAILURES = 3;
    const POLL_FALLBACK_MS = 8_000; // slower fallback when WS unavailable
    const isCurrent = () => !disposed && document.visibilityState === 'visible' && getAuthToken() === sessionToken;

    // Invalidate only the bootstrap section(s) affected by this event so the
    // next delta refresh returns just those sections instead of everything.
    const invalidateSections = (sections: string[]) => {
      for (const section of sections) {
        delete bootstrapHashesRef.current[section];
      }
    };

    const flushRealtimeRefresh = async () => {
      refreshDebounceTimer = undefined;
      if (!isCurrent()) return;
      // ISS-021: Only block refresh if the ACTIVE form is dirty — other forms'
      // unsaved changes should not block this form's real-time update.
      if (!formDirtyTrackerRef.current.isDirty(activeFormIdRef.current)) {
        await refreshBootstrap(true);
        pending = formDirtyTrackerRef.current.isDirty(activeFormIdRef.current);
        observedVersion = bootstrapVersionRef.current || observedVersion;
        setRefreshState('fresh');
      } else {
        setRefreshState('update_available');
      }
    };

    const handleRealtimeEvent = async (event: any) => {
      if (!isCurrent()) return;
      // Only react to events that affect the current user's scope.
      const relevantTypes = [
        'proforma_created',
        'proforma_approved',
        'proforma_rejected',
        'proforma_revise',
        'contact_created',
        'order_created',
        'order_updated',
        'supply_created',
        'shipment_created',
        'payment_created',
        'sepidyar_resource_synced',
      ];
      if (!relevantTypes.includes(event.type)) return;

      // ISS-006: scoped invalidation — only the affected section's hash is
      // dropped, so bootstrapDelta returns just that section (plus any others
      // that genuinely changed). Unrelated modules are not re-fetched.
      const syncedResource = event.type === 'sepidyar_resource_synced'
        ? String(event.payload?.resource || '')
        : '';
      const sections = EVENT_TO_SECTIONS[event.type] ||
        (syncedResource ? SEPIDYAR_RESOURCE_TO_SECTIONS[syncedResource] : undefined);
      if (sections) invalidateSections(sections);
      if (syncedResource) {
        window.dispatchEvent(new CustomEvent('crm:sepidyar-resource-updated', {
          detail: { resource: syncedResource, generation: event.payload?.generation },
        }));
      }

      // Mark that data changed; debounce the bootstrap delta refresh so
      // multiple rapid events coalesce into a single network request.
      pending = true;
      if (refreshDebounceTimer !== undefined) {
        window.clearTimeout(refreshDebounceTimer);
      }
      if (!formDirtyTrackerRef.current.isDirty(activeFormIdRef.current)) {
        refreshDebounceTimer = window.setTimeout(flushRealtimeRefresh, 1500);
      } else {
        setRefreshState('update_available');
      }
    };

    const startWebSocket = async () => {
      if (!isCurrent()) return;
      const fetchTicket = async (): Promise<string> => {
        const resp = await fetch('/api/crm/realtime/ticket', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${sessionToken}`,
            'Content-Type': 'application/json',
          },
        });
        if (!resp.ok) throw new Error(`Failed to obtain WS ticket: ${resp.status}`);
        const data = await resp.json();
        if (!data.ok || !data.ticket) throw new Error('Invalid WS ticket response');
        return data.ticket;
      };
      realtimeClient = new CrmRealtimeClient({
        fetchTicket,
        lastEventId: null,
        onEvent: handleRealtimeEvent,
        onConnect: () => {
          setRefreshState('fresh');
          consecutiveFailures = 0;
        },
        onDisconnect: () => {
          // Fallback polling will keep the UI updated while WS is down.
          startFallbackPolling();
        },
        onError: (err) => {
          console.error('[CRM realtime] WebSocket error:', err);
        },
      });
      await realtimeClient.connect();
    };

    const startFallbackPolling = () => {
      if (fallbackTimer !== undefined) return;
      const checkRevision = async () => {
        if (!isCurrent()) return;
        const controller = new AbortController();
        try {
          const result = await crmApi.bootstrapVersion(controller.signal, observedVersion || bootstrapVersionRef.current || undefined);
          if (!isCurrent() || controller.signal.aborted) return;
          const version = String(result.version || '');
          if (!version) throw new Error('Invalid CRM revision');
          observedVersion = version;
          consecutiveFailures = 0;
          if (result.changed || (bootstrapVersionRef.current && version !== bootstrapVersionRef.current)) pending = true;
          if (editedControlsRef.current.size && [...editedControlsRef.current].every(el => !el.isConnected)) {
            editedControlsRef.current.clear();
            formDirtyTrackerRef.current.reset(activeFormIdRef.current);
            setHasUnsavedChanges(false);
          }
          if (pending && !formDirtyTrackerRef.current.isDirty(activeFormIdRef.current)) {
            await refreshBootstrap(true);
            pending = formDirtyTrackerRef.current.isDirty(activeFormIdRef.current);
            observedVersion = bootstrapVersionRef.current || observedVersion;
          } else if (pending) {
            setRefreshState('update_available');
          } else {
            setRefreshState('fresh');
          }
        } catch (err: any) {
          consecutiveFailures += 1;
          if (isCurrent() && !controller.signal.aborted && err?.name !== 'AbortError') {
            if (consecutiveFailures >= MAX_FAILURES) {
              setRefreshState('connection_error');
            }
          }
        }
        if (isCurrent() && !disposed) {
          fallbackTimer = window.setTimeout(checkRevision, POLL_FALLBACK_MS);
        }
      };
      fallbackTimer = window.setTimeout(checkRevision, POLL_FALLBACK_MS);
    };

    const stopFallbackPolling = () => {
      if (fallbackTimer !== undefined) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = undefined;
      }
    };

    void startWebSocket();
    startFallbackPolling();

    const wake = () => {
      if (isCurrent() && !realtimeClient?.isConnected()) {
        startWebSocket();
      }
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);

    return () => {
      disposed = true;
      if (refreshDebounceTimer !== undefined) window.clearTimeout(refreshDebounceTimer);
      realtimeClient?.disconnect();
      stopFallbackPolling();
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      if (versionRequestRef.current?.token === sessionToken) versionRequestRef.current.controller.abort();
    };
  }, [session?.token, refreshBootstrap]);

  // A deferred update is applied automatically as soon as the draft is saved.
  useEffect(() => {
    if (!hasUnsavedChanges && refreshState === 'update_available') void refreshBootstrap(true);
  }, [hasUnsavedChanges, refreshState, refreshBootstrap]);

  const handleLogout = async () => {
    clearSepidarLiveRead();
    try {
      await crmApi.logout();
    } catch {
      // ignore
    }
    setAuthToken(null);
    setSession(null);
    setBootstrap(null);
    setNavRoute('workspace');setActiveDossier(null);dossierTrailRef.current=[];dossierSnapshotRef.current=null;
    if(window.location.hash.startsWith('#crm/'))window.history.replaceState(null,'',window.location.pathname+window.location.search);
  };

  // Derived data from bootstrap
  const pipelines: Pipeline[] = bootstrap?.pipelines || [];
  const deals: Deal[] = bootstrap?.deals || [];
  const contacts: ContactItem[] = bootstrap?.contacts || [];
  const priceLists: PriceList[] = bootstrap?.priceLists || [];
  const priceListItems: PriceListItem[] = bootstrap?.priceListItems || [];
  const proformas = bootstrap?.proformas || [];
  const finalInvoices = bootstrap?.finalInvoices || [];
  const customerEvents = bootstrap?.customerEvents || [];
  const apiAuditLogs = bootstrap?.apiAuditLogs || [];
  const searchResults = useMemo<CrmSearchResult[]>(() => {
    const normalize = (value: unknown) => String(value ?? '').trim().toLowerCase()
      .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
      .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
      .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
    const query = normalize(searchQuery);
    if (!session || !bootstrap || query.length < 2) return [];
    const matches = (...fields: unknown[]) => fields.some(field => normalize(field).includes(query));
    const found: CrmSearchResult[] = [];
    if (canViewModule(session.effective, 'contacts')) for (const contact of bootstrap.contacts || []) {
      if (matches(contact.name, contact.companyName, contact.mobile, contact.phone, contact.customerCode, contact.accountingCode))
        found.push({ type: 'contact', id: contact.id, label: contact.name, detail: contact.companyName || contact.mobile || contact.customerCode || 'مشتری' });
    }
    if (canViewModule(session.effective, 'deals')) for (const deal of bootstrap.deals || []) {
      if (matches(deal.title, deal.customerName, deal.code)) found.push({ type: 'deal', id: deal.id, label: deal.title, detail: deal.customerName });
    }
    if (canViewModule(session.effective, 'proformas')) for (const proforma of bootstrap.proformas || []) {
      if (matches(proforma.proformaSerial, proforma.buyer?.name, proforma.externalInquiryId)) found.push({ type: 'proforma', id: proforma.id, label: 'پیش‌فاکتور ' + proforma.proformaSerial, detail: proforma.buyer?.name || 'مشتری' });
    }
    if (canViewModule(session.effective, 'orders')) for (const order of bootstrap.orders || []) {
      if (matches(order.orderNumber, order.code, order.customerName, order.externalOrderId)) found.push({ type: 'order', id: order.id, label: 'سفارش ' + (order.orderNumber || order.code || order.id), detail: order.customerName || 'مشتری' });
    }
    return found.slice(0, 12);
  }, [bootstrap, session, searchQuery]);

  const salesMetrics = useMemo(
    () => bootstrap ? deriveSalesDashboardMetrics(bootstrap) : null,
    [bootstrap],
  );

  useEffect(() => {
    if (!session || !canViewModule(session.effective, 'proformas')) {
      setSepidarQueueSummary(null);
      setSepidarQueueError(false);
      return;
    }
    let controller: AbortController | null = null;
    const refreshSepidarQueueCount = async () => {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      try {
        const result = await crmApi.sepidarProformaQueue(1, '', '', request.signal);
        if (!request.signal.aborted) {
          setSepidarQueueSummary({
            configured: result.configured !== false,
            stats: {
              needsReview: result.stats?.needsReview ?? 0,
              readyToSend: result.stats?.readyToSend ?? 0,
              unmatched: result.stats?.unmatched ?? 0,
              revisionRequested: result.stats?.revisionRequested ?? 0,
            },
          });
          setSepidarQueueError(false);
        }
      } catch {
        if (!request.signal.aborted) setSepidarQueueError(true);
      }
    };
    let debounce: number | undefined;
    const schedule = () => { window.clearTimeout(debounce); debounce = window.setTimeout(() => void refreshSepidarQueueCount(), 200); };
    void refreshSepidarQueueCount();
    window.addEventListener('crm:sepidyar-resource-updated', schedule);
    window.addEventListener('crm:sepidar-queue-updated', schedule);
    window.addEventListener('focus', schedule);
    return () => {
      controller?.abort();
      window.clearTimeout(debounce);
      window.removeEventListener('crm:sepidyar-resource-updated', schedule);
      window.removeEventListener('crm:sepidar-queue-updated', schedule);
      window.removeEventListener('focus', schedule);
    };
  }, [session?.token, session?.effective, bootstrap?.meta?.updatedAt]);

  // Reopening the queue from the menu uses its default action inbox.
  useEffect(() => {
    if (activeNavModule !== 'sepidar-proforma-queue') setSepidarInitialStatus('');
  }, [activeNavModule]);

  const proformasBadgeCount = salesMetrics?.proformasNeedingAction.length || 0;
  const inquiriesBadgeCount = salesMetrics?.inquiriesNeedingAction.length || 0;

  const approvalsBadgeCount = useMemo(
    () => (bootstrap?.approvalRequests || []).filter((a: any) => a.status === 'pending').length,
    [bootstrap?.approvalRequests]
  );

  // ISS-023: Distinguish loading vs empty states. When loading, return null
  // so components can show a skeleton/loader instead of an empty "no data" state.
  const modulePageRecords = activeModulePageConfig
    ? (modulePage.result?.module === activeModulePageConfig.module ? modulePage.result.data : modulePage.loading ? null : [])
    : null;

  const currentPipeline = useMemo(() => {
    return pipelines.find((p) => p.id === selectedPipelineId) || pipelines[0];
  }, [pipelines, selectedPipelineId]);

  const stages = currentPipeline?.stages || [];

  // Real dynamic notifications derived from backend notifications + live state
  const liveNotifications = useMemo<TopNotificationItem[]>(() => {
    const items: TopNotificationItem[] = [];
    (bootstrap?.notifications || [])
      .filter((n: any) => !n.isRead)
      .slice(0, 6)
      .forEach((n: any) => {
        items.push({
          id: n.id,
          title: n.title,
          time: n.createdAt ? new Date(n.createdAt).toLocaleTimeString('fa-IR') : 'اکنون',
          targetModule: n.targetModule || 'workspace',
        });
      });

    deals
      .filter((d) => d.hasWarning)
      .slice(0, 2)
      .forEach((d) => {
        items.push({
          id: `warn-${d.id}`,
          title: `معامله «${d.title}» بدون فعالیت پیگیری است`,
          time: d.createdAt || 'نیاز به پیگیری',
          targetModule: 'deals',
        });
      });

    return items;
  }, [deals, bootstrap?.notifications]);

  const warningDealsCount = salesMetrics?.followupsToday.length || 0;

  const handleRefresh = async () => {
    if (formDirtyTrackerRef.current.isDirty(activeFormIdRef.current) && !window.confirm('تغییرات ذخیره‌نشده دارید. تازه‌سازی می‌تواند آن‌ها را کنار بگذارد. ادامه می‌دهید؟')) return;
    formDirtyTrackerRef.current.reset(activeFormIdRef.current);
    editedControlsRef.current.clear();
    setHasUnsavedChanges(false);
    setIsRefreshing(true);
    await refreshBootstrap();
    setTimeout(() => setIsRefreshing(false), 350);
  };

  const handleMoveDeal = async (dealId: string, targetStageId: string) => {
    const targetStage = stages.find((s) => s.id === targetStageId);
    setBootstrap((prev) =>
      prev
        ? {
            ...prev,
            deals: prev.deals.map((d) =>
              d.id === dealId
                ? { ...d, stageId: targetStageId, stageName: targetStage?.title || d.stageName }
                : d
            ),
          }
        : prev
    );
    if (selectedDealForDetail?.id === dealId) {
      setSelectedDealForDetail((prev) =>
        prev ? { ...prev, stageId: targetStageId, stageName: targetStage?.title || prev.stageName } : null
      );
    }
    try {
      await crmApi.updateDeal(dealId, {
        stageId: targetStageId,
        stageName: targetStage?.title,
      });
    } catch (err: any) {
      showToast(err?.message || 'خطا در تغییر مرحله معامله', 'error');
      await refreshBootstrap();
    }
  };

  const handleQuickAddDeal = async (stageId: string, title?: string, customerName?: string) => {
    const stageObj = stages.find((s) => s.id === stageId) || stages[0];
    try {
      await crmApi.saveDeal({
        title: title || 'معامله جدید',
        customerName: customerName || 'مشتری جدید',
        amount: 0,
        currency: 'TOMAN',
        stageId: stageObj?.id || 'negotiation',
        stageName: stageObj?.title || 'مذاکره اولیه',
        pipelineId: currentPipeline?.id || selectedPipelineId,
        pipelineName: currentPipeline?.name || 'کاریز سایت',
        hasWarning: true,
        tags: currentPipeline ? [currentPipeline.name] : [],
      });
      await refreshBootstrap();
      showToast('معامله جدید در دیتابیس ثبت شد.');
    } catch (err: any) {
      showToast(err?.message || 'خطا در ثبت معامله', 'error');
    }
  };

  const handleSaveDeal = async (dealData: Partial<Deal>) => {
    try {
      await crmApi.saveDeal(dealData);
      await refreshBootstrap();
      showToast(dealData.id ? 'تغییرات معامله ذخیره شد.' : 'معامله جدید با موفقیت ثبت شد.');
    } catch (err: any) {
      showToast(err?.message || 'خطا در ذخیره معامله', 'error');
    } finally {
      setEditingDeal(null);
    }
  };

  const handleSaveActivity = async (
    dealId: string,
    activity: { type: 'call' | 'meeting' | 'task' | 'email'; title: string; dueDate: string }
  ) => {
    try {
      await crmApi.updateDeal(dealId, {
        hasWarning: false,
        nextActivity: { ...activity, overdue: false },
      });
      await crmApi.createActivity({
        title: activity.title,
        type: activity.type === 'task' ? 'internal_task' : activity.type === 'email' ? 'message' : activity.type,
        date: activity.dueDate,
        dealId,
      });
      await refreshBootstrap();
      showToast('فعالیت پیگیری ثبت شد.');
    } catch (err: any) {
      showToast(err?.message || 'خطا در ثبت فعالیت', 'error');
    } finally {
      setSelectedDealForActivity(null);
    }
  };

  const handleDeleteDeal = async (dealId: string) => {
    try {
      await crmApi.deleteDeal(dealId);
      if (selectedDealForDetail?.id === dealId) {
        setSelectedDealForDetail(null);
      }
      await refreshBootstrap();
      showToast('معامله با موفقیت حذف شد.');
    } catch (err: any) {
      showToast(err?.message || 'خطا در حذف معامله', 'error');
    }
  };

  const handleAddNote = async (dealId: string, noteText: string) => {
    const existing = deals.find((d) => d.id === dealId);
    const updatedNotes = existing?.notes ? `${existing.notes}\n\n• ${noteText}` : noteText;
    try {
      await crmApi.updateDeal(dealId, { notes: updatedNotes });
      await refreshBootstrap();
      showToast('یادداشت به پرونده معامله اضافه شد.');
    } catch (err: any) {
      showToast(err?.message || 'خطا در ثبت یادداشت', 'error');
    }
  };

  const handlePushDealToAccounting = async (dealId: string) => {
    try {
      const res = await crmApi.pushDealToAccounting(dealId);
      await refreshBootstrap();
      showToast(res.summary || `پیش‌فاکتور ${res.invoiceNo} به حسابداری ارسال شد.`);
    } catch (err: any) {
      showToast(err?.message || 'خطا در ارسال به نرم‌افزار حسابداری', 'error');
    }
  };

  const handleOpenEditPipeline = () => {
    if (!currentPipeline) return;
    setIsCreatingPipeline(false);
    setEditingPipelineData(currentPipeline);
    setIsEditingPipeline(true);
  };

  const handleCreateNewPipeline = () => {
    const newId = `pipeline-${Date.now()}`;
    const newPipeline: Pipeline = {
      id: newId,
      name: '',
      dealSuccessRate: true,
      rottenRateAll: true,
      stages: [
        {
          id: `stage-${Date.now()}-1`,
          title: 'مذاکره اولیه',
          description: '',
          order: 1,
          successRate: 100,
          stagnantIndicator: true,
          rottenIndicator: true,
        },
        {
          id: `stage-${Date.now()}-2`,
          title: 'پیگیری',
          description: '',
          order: 2,
          successRate: 100,
          stagnantIndicator: false,
          rottenIndicator: false,
        },
        {
          id: `stage-${Date.now()}-3`,
          title: 'قیمت و نهایی کردن',
          description: '',
          order: 3,
          successRate: 100,
          stagnantIndicator: true,
          rottenIndicator: true,
        },
      ],
    };

    setIsCreatingPipeline(true);
    setEditingPipelineData(newPipeline);
    setIsEditingPipeline(true);
  };

  const handleCancelPipelineEdit = () => {
    setIsEditingPipeline(false);
    setIsCreatingPipeline(false);
    setEditingPipelineData(null);
  };

  const handleSavePipeline = async (updatedPipeline: Pipeline) => {
    try {
      await crmApi.savePipeline(updatedPipeline);
      setSelectedPipelineId(updatedPipeline.id);
      setIsEditingPipeline(false);
      setIsCreatingPipeline(false);
      setEditingPipelineData(null);
      await refreshBootstrap();
      showToast('تنظیمات کاریز ذخیره شد.');
    } catch (err: any) {
      showToast(err?.message || 'خطا در ذخیره کاریز', 'error');
    }
  };

  const handleDeletePipeline = async (pipelineId: string) => {
    if (pipelines.length <= 1) {
      showToast('نمی‌توانید تنها کاریز باقی‌مانده را حذف کنید.', 'error');
      return;
    }
    try {
      await crmApi.deletePipeline(pipelineId);
      setIsEditingPipeline(false);
      setIsCreatingPipeline(false);
      setEditingPipelineData(null);
      await refreshBootstrap();
      showToast('کاریز حذف شد.');
    } catch (err: any) {
      showToast(err?.message || 'خطا در حذف کاریز', 'error');
    }
  };

  const dealsForActiveList = activeNavModule === 'deals' && modulePageRecords ? modulePageRecords as Deal[] : deals;
  const filteredDeals = useMemo(() => {
    return dealsForActiveList.filter((deal) => {
      if (deal.pipelineId && currentPipeline && deal.pipelineId !== currentPipeline.id) {
        return false;
      }
      if (filterTimeframe === 'today_overdue' && !deal.hasWarning && !deal.nextActivity) {
        return false;
      }
      if (warningOnly && !deal.hasWarning) {
        return false;
      }
      if (selectedStageFilter !== 'all' && deal.stageId !== selectedStageFilter) {
        return false;
      }
      if (minAmount && deal.amount < Number(minAmount)) {
        return false;
      }
      return true;
    });
  }, [
    dealsForActiveList,
    currentPipeline,
    filterTimeframe,
    warningOnly,
    selectedStageFilter,
    minAmount,
  ]);

  const handleResetFilters = () => {
    setWarningOnly(false);
    setSelectedStageFilter('all');
    setMinAmount('');
    setSearchQuery('');
  };

  // Public No-Login Customer Proforma Approval Link (?proformaShare=<token>)
  const publicProformaShareToken = useMemo(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('proformaShare');
  }, []);

  if (publicProformaShareToken) {
    return (
      <Suspense fallback={<ModuleLoader />}>
        <PublicProformaPortalView shareToken={publicProformaShareToken} />
      </Suspense>
    );
  }

  // Gate entire CRM behind Staff Authentication (or first-run Admin Setup)
  if (!session) {
    return <AuthGate onAuthenticated={(s) => setSession(s)} />;
  }

  if (isBootLoading && !bootstrap) {
    return (
      <div
        className="min-h-screen bg-[#F6F6F7] flex flex-col items-center justify-center gap-3 text-crm-g700 font-sans"
        dir="rtl"
      >
        <Loader2 className="w-8 h-8 animate-spin text-[#E56B1E]" />
        <p className="text-sm font-medium">در حال بارگذاری میزکار CRM صنعت‌پیش...</p>
      </div>
    );
  }

  if (bootError || !bootstrap) {
    return (
      <div
        className="min-h-screen bg-[#F6F6F7] flex flex-col items-center justify-center gap-4 p-6 text-center font-sans"
        dir="rtl"
      >
        <AlertCircle className="w-10 h-10 text-crm-danger" />
        <div className="space-y-1">
          <h1 className="text-base font-bold text-crm-g900">عدم دسترسی به سرور CRM</h1>
          <p className="text-xs text-crm-g600">{bootError || 'خطای نامشخص'}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setIsBootLoading(true);
              void refreshBootstrap();
            }}
            className="px-4 py-2 bg-[#E56B1E] text-white rounded text-xs font-bold cursor-pointer"
          >
            تلاش مجدد
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="px-4 py-2 bg-white border border-crm-g300 text-crm-g700 rounded text-xs font-bold cursor-pointer"
          >
            خروج
          </button>
        </div>
      </div>
    );
  }

  return (
    <div dir="rtl" className="crm-app-shell min-h-screen bg-crm-canvas text-crm-ink flex flex-col font-sans antialiased selection:bg-crm-brand selection:text-white">
      {/* Global Toast */}
      {toast && (
        <div
          className={`fixed bottom-20 md:bottom-5 left-4 md:left-5 z-[70] px-4 py-3 rounded-xl shadow-[var(--crm-shadow-pop)] text-[14px] font-semibold flex items-center gap-2.5 ${
            toast.type === 'error'
              ? 'bg-crm-danger text-white'
              : 'bg-crm-ink-strong text-white'
          }`}
          dir="rtl"
        >
          {toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-crm-danger shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-crm-success shrink-0" />
          )}
          <span>{toast.msg}</span>
        </div>
      )}

      {/* Right Navigation Sidebar */}
      <Sidebar
        isExpanded={isSidebarExpanded}
        onToggleExpand={() => setIsSidebarExpanded(!isSidebarExpanded)}
        activeItem={activeNavModule}
        onSelectItem={(item) => {
          setActiveNavModule(item);
          setActiveDossier(null);
          setIsEditingPipeline(false);
          if (window.matchMedia('(max-width: 767px)').matches) setIsSidebarExpanded(false);
        }}
        effectiveAuth={session.effective}
        warningDealsCount={warningDealsCount}
        proformasBadgeCount={proformasBadgeCount}
        sepidarQueueBadgeCount={sepidarQueueBadgeCount}
        inquiriesBadgeCount={inquiriesBadgeCount}
        approvalsBadgeCount={approvalsBadgeCount}
      />

      {/* Main Content Area */}
      <div
        className={`flex-1 flex flex-col min-w-0 pb-[calc(76px+env(safe-area-inset-bottom))] md:pb-0 ${
          isSidebarExpanded ? 'md:mr-[244px]' : 'md:mr-[76px]'
        }`}
      >
        <TopHeader
          pageTitle={activeDossier ? ({ contact: 'پرونده مشتری', deal: 'پرونده معامله', order: 'پرونده سفارش', proforma: 'پرونده پیش‌فاکتور' }[activeDossier.entityType]) : workspaceTitle(activeNavModule)}
          searchResults={searchResults}
          onSelectSearchResult={(result) => openDossier(result.type, result.id)}
          onToggleSidebar={() => setIsSidebarExpanded(!isSidebarExpanded)}
          onOpenQuickAdd={(type) => {
            if (type === 'deal') {
              if(!canAct(session.effective,'deals','create'))return;
              setEditingDeal(null);
              setIsAddDealModalOpen(true);
              return;
            }
            setActiveDossier(null);
            setActiveNavModule(type === 'activity' ? 'activities' : 'contacts');
            if (window.matchMedia('(max-width: 767px)').matches) setIsSidebarExpanded(false);
          }}
          onOpenQuickSale={canAct(session.effective, 'inquiries','create') ? () => setIsQuickSaleOpen(true) : undefined}
          onOpenQuickCallLog={canAct(session.effective, 'activities','create') ? () => setIsQuickCallLogOpen(true) : undefined}
          onSearchQuery={(q) => setSearchQuery(q)}
          searchQuery={searchQuery}
          notifications={liveNotifications}
          session={session}
          onLogout={handleLogout}
          onMarkAllRead={async () => {
            try {
              await crmApi.markAllNotificationsRead();
              await refreshBootstrap();
            } catch {
              // ignore
            }
          }}
          onNavigate={(mod) => {
            setActiveNavModule(mod);
            setActiveDossier(null);
            setIsEditingPipeline(false);
          }}
          pinnedRecords={bootstrap.pinnedRecords || []}
          onOpenPinnedRecord={(type, id) => openDossier(type, id)}
          onUnpinRecord={async (pin: PinnedRecord) => {
            try {
              await crmApi.togglePin({
                entityType: pin.entityType,
                entityId: pin.entityId,
                title: pin.title,
                subtitle: pin.subtitle,
              });
              await refreshBootstrap();
              showToast('از پین‌شده‌ها برداشته شد.');
            } catch (err: any) {
              showToast(err?.message || 'خطا در بروزرسانی پین', 'error');
            }
          }}
        />

        {refreshState === 'connection_error' && (
          <div className="mx-4 mt-2 text-xs text-crm-danger" role="status" aria-live="polite" dir="rtl">
            اتصال موقتاً قطع شده؛ تلاش برای اتصال مجدد به‌صورت خودکار ادامه دارد.
          </div>
        )}

        {!activeDossier && activeModulePageConfig && activeNavModule !== 'proformas' && activeNavModule !== 'contacts' && <ModulePageToolbar
          config={activeModulePageConfig}
          primaryFilter={activeModulePageConfig.module === 'orders' ? { field: 'channelGroup', label: 'کانال ثبت سفارش', options: [
            { value: 'website', label: 'فروش سایت' }, { value: 'direct', label: 'فروش مستقیم' }, { value: 'other', label: 'سایر منابع' },
          ] } : undefined}
          query={modulePage.query}
          total={modulePage.result?.module === activeModulePageConfig.module ? modulePage.result.total : 0}
          totalPages={modulePage.result?.module === activeModulePageConfig.module ? modulePage.result.totalPages : 1}
          loading={modulePage.loading}
          error={modulePage.error}
          onChange={modulePage.update}
        />}

        <Suspense fallback={<ModuleLoader />}>
          {(() => {
            if (activeDossier) {
              const handleTogglePinEntity = async (
                entityType: DossierEntityType,
                entityId: string,
                title: string,
                subtitle?: string
              ) => {
                try {
                  const res = await crmApi.togglePin({ entityType, entityId, title, subtitle });
                  await refreshBootstrap();
                  showToast(res.pinned ? 'در نوار بالا پین شد.' : 'از پین‌شده‌ها برداشته شد.');
                } catch (err: any) {
                  showToast(err?.message || 'خطا در تغییر وضعیت پین', 'error');
                }
              };

              if (activeDossier.entityType === 'contact') {
                const contact = contacts.find((c) => c.id === activeDossier.entityId) || (dossierSnapshotRef.current?.type==='contact'&&dossierSnapshotRef.current.record?.id===activeDossier.entityId?dossierSnapshotRef.current.record:undefined);
                if (contact) {
                  return (
                    <CustomerDossierPage
                      key={contact.id}
                      contact={contact}
                      bootstrap={bootstrap}
                      isPinned={isRecordPinned('contact', contact.id)}
                      onTogglePin={() =>
                        void handleTogglePinEntity(
                          'contact',
                          contact.id,
                          contact.name,
                          contact.companyName || contact.mobile
                        )
                      }
                      onBack={closeDossier}
                      onRefresh={refreshBootstrap}
                      onOpenDossier={openDossier}
                      onOpenQuickSale={() => setIsQuickSaleOpen(true)}
                      onOpenAddDeal={() => {
                        setEditingDeal(null);
                        setIsAddDealModalOpen(true);
                      }}
                      onShowToast={showToast}
                    />
                  );
                }
              }

              if (activeDossier.entityType === 'deal') {
                const deal = deals.find((d) => d.id === activeDossier.entityId) || (dossierSnapshotRef.current?.type==='deal'&&dossierSnapshotRef.current.record?.id===activeDossier.entityId?dossierSnapshotRef.current.record:undefined);
                if (deal) {
                  const dealPipe =
                    pipelines.find((p) => p.id === deal.pipelineId) || currentPipeline;
                  return (
                    <DealDossierPage
                      deal={deal}
                      stages={dealPipe?.stages || stages}
                      bootstrap={bootstrap}
                      isPinned={isRecordPinned('deal', deal.id)}
                      onTogglePin={() =>
                        void handleTogglePinEntity(
                          'deal',
                          deal.id,
                          deal.title,
                          deal.customerName
                        )
                      }
                      onBack={closeDossier}
                      onRefresh={refreshBootstrap}
                      onMoveDeal={handleMoveDeal}
                      onOpenEditModal={(d) => {
                        setEditingDeal(d);
                        setIsAddDealModalOpen(true);
                      }}
                      onDeleteDeal={async (id) => {
                        await handleDeleteDeal(id);
                        setActiveDossier(null);
                      }}
                      onPushToAccounting={handlePushDealToAccounting}
                      onOpenDossier={openDossier}
                      onShowToast={showToast}
                    />
                  );
                }
              }

              if (activeDossier.entityType === 'order') {
                const order = (bootstrap.orders || []).find(
                  (o: any) => o.id === activeDossier.entityId
                ) || (dossierSnapshotRef.current?.type==='order'&&dossierSnapshotRef.current.record?.id===activeDossier.entityId?dossierSnapshotRef.current.record:undefined);
                if (order) {
                  return (
                    <OrderDossierPage
                      key={order.id}
                      effectiveAuth={session.effective}
                      onNavigate={(mod)=>{setActiveDossier(null);setActiveNavModule(mod);}}
                      order={order}
                      bootstrap={bootstrap}
                      isPinned={isRecordPinned('order', order.id)}
                      onTogglePin={() =>
                        void handleTogglePinEntity(
                          'order',
                          order.id,
                          `سفارش ${order.orderNumber}`,
                          order.customerName
                        )
                      }
                      onBack={closeDossier}
                      onRefresh={refreshBootstrap}
                      onOpenDossier={openDossier}
                      onShowToast={showToast}
                    />
                  );
                }
              }

              if (activeDossier.entityType === 'proforma') {
                const pf = proformas.find((p) => p.id === activeDossier.entityId) || (dossierSnapshotRef.current?.type==='proforma'&&dossierSnapshotRef.current.record?.id===activeDossier.entityId?dossierSnapshotRef.current.record:undefined);
                if (pf) {
                  return (
                    <ProformaDossierPage
                      key={pf.id}
                      effectiveAuth={session.effective}
                      proforma={pf}
                      bootstrap={bootstrap}
                      isPinned={isRecordPinned('proforma', pf.id)}
                      onTogglePin={() =>
                        void handleTogglePinEntity(
                          'proforma',
                          pf.id,
                          `پیش‌فاکتور #${pf.proformaSerial}`,
                          pf.buyer?.companyName || pf.buyer?.name
                        )
                      }
                      onBack={closeDossier}
                      onRefresh={refreshBootstrap}
                      onOpenDossier={openDossier}
                      onShowToast={showToast}
                    />
                  );
                }
              }
              return <main className="crm-page"><section className="crm-section p-5"><h2 className="text-lg font-semibold">پرونده در دسترس نیست</h2><p className="text-sm text-crm-ink-muted my-3">ممکن است رکورد حذف شده، از محدوده دسترسی خارج شده یا هنوز بارگذاری نشده باشد.</p><button type="button" className="btn-secondary" onClick={closeDossier}>بازگشت به مسیر قبلی</button></section></main>;
            }
            return null;
          })() || (
          activeNavModule === 'workspace' ? (
            <main className="flex-1 overflow-auto">
              <MyWorkspaceView
                bootstrap={bootstrap}
                session={session}
                onNavigate={(mod) => setActiveNavModule(mod)}
                onOpenQuickSale={() => setIsQuickSaleOpen(true)}
                onRefresh={refreshBootstrap}
                sepidarQueueSummary={sepidarQueueSummary}
                sepidarQueueError={sepidarQueueError}
                onOpenSepidarQueue={(status) => {
                  setSepidarInitialStatus(status);
                  setActiveNavModule('sepidar-proforma-queue');
                }}
              />
            </main>
          ) : ['warehouse-ops','warehouse-exit'].includes(activeNavModule) ? (
            <main className="flex-1 overflow-auto">
              <WarehouseOperationsView key={activeNavModule} effectiveAuth={session.effective} initialTab={activeNavModule==='warehouse-exit'?'exit':undefined} onShowToast={showToast} />
            </main>
          ) : activeNavModule === 'documents-center' ? (
            <main className="flex-1 overflow-auto">
              <SalesDocumentsCenterView onOpenContact={(contactId) => openDossier('contact', contactId)} />
            </main>
          ) : ['inquiries', 'inquiries-online', 'inquiries-direct', 'inquiries-other'].includes(activeNavModule) ? (
            <main className="flex-1 overflow-auto">
              <InquiriesInboxView
                key={activeNavModule}
                workspace={activeNavModule === 'inquiries-online' ? 'website' : activeNavModule === 'inquiries-direct' ? 'direct' : activeNavModule === 'inquiries-other' ? 'other' : 'all'}
                bootstrap={bootstrap}
                session={session}
                onRefresh={refreshBootstrap}
                onNavigate={(mod) => setActiveNavModule(mod)}
                onOpenProforma={(proformaId) => openDossier('proforma', proformaId)}
              />
            </main>
          ) : activeNavModule === 'orders' || activeNavModule === 'supply' || activeNavModule.startsWith('orders-') ? (
            <main className="flex-1 overflow-auto">
              <OrdersShippingView
                key={activeNavModule}
                bootstrap={bootstrap}
                modulePageData={activeModulePageConfig ? modulePageRecords || [] : undefined}
                modulePageKey={activeModulePageConfig?.key}
                session={session}
                initialTab={
                  (activeNavModule === 'orders-supply' || activeNavModule === 'supply')
                    ? 'supply'
                    : activeNavModule === 'orders-shipping'
                    ? 'shipping'
                    : activeNavModule === 'orders-returns'
                    ? 'returns'
                    : 'orders'
                }
                onRefresh={refreshBootstrap}
                onOpenOrderDossier={(orderId) => openDossier('order', orderId)}
                onNavigate={(mod) => setActiveNavModule(mod)}
              />
            </main>
          ) : (activeNavModule === 'finance' || activeNavModule.startsWith('finance-')) ? (
            <main className="flex-1 overflow-auto">
              <FinanceView
                key={activeNavModule}
                initialTab={activeNavModule==='finance-cheques'?'cheques':activeNavModule==='finance-credit'?'credit':activeNavModule==='finance-ledger'?'ledger':'payments'}
                onNavigate={setActiveNavModule}
                bootstrap={bootstrap}
                paginatedPayments={activeModulePageConfig?.key === 'payments' ? modulePageRecords || [] : undefined}
                paginatedCheques={activeModulePageConfig?.key === 'cheques' ? modulePageRecords || [] : undefined}
                session={session}
                onRefresh={refreshBootstrap}
                onOpenDossier={(type, id) => openDossier(type, id)}
              />
            </main>
          ) : activeNavModule === 'staff' ? (
            <main className="flex-1 overflow-auto">
              <StaffRolesView
                bootstrap={bootstrap}
                session={session}
                onRefresh={refreshBootstrap}
              />
            </main>
          ) : activeNavModule === 'automation' ? (
            <main className="flex-1 overflow-auto">
              <AutomationView bootstrap={bootstrap} onRefresh={refreshBootstrap} />
            </main>
          ) : activeNavModule === 'industrial' ? (
            <main className="flex-1 overflow-auto">
              <IndustrialProfileView bootstrap={bootstrap} onRefresh={refreshBootstrap} />
            </main>
          ) : activeNavModule === 'deals' ? (
            isEditingPipeline && (editingPipelineData || currentPipeline) ? (
              <PipelineEditView
                pipeline={editingPipelineData || currentPipeline}
                isNewPipeline={isCreatingPipeline}
                onSave={handleSavePipeline}
                onCancel={handleCancelPipelineEdit}
                onDeletePipeline={handleDeletePipeline}
              />
            ) : (
              <>
                <PipelineToolbar
                  viewMode={viewMode}
                  onViewModeChange={(mode) => setViewMode(mode)}
                  filterTimeframe={filterTimeframe}
                  onFilterTimeframeChange={(tf) => setFilterTimeframe(tf)}
                  onRefresh={handleRefresh}
                  isRefreshing={isRefreshing}
                  onOpenAddDeal={() => {
                    setEditingDeal(null);
                    setIsAddDealModalOpen(true);
                  }}
                  onOpenFilterDrawer={() => setIsFilterDrawerOpen(true)}
                  selectedPipelineId={selectedPipelineId}
                  onSelectPipelineId={(id) => setSelectedPipelineId(id)}
                  pipelines={pipelines}
                  onOpenEditPipeline={handleOpenEditPipeline}
                  onCreateNewPipeline={handleCreateNewPipeline}
                  onOpenAnalytics={() => setActiveNavModule('analytics')}
                />

                <main className="flex-1 overflow-auto flex flex-col">
                  {viewMode === 'kanban' && (
                    <PipelineBoard
                      stages={stages}
                      deals={filteredDeals}
                      onDealClick={(deal) => openDossier('deal', deal.id)}
                      onQuickAddDeal={handleQuickAddDeal}
                      onMoveDeal={handleMoveDeal}
                      onOpenActivityModal={(deal) => setSelectedDealForActivity(deal)}
                      onDeleteDeal={handleDeleteDeal}
                    />
                  )}

                  {viewMode === 'list' && (
                    <ListView
                      deals={dealsForActiveList}
                      stages={stages}
                      pipelines={pipelines}
                      onDealClick={(deal) => openDossier('deal', deal.id)}
                      onOpenActivityModal={(deal) => setSelectedDealForActivity(deal)}
                      onOpenAddDeal={() => {
                        setEditingDeal(null);
                        setIsAddDealModalOpen(true);
                      }}
                      onOpenEditPipeline={handleOpenEditPipeline}
                    />
                  )}

                  {viewMode === 'forecast' && (
                    <ForecastView
                      deals={deals}
                      stages={stages}
                      pipelines={pipelines}
                      onDealClick={(deal) => openDossier('deal', deal.id)}
                      onOpenAddDeal={() => {
                        setEditingDeal(null);
                        setIsAddDealModalOpen(true);
                      }}
                      onRefresh={handleRefresh}
                      selectedPipelineId={selectedPipelineId}
                      onSelectPipelineId={(id) => setSelectedPipelineId(id)}
                    />
                  )}
                </main>
              </>
            )
          ) : activeNavModule === 'contacts' ? (
            <main className="flex-1 overflow-auto flex flex-col">
              <ContactsView
                pageToolbar={activeModulePageConfig && <ModulePageToolbar
          config={activeModulePageConfig}
          query={modulePage.query}
          total={modulePage.result?.module === activeModulePageConfig.module ? modulePage.result.total : 0}
          totalPages={modulePage.result?.module === activeModulePageConfig.module ? modulePage.result.totalPages : 1}
          loading={modulePage.loading}
          error={modulePage.error}
          onChange={modulePage.update}
          additionalFilters={[
            { field: 'priceListId', label: 'گرید قیمت', options: priceLists.map(list => ({ value: list.id, label: 'گرید ' + list.code })) },
            { field: 'paymentMethod', label: 'روش پرداخت', options: [{ value: 'cash', label: 'نقدی' }, { value: 'credit', label: 'اعتباری' }, { value: 'check', label: 'چکی' }] },
            { field: 'portalStatus', label: 'پنل مشتری', options: [{ value: 'active', label: 'فعال' }, { value: 'inactive', label: 'غیرفعال' }] },
            { field: 'isStarred', label: 'نشانه‌گذاری', options: [{ value: 'true', label: 'فقط نشان‌دارها' }] },
            { field: 'initial', label: 'حرف اول نام', options: ['الف','ب','پ','ت','ث','ج','چ','ح','خ','د','ذ','ر','ز','ژ','س','ش','ص','ض','ط','ظ','ع','غ','ف','ق','ک','گ','ل','م','ن','و','ه','ی'].map(letter => ({ value: letter, label: letter })) },
          ]}
        />}
                contacts={activeModulePageConfig?.key === 'contacts' ? (modulePageRecords as ContactItem[] | null || []) : contacts}
                serverPage={activeModulePageConfig?.key === 'contacts'}
                totalCount={modulePageRecords && activeModulePageConfig?.key === 'contacts' ? modulePage.result?.total : undefined}
                priceLists={priceLists}
                deals={deals}
                proformas={proformas}
                finalInvoices={finalInvoices}
                customerEvents={customerEvents}
                onRefreshBootstrap={refreshBootstrap}
                onOpenDeal={(deal) => openDossier('deal', deal.id)}
                onOpenContactDossier={(contactId) => openDossier('contact', contactId)}
                onShowToast={(msg, type) => showToast(msg, type)}
                onBackToDeals={() => {
                  setActiveNavModule('deals');
                  setIsEditingPipeline(false);
                }}
              />
            </main>
          ) : (activeNavModule === 'price-lists' || activeNavModule === 'products') ? (
            <main className="flex-1 overflow-auto flex flex-col">
              <PriceListsView
                priceLists={priceLists}
                items={priceListItems}
                contacts={contacts}
                onRefreshBootstrap={refreshBootstrap}
                onOpenIntegrations={() => setActiveNavModule('integrations')}
                onShowToast={(msg, type) => showToast(msg, type)}
              />
            </main>
          ) : activeNavModule === 'proformas' ? (
            <main className="flex-1 overflow-auto flex flex-col">
              <ProformasView
                pageToolbar={activeModulePageConfig && <ModulePageToolbar
          config={activeModulePageConfig}
          primaryFilter={{ field: 'source', label: 'منشأ پیش‌فاکتور', options: [
            { value: 'website_sanatpish', label: 'درخواست سایت' }, { value: 'manual', label: 'ثبت دستی CRM' },
          ] }}
          query={modulePage.query}
          total={modulePage.result?.module === activeModulePageConfig.module ? modulePage.result.total : 0}
          totalPages={modulePage.result?.module === activeModulePageConfig.module ? modulePage.result.totalPages : 1}
          loading={modulePage.loading}
          error={modulePage.error}
          onChange={modulePage.update}
        />}
                proformas={activeModulePageConfig?.key === 'proformas' ? (modulePageRecords || []) as typeof proformas : proformas}
                allProformas={proformas}
                session={session}
                finalInvoices={finalInvoices}
                sellerProfile={bootstrap.sellerProfile}
                sanatpishConfig={bootstrap.sanatpishConfig}
                syncState={bootstrap.syncState}
                contacts={contacts}
                priceLists={priceLists}
                priceListItems={priceListItems}
                salesReps={bootstrap.settingsLists?.salesReps}
                onRefreshBootstrap={refreshBootstrap}
                onOpenProformaDossier={(proformaId) => openDossier('proforma', proformaId)}
                onShowToast={(msg, type) => showToast(msg, type)}
              />
            </main>
          ) : activeNavModule === 'sepidar-proforma-queue' ? (
            <main className="flex-1 overflow-auto flex flex-col">
              <SepidarProformaQueueView
                initialStatus={sepidarInitialStatus}
                canViewContacts={canViewModule(session.effective,'contacts')}
                canReview={session.effective.isSuperAdmin||Boolean(session.effective.permissions.proformas?.includes('edit'))}
                onShowToast={(msg, type) => showToast(msg, type)}
                onOpenDossier={(contactId) => openDossier('contact', contactId)}
              />
            </main>
          ) : activeNavModule === 'sepidar' ? (
            <main className="flex-1 overflow-auto"><SepidarConnectionView /></main>
          ) : activeNavModule === 'integrations' ? (
            <main className="flex-1 overflow-auto flex flex-col">
              {bootstrap.accountingConfig?.endpoints && bootstrap.accountingConfig?.fieldMapping &&
                Array.isArray(bootstrap.accountingLogs) &&
                Array.isArray(bootstrap.websiteIntegration?.subscribedEvents) &&
                Array.isArray(bootstrap.websiteIntegration?.apiKeys) &&
                Array.isArray(bootstrap.websiteIntegration?.webhookLogs) &&
                Array.isArray(bootstrap.sanatpishConfig?.connectedScopes) ? (
                <IntegrationsView
                  accountingConfig={bootstrap.accountingConfig}
                  accountingLogs={bootstrap.accountingLogs}
                  websiteIntegration={bootstrap.websiteIntegration}
                  sanatpishConfig={bootstrap.sanatpishConfig}
                  syncState={bootstrap.syncState?.stats ? bootstrap.syncState : undefined}
                  apiAuditLogs={apiAuditLogs}
                  contacts={contacts}
                  priceListItems={priceListItems}
                  deals={deals}
                  dbMeta={bootstrap.meta}
                  onRefreshBootstrap={refreshBootstrap}
                  onShowToast={(msg, type) => showToast(msg, type)}
                />
              ) : (
                <section role="status" className="m-4 rounded-xl border border-crm-g200 bg-crm-g50 p-5 text-sm leading-7 text-crm-g700">
                  <p className="font-bold text-crm-g900">تنظیمات اتصالات در دسترس نیست.</p>
                  <p>اطلاعات کامل از سرور دریافت نشده یا دسترسی این نقش محدود است. تنظیمات ناقص ذخیره نمی‌شوند.</p>
                  <button type="button" onClick={() => void refreshBootstrap()} className="mt-3 rounded-lg border border-crm-g300 px-3 py-1.5 font-semibold">دریافت دوباره اطلاعات</button>
                </section>
              )}
            </main>
          ) : activeNavModule === 'activities' ? (
            <main className="flex-1 overflow-auto flex flex-col">
              <ActivitiesView
                deals={deals}
                initialActivities={modulePageRecords && activeModulePageConfig?.key === 'activities' ? modulePageRecords as any[] : bootstrap.activities || []}
                onRefreshBootstrap={refreshBootstrap}
                onOpenDeal={(deal) => openDossier('deal', deal.id)}
                onBackToDeals={() => {
                  setActiveNavModule('deals');
                  setIsEditingPipeline(false);
                }}
              />
            </main>
          ) : activeNavModule === 'cards' ? (
            <main className="flex-1 overflow-auto flex flex-col">
              <CardsView
                deals={deals}
                initialCards={bootstrap.cards || []}
                initialPipelines={bootstrap.cardPipelines || []}
                staffUsers={bootstrap.staffUsers || []}
                onRefreshBootstrap={refreshBootstrap}
                onOpenDeal={(deal) => openDossier('deal', deal.id)}
                onBackToDeals={() => {
                  setActiveNavModule('deals');
                  setIsEditingPipeline(false);
                }}
              />
            </main>
          ) : activeNavModule === 'sms' ? (
            <main className="flex-1 overflow-auto flex flex-col">
              <SMSView
                deals={deals}
                contacts={contacts}
                pipelines={pipelines}
                initialSentSMS={bootstrap?.smsMessages || []}
                initialTargetDeal={smsTargetDeal}
                bootstrap={bootstrap}
                onRefreshBootstrap={refreshBootstrap}
                onBackToDeals={() => {
                  setActiveNavModule('deals');
                  setIsEditingPipeline(false);
                  setSmsTargetDeal(null);
                }}
                onOpenDeal={(deal) => openDossier('deal', deal.id)}
                onCreateDeal={async (dealData) => {
                  await handleSaveDeal({
                    ...dealData,
                    stageId: stages[0]?.id || 'sms-lead',
                    stageName: stages[0]?.title || 'دریافت پیامک',
                    pipelineId: selectedPipelineId,
                  });
                }}
              />
            </main>
          ) : activeNavModule.startsWith('analytics') ? (
            <main className="flex-1 overflow-auto flex flex-col">
              <AnalyticsView
                effectiveAuth={session.effective}
                onNavigate={setActiveNavModule}
                deals={deals}
                pipelines={pipelines}
                stages={stages}
                activities={bootstrap.activities || []}
                salesGoals={bootstrap.salesGoals || []}
                commissionRules={bootstrap.commissionRules || []}
                commissionRecords={bootstrap.commissionRecords || []}
                staffUsers={bootstrap.staffUsers || []}
                onRefreshBootstrap={refreshBootstrap}
                initialSubTab={
                  activeNavModule === 'analytics-reports'
                    ? 'reports'
                    : activeNavModule === 'analytics-goals'
                    ? 'goals'
                    : 'dashboard'
                }
                onBackToDeals={() => {
                  setActiveNavModule('deals');
                  setIsEditingPipeline(false);
                }}
                onOpenDeal={(deal) => openDossier('deal', deal.id)}
              />
            </main>
          ) : activeNavModule === 'settings' || activeNavModule.startsWith('settings') ? (
            <main className="flex-1 overflow-auto flex flex-col">
              <SettingsView
                initialTab={settingsTabForRoute(activeNavModule) as SettingsTabId}
                onSelectTab={tab=>setActiveNavModule(settingsRouteForTab(tab))}
                session={session}
                bootstrap={bootstrap}
                contacts={contacts}
                priceLists={priceLists}
                priceListItems={priceListItems}
                deals={deals}
                importLogs={bootstrap.importLogs}
                exportLogs={bootstrap.exportLogs}
                settingsLists={bootstrap.settingsLists}
                onRefreshBootstrap={refreshBootstrap}
                onShowToast={showToast}
                onBackToDeals={() => {
                  setActiveNavModule('deals');
                  setIsEditingPipeline(false);
                }}
              />
            </main>
          ) : (
            <main className="flex-1 overflow-auto">
              <section className="crm-page"><p role="status">این مسیر در دسترس نیست.</p><button className="btn-secondary" onClick={()=>setActiveNavModule('workspace')}>بازگشت به میزکار</button></section>
            </main>
          ))}

          {/* Modals & Drawers */}
          {isQuickSaleOpen && (
            <QuickSaleModal
              isOpen={isQuickSaleOpen}
              onClose={() => setIsQuickSaleOpen(false)}
              bootstrap={bootstrap}
              onSuccess={refreshBootstrap}
            />
          )}

          {isQuickCallLogOpen && (
            <QuickCallLogModal
              isOpen={isQuickCallLogOpen}
              onClose={() => setIsQuickCallLogOpen(false)}
              contacts={contacts}
              deals={deals}
              currentUserName={session.user.fullName}
              onSaved={refreshBootstrap}
              onShowToast={showToast}
            />
          )}

          {isAddDealModalOpen && (
            <DealModal
              isOpen={isAddDealModalOpen}
              onClose={() => {
                setIsAddDealModalOpen(false);
                setEditingDeal(null);
              }}
              stages={stages}
              pipelines={pipelines}
              selectedPipelineId={selectedPipelineId}
              onSaveDeal={handleSaveDeal}
              initialDeal={editingDeal}
              contacts={contacts}
              priceLists={priceLists}
              priceListItems={priceListItems}
              salesReps={bootstrap.settingsLists?.salesReps}
            />
          )}

          {selectedDealForDetail && (
            <DealDetailDrawer
              deal={selectedDealForDetail}
              isOpen={!!selectedDealForDetail}
              onClose={() => setSelectedDealForDetail(null)}
              stages={stages}
              onMoveDeal={handleMoveDeal}
              onOpenActivityModal={(deal) => setSelectedDealForActivity(deal)}
              onOpenEditModal={(deal) => {
                setEditingDeal(deal);
                setIsAddDealModalOpen(true);
              }}
              onDeleteDeal={handleDeleteDeal}
              onAddNote={handleAddNote}
              onSendSMS={(deal) => {
                setSmsTargetDeal(deal);
                setSelectedDealForDetail(null);
                setActiveNavModule('sms');
              }}
              onPushToAccounting={handlePushDealToAccounting}
            />
          )}

          {selectedDealForActivity && (
            <ActivityModal
              deal={selectedDealForActivity}
              isOpen={!!selectedDealForActivity}
              onClose={() => setSelectedDealForActivity(null)}
              onSaveActivity={handleSaveActivity}
            />
          )}

          {isFilterDrawerOpen && (
            <FilterDrawer
              isOpen={isFilterDrawerOpen}
              onClose={() => setIsFilterDrawerOpen(false)}
              stages={stages}
              warningOnly={warningOnly}
              onToggleWarningOnly={setWarningOnly}
              selectedStageFilter={selectedStageFilter}
              onSelectStageFilter={setSelectedStageFilter}
              minAmount={minAmount}
              onMinAmountChange={setMinAmount}
              onResetFilters={handleResetFilters}
            />
          )}

        </Suspense>
      </div>
    </div>
  );
}
