import SepidarCustomerPanel from './SepidarCustomerPanel';
import DossierForzaSummary from './DossierForzaSummary';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  User,
  Building2,
  Star,
  Edit2,
  Plus,
  Repeat,
  RefreshCw,
  CreditCard,
  Globe,
  Briefcase,
  FileText,
  Package,
  Factory,
  Users,
  MapPin,
  CheckCircle2,
  AlertTriangle,
  Clock,
  ShieldCheck,
  Zap,
  X,
  Loader2,
  Copy,
} from 'lucide-react';
import {
  ContactItem,
  CrmBootstrapData,
  CustomerPaymentProfile,
  DossierAttachment,
  DossierEntityType,
  DossierNote,
  PaymentMethodType,
} from '../../types';
import { crmApi } from '../../services/crmApi';
import { formatCurrency, formatPersianNumber, toPersianDigits } from '../../utils/persian';
import { resolveReturnCurrency } from '../../utils/financeLedgerLinks';
import {
  CustomFieldsCard,
  DossierInlineComposer,
  DossierTopBar,
  formatFileSizeFa,
  QuickCommRow,
  ScheduledActivitiesPanel,
  UnifiedFeedItem,
  UnifiedTimelineFeed,
} from './DossierSharedBlocks';

type CustomerWorkspace = 'overview' | 'profile' | 'sales' | 'documents' | 'finance' | 'followup' | 'files' | 'history';
const CUSTOMER_WORKSPACES = [
  {id:'overview',label:'خلاصه',icon:User},
  {id:'profile',label:'مشخصات مشتری',icon:Building2},
  {id:'sales',label:'فروش و سفارش‌ها',icon:Package},
  {id:'documents',label:'اسناد فروش',icon:FileText},
  {id:'finance',label:'مالی و اعتبار',icon:CreditCard},
  {id:'followup',label:'پیگیری‌ها',icon:Clock},
  {id:'files',label:'پیوست‌ها و رسیدها',icon:Copy},
  {id:'history',label:'تاریخچه',icon:RefreshCw},
] satisfies {id:CustomerWorkspace;label:string;icon:typeof User}[];

interface CustomerDossierPageProps {
  contact: ContactItem;
  bootstrap: CrmBootstrapData;
  isPinned: boolean;
  onTogglePin: () => void;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onOpenDossier: (type: DossierEntityType, id: string) => void;
  onOpenQuickSale: () => void;
  onOpenAddDeal: () => void;
  onShowToast: (msg: string, type?: 'success' | 'error') => void;
}

const DEFAULT_PAYMENT: CustomerPaymentProfile = {
  allowedMethods: [],
  defaultMethod: 'cash',
  cashDiscountPercent: 0,
  creditLimit: 0,
  creditUsed: 0,
  creditTermDays: 30,
  checkLimit: 0,
  checkMaxDays: 45,
  activeChecksCount: 0,
  activeChecksAmount: 0,
  notes: '',
};

const METHOD_LABELS: Record<PaymentMethodType, string> = {
  cash: 'نقدی',
  credit: 'اعتباری (حساب باز)',
  check: 'چکی',
};

const SEPIDYAR_PROFILE_LABELS:Record<string,string>={
  partyId:'شناسه طرف حساب',type:'نوع شخص',name:'نام',lastName:'نام خانوادگی',title:'عنوان',code:'کد حسابداری',
  economicCode:'کد اقتصادی',identificationCode:'شناسه ملی / کد ملی',registrationCode:'شماره ثبت',website:'وب‌سایت',
  email:'ایمیل',phone:'تلفن',address:'آدرس',zipCode:'کد پستی',cityTitle:'شهر',provinceTitle:'استان',
  locationRef:'شناسه منطقه',dlRef:'شناسه تفصیلی',isInBlacklist:'فهرست سیاه',isVendor:'تأمین‌کننده',
  isBroker:'واسطه',isEmployee:'کارمند',isCustomer:'مشتری',customerGroupingRef:'شناسه گروه مشتری',
  customerCategoryForTax:'گروه مالیاتی',vendorGroupingRef:'شناسه گروه تأمین‌کننده',brokerGroupingRef:'شناسه گروه واسطه',
  birthDate:'تاریخ تولد',marriageDate:'تاریخ ازدواج',discountRate:'درصد تخفیف',maximumCredit:'سقف اعتبار',
  hasCredit:'اعتبار فعال',creditCheckingType:'نوع کنترل اعتبار',brokerCommissionRate:'درصد پورسانت',
  brokerOpeningBalance:'مانده افتتاحیه واسطه',brokerOpeningBalanceType:'نوع مانده افتتاحیه',
  partyPhoneId:'شناسه تلفن',partyAddressId:'شناسه آدرس',partyRef:'شناسه مشتری',isMain:'اصلی'
};
function sourceValue(value:string|number|boolean|null){
  return value===null||value===''?'—':typeof value==='boolean'?value?'بله':'خیر':String(value);
}
function SourceProfileFields({record}:{record:Record<string,string|number|boolean|null>}){
  return <dl className="grid gap-2 text-xs">
    {Object.entries(record).map(([field,value])=><div key={field} className="grid grid-cols-2 gap-2 border-b border-crm-g100 pb-1">
      <dt className="text-crm-g500">{SEPIDYAR_PROFILE_LABELS[field]||field}</dt><dd className="text-crm-g800 break-words">{sourceValue(value)}</dd>
    </div>)}
  </dl>;
}

export default function CustomerDossierPage({
  contact,
  bootstrap,
  isPinned,
  onTogglePin,
  onBack,
  onRefresh,
  onOpenDossier,
  onOpenQuickSale,
  onOpenAddDeal,
  onShowToast,
}: CustomerDossierPageProps) {
  const [activeWorkspace, setActiveWorkspace] = useState<CustomerWorkspace>('overview');
  const workspaceScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => { workspaceScrollRef.current?.scrollTo({top:0}); }, [activeWorkspace]);
  // On-demand edit overlays (never cluttering default reading view!)
  const [editModalMode, setEditModalMode] = useState<'profile' | 'pricing' | 'portal' | null>(null);
  const [editingDescription, setEditingDescription] = useState(false);
  const [descDraft, setDescDraft] = useState(contact.description || '');
  const [showRecurringEditor, setShowRecurringEditor] = useState(false);
  const [recEnabled, setRecEnabled] = useState(Boolean(contact.recurringFollowup?.enabled));
  const [recDays, setRecDays] = useState(contact.recurringFollowup?.intervalDays || 30);
  const [recNote, setRecNote] = useState(contact.recurringFollowup?.note || '');
  const [savingRecurring, setSavingRecurring] = useState(false);
  const [sourceDocs,setSourceDocs] = useState<Record<string,any>[]>([]);
  const [sourceDocsTotal,setSourceDocsTotal] = useState(0);
  const [sourceDocsCounts,setSourceDocsCounts] = useState({quotations:0,invoices:0,returnedInvoices:0});
  const [sourceDocsCountsAvailable,setSourceDocsCountsAvailable] = useState(false);
  const [sourceDocsStatus,setSourceDocsStatus] = useState('loading');
  const [sourceDocsPage,setSourceDocsPage] = useState(1);
  const [sourceDocsHasMore,setSourceDocsHasMore] = useState(false);
  const [sourceDocsRefresh,setSourceDocsRefresh] = useState(0);
  useEffect(() => {
    const onSourceDocumentsUpdated=(event:Event)=>{
      const detail=(event as CustomEvent<{resource?:string}>).detail;
      if(['customers','quotations','invoices','returnedInvoices'].includes(String(detail?.resource||''))){
        setSourceDocsRefresh(value=>value+1);
      }
    };
    window.addEventListener('crm:sepidyar-resource-updated',onSourceDocumentsUpdated);
    return()=>window.removeEventListener('crm:sepidyar-resource-updated',onSourceDocumentsUpdated);
  },[]);
  const [customerSourceStatus,setCustomerSourceStatus]=useState('unknown');
  const [sourceProfile,setSourceProfile]=useState<Awaited<ReturnType<typeof crmApi.sepidyarV1CustomerProfile>>['data']|null>(null);
  const [sourceProfileRefresh,setSourceProfileRefresh]=useState(0);
  useEffect(()=>{
    const onProfileUpdated=(event:Event)=>{
      const resource=(event as CustomEvent<{resource?:string}>).detail?.resource;
      if(['customers','partyPhones','partyAddresses'].includes(String(resource)))setSourceProfileRefresh(value=>value+1);
    };
    window.addEventListener('crm:sepidyar-resource-updated',onProfileUpdated);
    return()=>window.removeEventListener('crm:sepidyar-resource-updated',onProfileUpdated);
  },[]);
  useEffect(()=>{
    const controller=new AbortController();
    crmApi.sepidyarV1CustomerProfile(contact.id,controller.signal).then(result=>{
      if(!controller.signal.aborted)setSourceProfile(result.data);
    }).catch(()=>{});
    return()=>controller.abort();
  },[contact.id,sourceProfileRefresh]);
  useEffect(()=>{setSourceProfile(null);},[contact.id]);
  useEffect(() => {
    const controller = new AbortController();
    setCustomerSourceStatus('unknown');
    setSourceDocsStatus('loading');
    crmApi.sepidyarV1CustomerDocuments(contact.id,sourceDocsPage,25,controller.signal)
      .then(async result => {
        if(controller.signal.aborted)return;
        setCustomerSourceStatus(result.data.customerSourceStatus||'unknown');
        // Retain the existing historical ledger for contacts without a native
        // binding. Never combine the two lists or duplicate document counts.
        // A linked V1 source returning zero is authoritative; never resurrect deleted docs from a legacy cache.
        if(result.data.status==='not_linked'){
          try{
            const legacy=await crmApi.fetchSepidarCustomerDocuments(contact.id,(sourceDocsPage-1)*25,25,controller.signal);
            if(controller.signal.aborted)return;
            if(legacy.total>0){
              setSourceDocs(legacy.items.map(doc=>({...doc,resource:doc.document_type,external_id:doc.external_document_id})));
              setSourceDocsTotal(legacy.total);
              setSourceDocsCountsAvailable(false);
              setSourceDocsStatus('ok');
              setSourceDocsHasMore(legacy.nextOffset!==null);
              return;
            }
          }catch(error){if(controller.signal.aborted)return;}
        }
        setSourceDocs(result.data.records || []);
        setSourceDocsTotal(result.data.total || 0);
        setSourceDocsCounts(result.data.totalsByResource || {quotations:0,invoices:0,returnedInvoices:0});
        setSourceDocsCountsAvailable(Boolean(result.data.totalsByResource));
        setSourceDocsStatus(result.data.status || 'unknown');
        setSourceDocsHasMore(result.data.hasMore === true);
      })
      .catch(error => {
        if (!controller.signal.aborted && error?.name !== 'AbortError') setSourceDocsStatus('unavailable');
      });
    return () => controller.abort();
  }, [contact.id,sourceDocsPage,sourceDocsRefresh]);

  const formatSourceAmount = (value:unknown) => value===null||value===undefined||value===''||!Number.isFinite(Number(value))?'—':toPersianDigits(Number(value).toLocaleString('en-US',{maximumFractionDigits:2}));

  // Add colleague inline form
  const [showAddColleague, setShowAddColleague] = useState(false);
  const [colName, setColName] = useState('');
  const [colRole, setColRole] = useState('');
  const [colMobile, setColMobile] = useState('');

  // Add address inline form
  const [showAddAddress, setShowAddAddress] = useState(false);
  const [addrLabel, setAddrLabel] = useState('دفتر مرکزی');
  const [addrText, setAddrText] = useState('');
  const [addrCity, setAddrCity] = useState(contact.city || '');

  // Reorder state
  const [reordering, setReordering] = useState(false);
  const [composerKey, setComposerKey] = useState(0);
  const [composerDefaultTab, setComposerDefaultTab] = useState<'activity' | 'note' | 'attachment' | null>(null);

  // Edit profile/pricing form state
  const [savingEdit, setSavingEdit] = useState(false);
  const [profileDraft, setProfileDraft] = useState({
    name: contact.name || '',
    companyName: contact.companyName || '',
    mobile: contact.mobile || '',
    phone: contact.phone || '',
    email: contact.email || '',
    customerCode: contact.customerCode || '',
    accountingCode: contact.accountingCode || '',
    nationalOrEconomicId: contact.nationalOrEconomicId || '',
    city: contact.city || '',
    address: contact.address || '',
    fieldOfActivity: contact.fieldOfActivity || '',
  });
  const [priceListIdDraft, setPriceListIdDraft] = useState<string | undefined>(
    contact.priceListId || bootstrap.priceLists[0]?.id
  );
  const [paymentDraft, setPaymentDraft] = useState<CustomerPaymentProfile>({
    ...DEFAULT_PAYMENT,
    ...(contact.paymentProfile || {}),
  });
  const [portalUsername, setPortalUsername] = useState(
    contact.portalAccount?.username || contact.mobile || ''
  );

  // Related collections
  const deals = useMemo(
    () =>
      bootstrap.deals.filter((d) => d.contactId === contact.id),
    [bootstrap.deals, contact]
  );

  const proformas = useMemo(
    () =>
      bootstrap.proformas.filter((p) => p.contactId === contact.id),
    [bootstrap.proformas, contact]
  );

  const orders = useMemo(
    () =>
      (bootstrap.orders || []).filter((o: any) => o.contactId === contact.id),
    [bootstrap.orders, contact]
  );

  const invoices = useMemo(
    () =>
      bootstrap.finalInvoices.filter((inv) => inv.contactId === contact.id),
    [bootstrap.finalInvoices, contact]
  );

  const activities = useMemo(
    () =>
      (bootstrap.activities || []).filter((a: any) => a.contactId === contact.id),
    [bootstrap.activities, contact]
  );

  const colleagues = useMemo(
    () => (bootstrap.customerRelatedPersons || []).filter((p: any) => p.contactId === contact.id),
    [bootstrap.customerRelatedPersons, contact.id]
  );

  const addresses = useMemo(
    () => (bootstrap.customerAddresses || []).filter((a: any) => a.contactId === contact.id),
    [bootstrap.customerAddresses, contact.id]
  );

  const factories = useMemo(
    () => (bootstrap.factories || []).filter((f: any) => f.contactId === contact.id),
    [bootstrap.factories, contact.id]
  );

  const notes = useMemo(
    () =>
      (bootstrap.dossierNotes || []).filter(
        (n) => n.entityType === 'contact' && n.entityId === contact.id
      ),
    [bootstrap.dossierNotes, contact.id]
  );

  const attachments = useMemo(
    () =>
      (bootstrap.attachments || []).filter(
        (a) => a.entityType === 'contact' && a.entityId === contact.id
      ),
    [bootstrap.attachments, contact.id]
  );

  const events = useMemo(
    () =>
      bootstrap.customerEvents.filter(
        (ev) =>
          ev.contactId === contact.id
      ),
    [bootstrap.customerEvents, contact]
  );

  const payments = useMemo(
    () => (bootstrap.payments || []).filter((p: any) => p.contactId === contact.id),
    [bootstrap.payments, contact.id]
  );

  // This dossier receives a scoped CRM snapshot and one page of source documents.
  // Never sum the page with CRM invoices or infer missing currencies.
  const healthSummary = useMemo(() => ({
    tone: 'neutral' as 'neutral' | 'warning' | 'healthy',
    headline: 'سوابق فروش قابل مشاهده',
    detail: `${toPersianDigits(orders.length)} سفارش CRM · ${toPersianDigits(proformas.length)} پیش‌فاکتور CRM · ${toPersianDigits(invoices.length)} فاکتور داخلی`,
  }), [orders.length, proformas.length, invoices.length]);

  const activePriceList = bootstrap.priceLists.find((p) => p.id === contact.priceListId);

  // Unified Timeline Feed
  const unifiedFeed = useMemo<UnifiedFeedItem[]>(() => {
    const out: UnifiedFeedItem[] = [];

    for (const act of activities) {
      out.push({
        id: `act-${act.id}`,
        category: 'activity',
        title: `${act.isDone ? 'انجام شد: ' : 'برنامه‌ریزی‌شده: '}${act.title}`,
        details: act.description || act.outcome,
        actor: act.owner || 'کارشناس فروش',
        timestamp: `${act.date || ''} ${act.time || ''}`.trim() || 'ثبت‌شده',
        sortKey: act.createdAt || act.rawDate || '2000-01-01',
        isDone: act.isDone,
      });
    }

    for (const n of notes) {
      out.push({
        id: `note-${n.id}`,
        category: 'note',
        title: n.isPinned ? 'یادداشت پین‌شده' : 'یادداشت پرونده',
        details: n.content,
        actor: n.authorName,
        timestamp: new Date(n.createdAt).toLocaleString('fa-IR'),
        sortKey: n.createdAt,
        isPinned: n.isPinned,
        noteRecord: n,
      });
    }

    for (const att of attachments) {
      out.push({
        id: `att-${att.id}`,
        category: 'attachment',
        title: `فایل پیوست: ${att.fileName}`,
        details: `${formatFileSizeFa(att.sizeBytes)}${att.note ? ` · ${att.note}` : ''}`,
        actor: att.uploadedByName,
        timestamp: new Date(att.createdAt).toLocaleString('fa-IR'),
        sortKey: att.createdAt,
        attachmentRecord: att,
      });
    }

    for (const pf of proformas) {
      out.push({
        id: `pf-${pf.id}`,
        category: 'document',
        title: `پیش‌فاکتور #${toPersianDigits(pf.proformaSerial)} — ${formatCurrency(pf.payableAmount, pf.currency)}`,
        details: pf.notes || `وضعیت: ${pf.status}`,
        actor: pf.assignedExpert || 'فروش',
        timestamp: pf.issueDateJalali || pf.createdAt,
        sortKey: pf.createdAt,
        onOpenTarget: () => onOpenDossier('proforma', pf.id),
        actionLabel: 'باز کردن پیش‌فاکتور',
      });
    }

    for (const ord of orders) {
      out.push({
        id: `ord-${ord.id}`,
        category: 'document',
        title: `سفارش ${ord.orderNumber} — ${formatCurrency(ord.payableAmount, ord.currency)}`,
        details: `مالی: ${ord.financialStatus} · ارسال: ${ord.shippingStatus}`,
        actor: ord.assignedExpert || 'فروش',
        timestamp: new Date(ord.createdAt).toLocaleDateString('fa-IR'),
        sortKey: ord.createdAt,
        onOpenTarget: () => onOpenDossier('order', ord.id),
        actionLabel: 'باز کردن سفارش',
      });
    }

    for (const invoice of invoices) {
      const linkedOrder = orders.find((order: any) => order.finalInvoiceId === invoice.id || (invoice.externalOrderId && order.externalOrderId === invoice.externalOrderId) || (invoice.proformaId && order.proformaId === invoice.proformaId));
      out.push({
        id: `invoice-${invoice.id}`, category: 'document',
        title: `فاکتور نهایی ${invoice.invoiceSerial ? `#${toPersianDigits(invoice.invoiceSerial)}` : invoice.id} — ${formatCurrency(invoice.payableAmount, invoice.currency)}`,
        details: `وضعیت پرداخت: ${invoice.paidAmount >= invoice.payableAmount ? 'تسویه‌شده' : 'تسویه‌نشده'} · پرداخت ثبت‌شده: ${formatCurrency(invoice.paidAmount, invoice.currency)} · انتشار: ${invoice.publishedToSiteStatus || 'نامشخص'}`,
        actor: invoice.assignedExpert || 'مالی', timestamp: invoice.issueDateJalali || invoice.createdAt || 'ثبت‌شده',
        sortKey: invoice.createdAt || '2000-01-01',
        onOpenTarget: linkedOrder ? () => onOpenDossier('order', linkedOrder.id) : undefined,
        actionLabel: linkedOrder ? 'باز کردن سفارش مرتبط' : undefined,
      });
    }

    for (const pay of payments) {
      out.push({
        id: `pay-${pay.id}`,
        category: 'finance',
        title: `ثبت پرداخت ${formatCurrency(pay.amount, pay.currency)} (${pay.method})`,
        details: `وضعیت تایید مالی: ${pay.verificationStatus === 'approved' ? 'تاییدشده' : pay.verificationStatus === 'rejected' ? 'ردشده' : 'در انتظار تایید'}`,
        actor: pay.recordedBy || 'مالی',
        timestamp: new Date(pay.createdAt).toLocaleString('fa-IR'),
        sortKey: pay.createdAt,
      });
    }

    for (const ev of events) {
      const cat: UnifiedFeedItem['category'] =
        ev.eventType === 'forza_event' || ev.sourceSystem === 'sanatpish' || ev.sourceSystem === 'webhook'
          ? 'site'
          : ev.eventType === 'payment' || ev.eventType === 'invoice'
          ? 'finance'
          : ev.eventType === 'proforma' || ev.eventType === 'order'
          ? 'document'
          : 'activity';
      out.push({
        id: `ev-${ev.id}`,
        category: cat,
        title: ev.title,
        details: ev.details,
        actor: ev.actor,
        timestamp: ev.timestamp,
        sortKey: ev.occurredAt || '2000-01-01',
      });
    }

    const orderIds = new Set(orders.map((order: any) => order.id));
    for (const shipment of (bootstrap.shipments || []).filter((row: any) => orderIds.has(row.orderId))) {
      const order = orders.find((row: any) => row.id === shipment.orderId);
      out.push({
        id: `shipment-${shipment.id}`, category: 'document',
        title: `مرسوله ${shipment.trackingCode || shipment.parcelNumber || shipment.code || shipment.id}`,
        details: `سفارش ${order?.orderNumber || shipment.orderId} · وضعیت: ${shipment.status || 'ثبت‌نشده'}${shipment.carrierName ? ` · ${shipment.carrierName}` : ''}${shipment.delayReason ? ` · علت تأخیر: ${shipment.delayReason}` : ''}`,
        actor: shipment.carrierName || 'ارسال', timestamp: shipment.updatedAt || shipment.createdAt || 'ثبت‌شده',
        sortKey: shipment.updatedAt || shipment.createdAt || '2000-01-01',
        onOpenTarget: order ? () => onOpenDossier('order', order.id) : undefined,
        actionLabel: order ? 'باز کردن سفارش مرتبط' : undefined,
      });
    }

    for (const returned of (bootstrap.returns || []).filter((row: any) => row.contactId === contact.id)) {
      const returnCurrency = resolveReturnCurrency(returned, bootstrap.orders || [], bootstrap.proformas || [], bootstrap.finalInvoices || []);
      out.push({
        id: `return-${returned.id}`, category: 'finance',
        title: `مرجوعی / درخواست بازگشت ${returned.code || ''}`.trim(),
        details: `وضعیت: ${returned.status} · نتیجه: ${returned.resolution}${returned.refundAmount ? ` · مبلغ بازپرداخت ثبت‌شده: ${returnCurrency ? formatCurrency(returned.refundAmount, returnCurrency) : `${formatPersianNumber(returned.refundAmount)} · واحد پول نامشخص`}` : ''}`,
        actor: returned.decidedBy || returned.createdBy || 'پشتیبانی',
        timestamp: returned.updatedAt || returned.createdAt || 'ثبت‌شده',
        sortKey: returned.updatedAt || returned.createdAt || '2000-01-01',
      });
    }

    return out;
  }, [activities, notes, attachments, proformas, orders, invoices, payments, events, bootstrap.shipments, bootstrap.returns, bootstrap.orders, bootstrap.proformas, bootstrap.finalInvoices, contact.id, onOpenDossier]);

  // Handlers
  const handleToggleStar = async () => {
    try {
      await crmApi.updateContact(contact.id, { isStarred: !contact.isStarred });
      await onRefresh();
    } catch {
      onShowToast('خطا در تغییر وضعیت نشان‌دار', 'error');
    }
  };

  const handleSaveDescription = async () => {
    try {
      await crmApi.updateContact(contact.id, { description: descDraft.trim() });
      setEditingDescription(false);
      await onRefresh();
      onShowToast('توضیحات پرونده ذخیره شد.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ذخیره توضیحات', 'error');
    }
  };

  const handleSaveRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRecurring(true);
    try {
      await crmApi.updateRecurringFollowup(contact.id, {
        enabled: recEnabled,
        intervalDays: recDays,
        note: recNote,
        createScheduledActivity: true,
      });
      setShowRecurringEditor(false);
      await onRefresh();
      onShowToast(
        recEnabled
          ? `پیگیری دوره‌ای هر ${toPersianDigits(recDays)} روز فعال و زمان‌بندی شد.`
          : 'پیگیری دوره‌ای غیرفعال شد.'
      );
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ذخیره پیگیری دوره‌ای', 'error');
    } finally {
      setSavingRecurring(false);
    }
  };

  const handleOneClickReorder = async (reprice = true) => {
    setReordering(true);
    try {
      const res = await crmApi.reorderToProforma({
        sourceType: 'contact_last',
        sourceId: contact.id,
        repriceWithCurrentList: reprice,
      });
      await onRefresh();
      onShowToast(`پیش‌فاکتور جدید #${toPersianDigits(res.data.proformaSerial)} از آخرین خرید ساخته شد.`);
      onOpenDossier('proforma', res.data.id);
    } catch (err: any) {
      onShowToast(err?.message || 'امکان تکرار خرید وجود ندارد.', 'error');
    } finally {
      setReordering(false);
    }
  };

  const handleAddColleague = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!colName.trim()) return;
    try {
      await crmApi.addCustomerRelatedPerson(contact.id, {
        name: colName.trim(),
        role: colRole.trim() || 'همکار / رابط خرید',
        mobile: colMobile.trim() || undefined,
      });
      setColName('');
      setColRole('');
      setColMobile('');
      setShowAddColleague(false);
      await onRefresh();
      onShowToast('همکار مرتبط به پرونده اضافه شد.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ثبت همکار', 'error');
    }
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addrText.trim()) return;
    try {
      await crmApi.addCustomerAddress(contact.id, {
        label: addrLabel.trim() || 'آدرس',
        city: addrCity.trim(),
        fullAddress: addrText.trim(),
      });
      setAddrText('');
      setShowAddAddress(false);
      await onRefresh();
      onShowToast('آدرس جدید ثبت شد.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ثبت آدرس', 'error');
    }
  };

  const handleSaveProfileOrPricing = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEdit(true);
    try {
      if (editModalMode === 'profile') {
        await crmApi.updateContact(contact.id, profileDraft);
        onShowToast('مشخصات هویتی مشتری ذخیره شد.');
      } else if (editModalMode === 'pricing') {
        await crmApi.updateContact(contact.id, {
          priceListId: priceListIdDraft,
          paymentProfile: paymentDraft,
        });
        onShowToast('گرید قیمت و شرایط اعتباری مشتری بروزرسانی شد.');
      }
      setEditModalMode(null);
      await onRefresh();
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ذخیره تغییرات', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleProvisionPortal = async () => {
    setSavingEdit(true);
    try {
      await crmApi.provisionCustomerPortal(contact.id, 'activate', portalUsername.trim() || contact.mobile);
      await onRefresh();
      onShowToast('پنل کاربری مشتری در sanatpish.com آماده شد.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در فعال‌سازی پنل سایت', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const openEditOverlay = (mode: 'profile' | 'pricing' | 'portal') => {
    setProfileDraft({
      name: contact.name || '',
      companyName: contact.companyName || '',
      mobile: contact.mobile || '',
      phone: contact.phone || '',
      email: contact.email || '',
      customerCode: contact.customerCode || '',
      accountingCode: contact.accountingCode || '',
      nationalOrEconomicId: contact.nationalOrEconomicId || '',
      city: contact.city || '',
      address: contact.address || '',
      fieldOfActivity: contact.fieldOfActivity || '',
    });
    setPriceListIdDraft(contact.priceListId || bootstrap.priceLists[0]?.id);
    setPaymentDraft({ ...DEFAULT_PAYMENT, ...(contact.paymentProfile || {}) });
    setPortalUsername(contact.portalAccount?.username || contact.mobile || '');
    setEditModalMode(mode);
  };

  const creditLimit = contact.paymentProfile?.creditLimit || 0;
  const creditUsed = contact.paymentProfile?.creditUsed || 0;
  const creditPercent = creditLimit > 0 ? Math.min(100, Math.round((creditUsed / creditLimit) * 100)) : 0;

  return (
    <div className="flex-1 flex flex-col bg-[#F6F6F7] min-h-0 overflow-hidden" dir="rtl">
      {/* Top Breadcrumb & Primary Actions Bar */}
      <DossierTopBar
        sectionLabel="اشخاص و شرکت‌ها"
        title={contact.name}
        subtitle={[
          contact.companyName,
          contact.customerCode ? `کد ${contact.customerCode}` : null,
          `گرید ${contact.gradeCode || activePriceList?.code || 'E'}`,
          contact.city,
        ]
          .filter(Boolean)
          .join(' · ')}
        isPinned={isPinned}
        onTogglePin={onTogglePin}
        onBack={onBack}
        actions={
          <>
            {(orders.length > 0 || proformas.length > 0) && (
              <button
                type="button"
                onClick={() => void handleOneClickReorder(true)}
                disabled={reordering}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-crm-g200 bg-white text-crm-g700 hover:border-[#E56B1E] hover:text-[#E56B1E] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                title="کپی اقلام آخرین سفارش یا پیش‌فاکتور مشتری با لیست قیمت فعلی"
              >
                {reordering ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Repeat className="w-3.5 h-3.5" />}
                <span>تکرار آخرین خرید</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenQuickSale}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#E56B1E] hover:bg-[#B4501A] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>فروش سریع / پیش‌فاکتور</span>
            </button>
          </>
        }
      />

      {/* Customer workspace: one task-oriented section at a time. */}
      <nav aria-label="بخش‌های پرونده مشتری" className="shrink-0 bg-white border-b border-crm-g200 px-3 py-2 md:px-6">
        <div className="max-w-[1440px] mx-auto grid grid-cols-3 sm:grid-cols-4 lg:flex lg:flex-wrap gap-1">
          {CUSTOMER_WORKSPACES.map(({id, label, icon: Icon}) => (
            <button type="button" key={id} aria-current={activeWorkspace === id ? 'page' : undefined}
              onClick={() => setActiveWorkspace(id)}
              className={`min-h-11 flex flex-col lg:flex-row items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs lg:text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#E56B1E] ${activeWorkspace === id ? 'bg-crm-brand-soft text-[#A74813] font-bold' : 'text-crm-g600 hover:bg-crm-g50'}`}>
              <Icon className="w-4 h-4 shrink-0" />
              <span className="text-center leading-snug">{label}</span>
            </button>
          ))}
        </div>
      </nav>
      <div className="flex-1 min-h-0 overflow-y-auto p-3 md:p-5" ref={workspaceScrollRef}>
        <div className="max-w-[1440px] mx-auto space-y-4">
          <section hidden={activeWorkspace !== 'overview'}>
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] items-start">
              <div className="bg-white border border-crm-g200 rounded-xl p-4 md:p-5 space-y-4">
                <div>
                  <h2 className="font-bold text-base text-crm-g800">میز کار مشتری</h2>
                  <p className="text-xs text-crm-g500 mt-1">کار بعدی را انتخاب کنید.</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    {id:'followup' as const, label:'پیگیری مشتری', detail:toPersianDigits(activities.filter(a=>!a.isDone).length)+' فعالیت باز قابل مشاهده', icon:Clock},
                    {id:'sales' as const, label:'بررسی فروش و سفارش‌ها', detail:toPersianDigits(orders.length)+' سفارش و '+toPersianDigits(proformas.length)+' پیش‌فاکتور CRM قابل مشاهده', icon:Package},
                    {id:'documents' as const, label:'مشاهده اسناد فروش', detail:sourceDocsStatus === 'ok' ? toPersianDigits(sourceDocsTotal)+' سند سپیدیار' : 'بررسی وضعیت دریافت اسناد', icon:FileText},
                    {id:'finance' as const, label:'بررسی مالی و اعتبار', detail:'شرایط پرداخت و سوابق مالی', icon:CreditCard},
                    {id:'files' as const, label:'پیوست‌ها و رسیدها', detail:toPersianDigits(attachments.length)+' فایل قابل مشاهده', icon:Copy},
                    {id:'profile' as const, label:'مشخصات و ارتباط با مشتری', detail:'اطلاعات هویتی و راه‌های ارتباط', icon:User},
                  ].map(({id,label,detail,icon:Icon})=>(
                    <button type="button" key={id} onClick={()=>setActiveWorkspace(id)} className="min-w-0 text-right flex items-start gap-3 rounded-xl border border-crm-g200 p-3 hover:border-[#E56B1E] hover:bg-crm-g50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#E56B1E]">
                      <span className="rounded-lg bg-crm-brand-soft text-[#A74813] p-2 shrink-0"><Icon className="w-5 h-5" /></span>
                      <span className="min-w-0"><span className="block text-sm font-bold text-crm-g800">{label}</span><span className="block text-xs text-crm-g500 leading-relaxed mt-1">{detail}</span></span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="bg-white border border-crm-g200 rounded-xl p-4 md:p-5 space-y-3">
                <h2 className="font-bold text-sm text-crm-g800">پیگیری‌های باز</h2>
                {activities.some(a=>!a.isDone) ? <ul className="divide-y divide-crm-g100">
                  {activities.filter(a=>!a.isDone).slice(0,4).map(a=><li key={a.id} className="py-2"><button type="button" onClick={()=>setActiveWorkspace('followup')} className="w-full text-right hover:text-[#A74813]"><span className="block text-sm font-medium">{a.title}</span><span className="block text-xs text-crm-g500 mt-1">{[a.date,a.time,a.owner].filter(Boolean).join(' · ') || 'زمان یا مسئول ثبت نشده'}</span></button></li>)}
                </ul> : <p className="text-xs text-crm-g500">فعالیت باز قابل مشاهده‌ای وجود ندارد.</p>}
                <button type="button" onClick={()=>{setActiveWorkspace('followup');setComposerDefaultTab('activity');setComposerKey(k=>k+1);}} className="w-full min-h-11 rounded-lg bg-[#E56B1E] text-white text-sm font-semibold">ثبت پیگیری جدید</button>
              </div>
            </div>
          </section>
          <section hidden={activeWorkspace !== 'profile'}>
            <div className="grid gap-4 xl:grid-cols-2 items-start">
              <div className="min-w-0 space-y-4">{/* 1. Identity + Recurring Follow-up + Health Status Card */}
            <div className="bg-white border border-crm-g200 rounded-lg p-4 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-14 h-14 rounded-full bg-[#2E2F33] text-white flex items-center justify-center text-lg font-bold shrink-0">
                    {contact.type === 'company' ? (
                      <Building2 className="w-6 h-6 text-crm-brand-line" />
                    ) : (
                      <span>{contact.name.slice(0, 1)}</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <h1 className="text-base font-bold text-crm-g900 truncate">{contact.name}</h1>
                    {contact.companyName && (
                      <div className="text-xs text-crm-g600 truncate mt-0.5">{contact.companyName}</div>
                    )}
                    <div className="text-[11px] text-crm-g500 mt-1 flex items-center gap-1.5 flex-wrap tabular-nums">
                      <span>گرید {contact.gradeCode || activePriceList?.code || 'E'}</span>
                      <span aria-hidden="true">·</span>
                      <span>مسئول: {contact.owner || 'تعیین‌نشده'}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleStar}
                    className={`p-1.5 rounded-md border border-crm-g200 hover:bg-crm-g50 cursor-pointer ${
                      contact.isStarred ? 'text-crm-warning' : 'text-crm-g400'
                    }`}
                    title="نشان‌دار کردن مشتری"
                  >
                    <Star className={`w-4 h-4 ${contact.isStarred ? 'fill-crm-warning' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditOverlay('profile')}
                    className="p-1.5 rounded-md border border-crm-g200 text-crm-g500 hover:text-crm-g900 hover:bg-crm-g50 cursor-pointer"
                    title="ویرایش مشخصات هویتی"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {sourceProfile&&['ok','missing_in_source','pending'].includes(sourceProfile.status)&&<details className="border border-crm-g200 rounded-md p-3 text-xs">
                <summary className="cursor-pointer font-bold text-crm-g800">اطلاعات ثبت‌شده در سپیدیار</summary>
                <div className="mt-3 space-y-3">
                  {sourceProfile.status==='missing_in_source'?<p className="text-crm-warning">مشتری در آخرین دریافت سپیدیار یافت نشد؛ پرونده CRM برای حفظ سوابق باقی مانده است.</p>:
                    sourceProfile.status==='pending'?<p className="text-crm-g500">منتظر اولین دریافت معتبر از سپیدیار</p>:null}
                  {sourceProfile.customer&&<SourceProfileFields record={sourceProfile.customer}/>}
                  <div className="font-semibold text-crm-g700">شماره‌های تماس ({toPersianDigits(sourceProfile.phones.length)})</div>
                  {sourceProfile.phones.map((phone,index)=><div key={String(phone.partyPhoneId??index)} className="rounded border border-crm-g100 p-2"><SourceProfileFields record={phone}/></div>)}
                  <div className="font-semibold text-crm-g700">آدرس‌ها ({toPersianDigits(sourceProfile.addresses.length)})</div>
                  {sourceProfile.addresses.map((address,index)=><div key={String(address.partyAddressId??index)} className="rounded border border-crm-g100 p-2"><SourceProfileFields record={address}/></div>)}
                  {sourceProfile.readAt&&<p className="text-[10px] text-crm-g500">آخرین دریافت: {new Date(sourceProfile.readAt).toLocaleString('fa-IR')}</p>}
                </div>
              </details>}

              {/* Recurring Follow-Up Trigger & Status */}
              <div className="pt-2 border-t border-crm-g100">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs text-crm-g600 flex items-center gap-1.5">
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        contact.recurringFollowup?.enabled ? 'text-[#E56B1E]' : 'text-crm-g400'
                      }`}
                    />
                    {contact.recurringFollowup?.enabled ? (
                      <span className="font-semibold text-crm-g800">
                        پیگیری دوره‌ای هر {toPersianDigits(contact.recurringFollowup.intervalDays)} روز
                        {contact.recurringFollowup.nextDueDate
                          ? ` · بعدی: ${toPersianDigits(contact.recurringFollowup.nextDueDate)}`
                          : ''}
                      </span>
                    ) : (
                      <span>پیگیری دوره‌ای فعال نیست</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowRecurringEditor((v) => !v)}
                    className="text-[11px] font-semibold text-[#E56B1E] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    {contact.recurringFollowup?.enabled ? 'تنظیمات' : 'فعال‌سازی'}
                  </button>
                </div>

                {showRecurringEditor && (
                  <form
                    onSubmit={handleSaveRecurring}
                    className="mt-3 p-3 rounded-md bg-crm-g50 border border-crm-g200 space-y-2.5"
                  >
                    <label className="flex items-center gap-2 text-xs font-semibold text-crm-g700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={recEnabled}
                        onChange={(e) => setRecEnabled(e.target.checked)}
                      />
                      <span>فعال‌سازی پیگیری دوره‌ای خودکار برای این مشتری</span>
                    </label>
                    {recEnabled && (
                      <>
                        <div className="grid grid-cols-4 gap-1.5">
                          {[15, 30, 60, 90].map((d) => (
                            <button
                              key={d}
                              type="button"
                              onClick={() => setRecDays(d)}
                              className={`py-1 rounded text-xs font-medium border cursor-pointer ${
                                recDays === d
                                  ? 'bg-[#E56B1E] text-white border-[#E56B1E]'
                                  : 'bg-white text-crm-g600 border-crm-g200'
                              }`}
                            >
                              هر {toPersianDigits(d)} روز
                            </button>
                          ))}
                        </div>
                        <input
                          type="text"
                          value={recNote}
                          onChange={(e) => setRecNote(e.target.value)}
                          placeholder="یادداشت پیگیری دوره‌ای (مثلاً بررسی موجودی تسمه مصرفی)..."
                          className="w-full text-xs bg-white border border-crm-g200 rounded px-2.5 py-1.5"
                        />
                      </>
                    )}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowRecurringEditor(false)}
                        className="text-xs text-crm-g500 px-2 py-1 cursor-pointer"
                      >
                        انصراف
                      </button>
                      <button
                        type="submit"
                        disabled={savingRecurring}
                        className="px-3 py-1 rounded bg-[#2E2F33] text-white text-xs font-semibold cursor-pointer"
                      >
                        {savingRecurring ? 'در حال ذخیره...' : 'ثبت برنامه'}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Honest Data-Driven Purchase & Health Banner */}
              <div
                className={`rounded-md p-3 border text-xs ${
                  healthSummary.tone === 'healthy'
                    ? 'bg-crm-success-soft/70 border-crm-success-soft text-crm-success'
                    : healthSummary.tone === 'warning'
                    ? 'bg-crm-warning-soft/80 border-crm-warning-soft text-crm-warning'
                    : 'bg-crm-g50 border-crm-g200 text-crm-g700'
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  {healthSummary.tone === 'healthy' ? (
                    <CheckCircle2 className="w-4 h-4 text-crm-success shrink-0" />
                  ) : healthSummary.tone === 'warning' ? (
                    <AlertTriangle className="w-4 h-4 text-crm-warning shrink-0" />
                  ) : (
                    <Clock className="w-4 h-4 text-crm-g400 shrink-0" />
                  )}
                  <span>{healthSummary.headline}</span>
                </div>
                <p className="text-[11px] opacity-85 mt-1 tabular-nums">{healthSummary.detail}</p>
              </div>

              {/* Inline Editable Description */}
              <div className="pt-2 border-t border-crm-g100">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-bold text-crm-g700">توضیحات پرونده</span>
                  {!editingDescription && (
                    <button
                      type="button"
                      onClick={() => {
                        setDescDraft(contact.description || '');
                        setEditingDescription(true);
                      }}
                      className="p-1 text-crm-g400 hover:text-crm-g800 cursor-pointer"
                      title="ویرایش توضیحات"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {editingDescription ? (
                  <div className="space-y-2">
                    <textarea
                      value={descDraft}
                      onChange={(e) => setDescDraft(e.target.value)}
                      rows={3}
                      className="w-full text-xs border border-crm-g200 rounded p-2 focus:outline-none focus:border-[#E56B1E]"
                      placeholder="خلاصه وضعیت همکاری، حساسیت‌ها یا نکات کلیدی مشتری..."
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingDescription(false)}
                        className="text-xs text-crm-g500 px-2 py-1 cursor-pointer"
                      >
                        انصراف
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveDescription}
                        className="px-3 py-1 rounded bg-[#E56B1E] text-white text-xs font-semibold cursor-pointer"
                      >
                        ذخیره
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-crm-g600 leading-relaxed whitespace-pre-wrap">
                    {contact.description || '— توضیحات تکمیلی ثبت نشده است.'}
                  </p>
                )}
              </div>
            </div>
{/* 2. Contact Info & Quick Communication Card */}
            <div className="bg-white border border-crm-g200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <User className="w-4 h-4 text-crm-g400" />
                  <h3 className="text-xs font-bold text-crm-g800">اطلاعات تماس و ارتباط سریع</h3>
                </div>
                <button
                  type="button"
                  onClick={() => openEditOverlay('profile')}
                  className="text-[11px] font-medium text-[#E56B1E] hover:underline cursor-pointer"
                >
                  ویرایش
                </button>
              </div>

              <QuickCommRow
                mobile={contact.mobile}
                recipientName={contact.name}
                contactId={contact.id}
                onQuickSmsSent={onRefresh}
                onShowToast={onShowToast}
              />

              <div className="divide-y divide-crm-g100 text-xs pt-1">
                {contact.phone && (
                  <div className="py-1.5 flex justify-between gap-2">
                    <span className="text-crm-g500">تلفن ثابت</span>
                    <span className="font-medium text-crm-g800 tabular-nums" dir="ltr">
                      {toPersianDigits(contact.phone)}
                    </span>
                  </div>
                )}
                {contact.email && (
                  <div className="py-1.5 flex justify-between gap-2">
                    <span className="text-crm-g500">ایمیل</span>
                    <span className="font-medium text-crm-g800 truncate" dir="ltr">
                      {contact.email}
                    </span>
                  </div>
                )}
                {contact.accountingCode && (
                  <div className="py-1.5 flex justify-between gap-2">
                    <span className="text-crm-g500">کد تفصیلی حسابداری</span>
                    <span className="font-mono font-semibold text-crm-g800">{contact.accountingCode}</span>
                  </div>
                )}
                {contact.nationalOrEconomicId && (
                  <div className="py-1.5 flex justify-between gap-2">
                    <span className="text-crm-g500">شناسه ملی / اقتصادی</span>
                    <span className="font-medium text-crm-g800 tabular-nums">
                      {toPersianDigits(contact.nationalOrEconomicId)}
                    </span>
                  </div>
                )}
                {(contact.city || contact.address) && (
                  <div className="py-1.5 space-y-0.5">
                    <span className="text-crm-g500 block">آدرس اصلی</span>
                    <span className="text-crm-g800 leading-relaxed block">
                      {[contact.city, contact.address].filter(Boolean).join(' — ')}
                    </span>
                  </div>
                )}
              </div>

              {/* Additional Addresses */}
              <div className="pt-2 border-t border-crm-g100 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-crm-g500 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    آدرس‌های ارسال ({toPersianDigits(addresses.length)})
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAddAddress((v) => !v)}
                    className="text-[11px] font-medium text-[#E56B1E] hover:underline cursor-pointer"
                  >
                    + آدرس جدید
                  </button>
                </div>
                {showAddAddress && (
                  <form onSubmit={handleAddAddress} className="bg-crm-g50 border border-crm-g200 rounded p-2.5 space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={addrLabel}
                        onChange={(e) => setAddrLabel(e.target.value)}
                        placeholder="عنوان (کارخانه/انبار)"
                        className="text-xs bg-white border border-crm-g200 rounded px-2 py-1"
                      />
                      <input
                        type="text"
                        value={addrCity}
                        onChange={(e) => setAddrCity(e.target.value)}
                        placeholder="شهر"
                        className="text-xs bg-white border border-crm-g200 rounded px-2 py-1"
                      />
                    </div>
                    <input
                      type="text"
                      value={addrText}
                      onChange={(e) => setAddrText(e.target.value)}
                      placeholder="نشانی کامل پستی یا باربری..."
                      className="w-full text-xs bg-white border border-crm-g200 rounded px-2 py-1.5"
                      required
                    />
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setShowAddAddress(false)} className="text-xs text-crm-g500 cursor-pointer">
                        انصراف
                      </button>
                      <button type="submit" className="px-2.5 py-1 rounded bg-[#E56B1E] text-white text-xs font-semibold cursor-pointer">
                        ثبت
                      </button>
                    </div>
                  </form>
                )}
                {addresses.map((a: any) => (
                  <div key={a.id} className="text-[11px] text-crm-g600 bg-crm-g50 rounded px-2.5 py-1.5">
                    <span className="font-bold text-crm-g800">{a.label}:</span>{' '}
                    {[a.city, a.fullAddress].filter(Boolean).join('، ')}
                  </div>
                ))}
              </div>
            </div></div>
              <div className="min-w-0 space-y-4">{/* 4. Dynamic Custom Fields Card */}
            <CustomFieldsCard
              entityType="contact"
              entityId={contact.id}
              definitions={bootstrap.customFieldDefinitions || []}
              values={contact.customFields || {}}
              onChanged={onRefresh}
              onShowToast={onShowToast}
            />
{/* 6. Colleagues / Related Persons Card */}
            <div className="bg-white border border-crm-g200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-crm-g400" />
                  <h3 className="text-xs font-bold text-crm-g800">
                    همکاران و افراد مرتبط ({toPersianDigits(colleagues.length)})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddColleague((v) => !v)}
                  className="p-1 rounded border border-crm-g200 text-crm-g600 hover:bg-crm-g50 cursor-pointer"
                  title="افزودن همکار جدید"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              {showAddColleague && (
                <form onSubmit={handleAddColleague} className="bg-crm-g50 border border-crm-g200 rounded p-2.5 space-y-2">
                  <input
                    type="text"
                    value={colName}
                    onChange={(e) => setColName(e.target.value)}
                    placeholder="نام و نام خانوادگی همکار..."
                    className="w-full text-xs bg-white border border-crm-g200 rounded px-2.5 py-1.5"
                    required
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={colRole}
                      onChange={(e) => setColRole(e.target.value)}
                      placeholder="سمت (مثلاً مسئول خرید)"
                      className="text-xs bg-white border border-crm-g200 rounded px-2.5 py-1.5"
                    />
                    <input
                      type="text"
                      value={colMobile}
                      onChange={(e) => setColMobile(e.target.value)}
                      placeholder="موبایل"
                      className="text-xs bg-white border border-crm-g200 rounded px-2.5 py-1.5 tabular-nums"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setShowAddColleague(false)} className="text-xs text-crm-g500 cursor-pointer">
                      انصراف
                    </button>
                    <button type="submit" className="px-2.5 py-1 rounded bg-[#E56B1E] text-white text-xs font-semibold cursor-pointer">
                      ثبت همکار
                    </button>
                  </div>
                </form>
              )}

              {colleagues.length === 0 ? (
                <p className="text-xs text-crm-g400">
                  همکاری برای این پرونده ثبت نشده است؛ با + افراد کلیدی شرکت را اضافه کنید.
                </p>
              ) : (
                <div className="divide-y divide-crm-g100">
                  {colleagues.map((p: any) => (
                    <div key={p.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-bold text-crm-g800 truncate">{p.name}</div>
                        <div className="text-[11px] text-crm-g500">{p.role || 'رابط سازمان'}</div>
                      </div>
                      {p.mobile && (
                        <span className="text-[11px] text-crm-g600 tabular-nums shrink-0" dir="ltr">
                          {toPersianDigits(p.mobile)}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
<DossierForzaSummary key={'forza-'+contact.id} contactId={contact.id} />
            <SepidarCustomerPanel key={contact.id} contactId={contact.id} /></div>
            </div>
          </section>
          <section hidden={activeWorkspace !== 'sales'}>
            <div className="grid gap-4 xl:grid-cols-2 items-start">{/* 5. Active Deals Card */}
            <div className="bg-white border border-crm-g200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Briefcase className="w-4 h-4 text-crm-g400" />
                  <h3 className="text-xs font-bold text-crm-g800">
                    معاملات قابل مشاهده ({toPersianDigits(deals.length)})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={onOpenAddDeal}
                  className="p-1 rounded border border-crm-g200 text-crm-g600 hover:bg-crm-g50 cursor-pointer"
                  title="افزودن معامله جدید"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              {deals.length === 0 ? (
                <p className="text-xs text-crm-g400">معامله‌ای برای این مشتری ثبت نشده است.</p>
              ) : (
                <div className="divide-y divide-crm-g100">
                  {deals.map((dl) => (
                    <button
                      key={dl.id}
                      type="button"
                      onClick={() => onOpenDossier('deal', dl.id)}
                      className="w-full py-2 text-right hover:bg-crm-g50 rounded px-1.5 -mx-1.5 transition-colors cursor-pointer block"
                    >
                      <div className="text-xs font-bold text-crm-g800 truncate">{dl.title}</div>
                      <div className="text-[11px] text-crm-g500 mt-0.5 tabular-nums flex items-center gap-1.5">
                        <span>{formatPersianNumber(dl.amount)} · واحد معامله مشخص نشده</span>
                        <span>·</span>
                        <span>{dl.stageName || 'در جریان'}</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
{/* 7. Recent Proformas, Orders & Industrial Factories */}
            <div className="bg-white border border-crm-g200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Package className="w-4 h-4 text-crm-g400" />
                  <h3 className="text-xs font-bold text-crm-g800">
                    سفارش‌ها، پیش‌فاکتورهای CRM و کارخانه‌ها
                  </h3>
                </div>
                <span className="text-[11px] text-crm-g400 tabular-nums">
                  {toPersianDigits(orders.length + proformas.length)} سند
                </span>
              </div>

              {orders.length === 0 && proformas.length === 0 && factories.length === 0 ? (
                <p className="text-xs text-crm-g400">سفارش، پیش‌فاکتور یا کارخانه‌ای متصل نشده است.</p>
              ) : (
                <div className="space-y-2">
                  {orders.map((ord: any) => (
                    <button
                      key={ord.id}
                      type="button"
                      onClick={() => onOpenDossier('order', ord.id)}
                      className="w-full text-right p-2 rounded border border-crm-g100 hover:border-[#E56B1E] hover:bg-crm-brand-soft/30 transition-colors cursor-pointer flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-crm-g800">سفارش {ord.orderNumber}</div>
                        <div className="text-[11px] text-crm-g500 tabular-nums">
                          {formatCurrency(ord.payableAmount, ord.currency)}
                        </div>
                      </div>
                      <span className="text-[11px] font-semibold text-[#E56B1E] shrink-0">مشاهده</span>
                    </button>
                  ))}

                  {proformas.map((pf) => (
                    <button
                      key={pf.id}
                      type="button"
                      onClick={() => onOpenDossier('proforma', pf.id)}
                      className="w-full text-right p-2 rounded border border-crm-g100 hover:border-[#E56B1E] hover:bg-crm-brand-soft/30 transition-colors cursor-pointer flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-crm-g800 flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 text-crm-warning" />
                          <span>پیش‌فاکتور #{toPersianDigits(pf.proformaSerial)}</span>
                        </div>
                        <div className="text-[11px] text-crm-g500 tabular-nums">
                          {formatCurrency(pf.payableAmount, pf.currency)}
                        </div>
                      </div>
                      <span className="text-[11px] font-semibold text-[#E56B1E] shrink-0">مشاهده</span>
                    </button>
                  ))}

                  {factories.map((fac: any) => (
                    <div
                      key={fac.id}
                      className="p-2 rounded bg-crm-g50 border border-crm-g200/70 text-xs flex items-center justify-between"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Factory className="w-3.5 h-3.5 text-[#2E2F33] shrink-0" />
                        <span className="font-semibold text-crm-g800 truncate">{fac.name}</span>
                      </div>
                      <span className="text-[11px] text-crm-g500 tabular-nums shrink-0">
                        {toPersianDigits((fac.machines || []).length)} دستگاه
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div></div>
          </section>
          <section hidden={activeWorkspace !== 'documents'} className="space-y-4">
            {/* Read-only source documents imported from Sepidyar; kept separate from CRM-issued documents. */}
            <div className="bg-white border border-crm-g200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-crm-g400" />
                  <h3 className="text-xs font-bold text-crm-g800">اسناد رسمی سپیدیار</h3>
                </div>
                <span className="text-[11px] text-crm-g400 tabular-nums">{sourceDocsStatus === 'ok' ? toPersianDigits(sourceDocsTotal) + ' سند' : '—'}</span>
              </div>
              {sourceDocsStatus === 'ok' && sourceDocsCountsAvailable && (
                <div className="flex flex-wrap gap-2 text-[10px]">
                  <span className="rounded-full bg-crm-warning-soft px-2.5 py-1 text-crm-warning">پیش‌فاکتور: {toPersianDigits(sourceDocsCounts.quotations)}</span>
                  <span className="rounded-full bg-crm-info-soft px-2.5 py-1 text-crm-info">فاکتور: {toPersianDigits(sourceDocsCounts.invoices)}</span>
                  <span className="rounded-full bg-crm-danger-soft px-2.5 py-1 text-crm-danger">برگشت فاکتور: {toPersianDigits(sourceDocsCounts.returnedInvoices)}</span>
                </div>
              )}
              {customerSourceStatus==='missing_in_source'&&<p className="text-xs text-crm-warning">مشتری در آخرین دریافت کامل سپیدیار یافت نشد؛ پرونده و سوابق CRM محفوظ است.</p>}
              {sourceDocsStatus === 'loading' ? (
                <p className="text-xs text-crm-g400">در حال دریافت اسناد همگام‌شده…</p>
              ) : sourceDocsStatus === 'not_configured' || sourceDocsStatus === 'not_selected' ? (
                <p className="text-xs text-crm-g400">همگام‌سازی اسناد سپیدیار هنوز برای این اتصال فعال نشده است.</p>
              ) : sourceDocsStatus === 'not_linked' ? (
                <p className="text-xs text-crm-g400">این پرونده هنوز به شناسه مشتری سپیدیار متصل نیست.</p>
              ) : sourceDocsStatus !== 'ok' ? (
                <p className="text-xs text-crm-warning">دریافت اسناد سپیدیار موقتاً در دسترس نیست. <button type="button" className="underline mr-1" onClick={()=>setSourceDocsRefresh(value=>value+1)}>تلاش مجدد</button></p>
              ) : sourceDocs.length === 0 ? (
                <p className="text-xs text-crm-g400">برای این مشتری سندی در سپیدیار ثبت نشده است.</p>
              ) : (
                <div className="space-y-2">
                  {sourceDocs.map((doc:any) => {
                    const kind=doc.resource==='quotations'?'پیش‌فاکتور سپیدیار':doc.resource==='invoices'?'فاکتور سپیدیار':'برگشت فاکتور سپیدیار';
                    const amount=doc.net_price??doc.price;
                    const rows=Array.isArray(doc.items)?doc.items:[];
                    return <details key={doc.resource+':'+doc.external_id} className="rounded-lg border border-crm-g200 overflow-hidden">
                      <summary className="cursor-pointer list-none p-3 hover:bg-crm-g50 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-crm-g800">{kind} #{toPersianDigits(doc.document_number||doc.external_id)}</div>
                          <div className="text-[11px] text-crm-g500">{doc.document_date||'تاریخ نامشخص'} · {toPersianDigits(doc.item_count??rows.length)} قلم{doc.source_missing?' · در منبع یافت نشد':doc.closed?' · بسته‌شده':''}</div>
                        </div>
                        <div className="text-left shrink-0">
                          <div className="text-xs font-semibold text-crm-g700 tabular-nums">{amount!=null?formatSourceAmount(amount):'مبلغ محدود'}</div>
                          <div className="text-[10px] text-crm-g400">{doc.currency_ref!=null?'شناسه ارز: '+toPersianDigits(doc.currency_ref):'منبع: سپیدیار'}</div>
                        </div>
                      </summary>
                      <div className="border-t bg-crm-g50/60 p-3 space-y-2">
                        {['price','discount','tax','addition'].some(key=>doc[key]!=null)&&
                          <div className="grid grid-cols-2 gap-2 text-[11px]">
                            {([['price','مبلغ ناخالص'],['discount','تخفیف'],['tax','مالیات'],['addition','افزوده‌ها']] as const).map(([field,label])=>
                              doc[field]!=null?<div key={field}><span className="text-crm-g500">{label}: </span>{formatSourceAmount(doc[field])}</div>:null)}
                          </div>}
                        {doc.note&&<p className="text-[11px] text-crm-g600 whitespace-pre-wrap">توضیحات: {doc.note}</p>}
                        {rows.length>0&&<div className="space-y-2 border-t pt-2">
                          <h4 className="text-xs font-semibold text-crm-g700">ریز اقلام سند</h4>
                          {rows.map((item:any,index:number)=><div key={String(item.external_id??index)} className="space-y-1 text-[11px] text-crm-g600">
                            <div className="flex items-center justify-between gap-2">
                              <span className="min-w-0">{item.item_title||item.productName||item.title||item.name||item.item_code||'کالای سپیدار'}</span>
                              <span className="shrink-0 tabular-nums">{toPersianDigits(item.quantity??item.qty??'—')} {item.unit_title||''}</span>
                            </div>
                            <div className="flex flex-wrap justify-between gap-1 text-[10px] text-crm-g500">
                              {(item.item_code||item.sku||item.code)&&<span>کد: {item.item_code||item.sku||item.code}</span>}
                              {(item.net_price??item.netPrice??item.totalPrice??item.price??item.amount)!=null&&<span className="tabular-nums">مبلغ: {formatSourceAmount(item.net_price??item.netPrice??item.totalPrice??item.price??item.amount)}</span>}
                            </div>
                            {Array.isArray(item.stocks)&&item.stocks.length>0&&<details className="rounded bg-white px-2 py-1">
                              <summary className="cursor-pointer text-crm-g500">موجودی گزارش‌شده انبارها ({toPersianDigits(item.stocks.length)})</summary>
                              <div className="space-y-1 pt-1">{item.stocks.map((stock:any)=><div key={stock.position} className="flex flex-wrap items-center justify-between gap-1">
                                <span>{stock.stock_title||stock.stock_code||(stock.stock_ref?'انبار '+toPersianDigits(stock.stock_ref):'انبار نامشخص')}</span>
                                <span className="tabular-nums">موجودی: {toPersianDigits(stock.quantity??'—')} {stock.unit_title||item.unit_title||''}</span>
                              </div>)}</div>
                            </details>}
                          </div>)}
                        </div>}
                      </div>
                    </details>;
                  })}
                </div>
              )}
              {sourceDocsTotal > 25 && (
                <div className="flex items-center justify-between border-t border-crm-g100 pt-2">
                  <button type="button" disabled={sourceDocsPage <= 1} onClick={() => setSourceDocsPage(page => Math.max(1,page-1))}
                    className="rounded border border-crm-g200 px-3 py-1.5 text-[11px] disabled:opacity-40">قبلی</button>
                  <span className="text-[11px] text-crm-g400">صفحه {toPersianDigits(sourceDocsPage)}</span>
                  <button type="button" disabled={!sourceDocsHasMore} onClick={() => setSourceDocsPage(page => page+1)}
                    className="rounded border border-crm-g200 px-3 py-1.5 text-[11px] disabled:opacity-40">بعدی</button>
                </div>
              )}
              <p className="text-[10px] text-crm-g400">اسناد منبع فقط خواندنی هستند و از پیش‌فاکتورهای صادرشده در CRM جدا نگهداری می‌شوند.</p>
            </div>
          </section>
          <section hidden={activeWorkspace !== 'finance'} className="space-y-4">
            {/* 3. Pricing Grade, Credit & Website Portal Summary Card */}
            <div className="bg-white border border-crm-g200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <CreditCard className="w-4 h-4 text-crm-g400" />
                  <h3 className="text-xs font-bold text-crm-g800">گرید قیمت، اعتبار و پنل سایت</h3>
                </div>
                <button
                  type="button"
                  onClick={() => openEditOverlay('pricing')}
                  className="text-[11px] font-medium text-[#E56B1E] hover:underline cursor-pointer"
                >
                  تنظیم شرایط
                </button>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-crm-g500">لیست قیمت فعال</span>
                  <span className="font-bold text-crm-g900">
                    {activePriceList ? `${activePriceList.name} (گرید ${activePriceList.code})` : `گرید ${contact.gradeCode || 'E'}`}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-crm-g500">روش‌های مجاز فروش</span>
                  <span className="font-medium text-crm-g800">
                    {contact.paymentProfile?.allowedMethods?.length
                      ? contact.paymentProfile.allowedMethods.map((m) => METHOD_LABELS[m] || m).join(' · ')
                      : 'روش مجاز ثبت نشده'}
                  </span>
                </div>
                {creditLimit > 0 && (
                  <div className="pt-1 space-y-1">
                    <div className="flex items-center justify-between text-[11px] tabular-nums">
                      <span className="text-crm-g500">مصرف سقف اعتبار</span>
                      <span className="font-semibold text-crm-g800">
                        {formatPersianNumber(creditUsed)} / {formatPersianNumber(creditLimit)} · واحد پروفایل تأیید نشده
                      </span>
                    </div>
                    <div className="h-1.5 bg-crm-g100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          creditPercent >= 85 ? 'bg-crm-danger' : 'bg-[#E56B1E]'
                        }`}
                        style={{ width: `${creditPercent}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="pt-2 border-t border-crm-g100 flex items-center justify-between">
                  <span className="text-crm-g500 flex items-center gap-1">
                    <Globe className="w-3.5 h-3.5" />
                    پنل سایت sanatpish.com
                  </span>
                  <button
                    type="button"
                    onClick={() => openEditOverlay('portal')}
                    className="text-[11px] font-semibold text-[#E56B1E] hover:underline cursor-pointer"
                  >
                    {contact.portalAccount?.enabled ? 'فعال · مدیریت' : 'فعال‌سازی پنل'}
                  </button>
                </div>
              </div>
            </div>
          </section>
          <section hidden={activeWorkspace !== 'followup' && activeWorkspace !== 'files'} className="space-y-4">
            {/* Inline Activity / Note / Attachment Composer */}
            <DossierInlineComposer
              openSignal={composerKey}
              entityType="contact"
              entityId={contact.id}
              contactId={contact.id}
              personName={contact.name}
              personMobile={contact.mobile}
              companyName={contact.companyName}
              defaultOpenTab={composerDefaultTab}
              onChanged={onRefresh}
              onShowToast={onShowToast}
            />
          </section>
          <section hidden={activeWorkspace !== 'followup'} className="space-y-4">
            {/* Scheduled Activities */}
            <ScheduledActivitiesPanel
              activities={activities}
              onToggleDone={async (act) => {
                await crmApi.updateActivity(act.id, { isDone: !act.isDone });
                await onRefresh();
                onShowToast('وضعیت فعالیت بروزرسانی شد.');
              }}
              onQuickAddClick={() => {
                setComposerDefaultTab('activity');
                setComposerKey((k) => k + 1);
              }}
            />
          </section>
          {(['history','followup','files','finance','documents'] as CustomerWorkspace[]).includes(activeWorkspace) && (
            
            <UnifiedTimelineFeed
              key={activeWorkspace}
              items={unifiedFeed}
              heading={activeWorkspace === 'files' ? 'پیوست‌ها و رسیدها' : activeWorkspace === 'followup' ? 'فعالیت‌ها و یادداشت‌ها' : activeWorkspace === 'finance' ? 'سوابق مالی قابل مشاهده' : activeWorkspace === 'documents' ? 'اسناد داخلی CRM' : 'تاریخچه پرونده'}
              categories={activeWorkspace === 'files' ? ['attachment'] : activeWorkspace === 'followup' ? ['activity','note'] : activeWorkspace === 'finance' ? ['finance'] : activeWorkspace === 'documents' ? ['document'] : undefined}
              pinnedNotes={activeWorkspace === 'history' || activeWorkspace === 'followup' ? notes.filter((n) => n.isPinned) : []}
              onTogglePinNote={async (note) => {
                await crmApi.updateDossierNote(note.id, { isPinned: !note.isPinned });
                await onRefresh();
              }}
              onDeleteNote={async (id) => {
                await crmApi.deleteDossierNote(id);
                await onRefresh();
                onShowToast('یادداشت حذف شد.');
              }}
              onDownloadAttachment={async (att: DossierAttachment) => {
                try {
                  await crmApi.downloadAttachmentBlob(att.id, att.fileName);
                } catch (err: any) {
                  onShowToast(err?.message || 'خطا در دانلود فایل', 'error');
                }
              }}
              onDeleteAttachment={async (id) => {
                await crmApi.deleteAttachment(id);
                await onRefresh();
                onShowToast('فایل پیوست حذف شد.');
              }}
            />
          )}
        </div>
      </div>

      {/* ON-DEMAND CLEAN EDIT MODAL (Profile / Pricing / Portal) */}
      {editModalMode && (
        <div className="fixed inset-0 z-50 bg-crm-g900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-crm-g200 shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden text-right">
            <div className="bg-[#2E2F33] text-white px-5 py-3.5 flex items-center justify-between">
              <h3 className="text-sm font-bold">
                {editModalMode === 'profile'
                  ? `ویرایش مشخصات هویتی — ${contact.name}`
                  : editModalMode === 'pricing'
                  ? `تنظیم گرید قیمت و شرایط مالی — ${contact.name}`
                  : `مدیریت پنل سایت sanatpish.com — ${contact.name}`}
              </h3>
              <button
                type="button"
                onClick={() => setEditModalMode(null)}
                className="p-1 text-crm-g300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {editModalMode === 'portal' ? (
              <div className="p-5 space-y-4 overflow-y-auto">
                <div className="p-3.5 rounded-md bg-crm-g50 border border-crm-g200 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-crm-g800 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-[#E56B1E]" />
                      وضعیت پنل کاربری در sanatpish.com
                    </div>
                    <p className="text-xs text-crm-g500 mt-1">
                      {contact.portalAccount?.enabled
                        ? `فعال با نام کاربری ${contact.portalAccount.username}`
                        : 'هنوز حساب پنل مشتری ایجاد نشده است.'}
                    </p>
                  </div>
                  {contact.portalAccount?.inviteUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(contact.portalAccount!.inviteUrl!);
                        onShowToast('لینک دعوت پنل کپی شد.');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-crm-g200 bg-white text-xs font-semibold text-crm-g700 hover:bg-crm-g50 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>کپی لینک دعوت</span>
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-crm-g700 block">نام کاربری یا موبایل پنل</label>
                  <input
                    type="text"
                    value={portalUsername}
                    onChange={(e) => setPortalUsername(e.target.value)}
                    className="w-full text-xs border border-crm-g200 rounded-md px-3 py-2 tabular-nums"
                    dir="ltr"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-crm-g100">
                  <button
                    type="button"
                    onClick={() => setEditModalMode(null)}
                    className="px-4 py-2 text-xs text-crm-g600 hover:bg-crm-g100 rounded-md cursor-pointer"
                  >
                    بستن
                  </button>
                  <button
                    type="button"
                    onClick={handleProvisionPortal}
                    disabled={savingEdit}
                    className="px-4 py-2 rounded-md bg-[#E56B1E] text-white text-xs font-semibold hover:bg-[#B4501A] cursor-pointer"
                  >
                    {savingEdit ? 'در حال ثبت...' : contact.portalAccount?.enabled ? 'بروزرسانی دسترسی پنل' : 'فعال‌سازی پنل مشتری'}
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSaveProfileOrPricing} className="p-5 space-y-4 overflow-y-auto">
                {editModalMode === 'profile' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block font-semibold text-crm-g600 mb-1">نام و نام خانوادگی *</label>
                      <input
                        type="text"
                        required
                        value={profileDraft.name}
                        onChange={(e) => setProfileDraft((p) => ({ ...p, name: e.target.value }))}
                        className="w-full border border-crm-g200 rounded px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-crm-g600 mb-1">نام شرکت / کارخانه</label>
                      <input
                        type="text"
                        value={profileDraft.companyName}
                        onChange={(e) => setProfileDraft((p) => ({ ...p, companyName: e.target.value }))}
                        className="w-full border border-crm-g200 rounded px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-crm-g600 mb-1">شماره موبایل</label>
                      <input
                        type="text"
                        value={profileDraft.mobile}
                        onChange={(e) => setProfileDraft((p) => ({ ...p, mobile: e.target.value }))}
                        className="w-full border border-crm-g200 rounded px-3 py-2 tabular-nums"
                        dir="ltr"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-crm-g600 mb-1">تلفن ثابت</label>
                      <input
                        type="text"
                        value={profileDraft.phone}
                        onChange={(e) => setProfileDraft((p) => ({ ...p, phone: e.target.value }))}
                        className="w-full border border-crm-g200 rounded px-3 py-2 tabular-nums"
                        dir="ltr"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-crm-g600 mb-1">کد مشتری در CRM</label>
                      <input
                        type="text"
                        value={profileDraft.customerCode}
                        onChange={(e) => setProfileDraft((p) => ({ ...p, customerCode: e.target.value }))}
                        className="w-full border border-crm-g200 rounded px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-crm-g600 mb-1">کد تفصیلی حسابداری</label>
                      <input
                        type="text"
                        value={profileDraft.accountingCode}
                        onChange={(e) => setProfileDraft((p) => ({ ...p, accountingCode: e.target.value }))}
                        className="w-full border border-crm-g200 rounded px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-crm-g600 mb-1">شناسه ملی / کد اقتصادی</label>
                      <input
                        type="text"
                        value={profileDraft.nationalOrEconomicId}
                        onChange={(e) =>
                          setProfileDraft((p) => ({ ...p, nationalOrEconomicId: e.target.value }))
                        }
                        className="w-full border border-crm-g200 rounded px-3 py-2 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-crm-g600 mb-1">شهر / استان</label>
                      <input
                        type="text"
                        value={profileDraft.city}
                        onChange={(e) => setProfileDraft((p) => ({ ...p, city: e.target.value }))}
                        className="w-full border border-crm-g200 rounded px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-crm-g600 mb-1">زمینه فعالیت</label>
                      <input
                        type="text"
                        value={profileDraft.fieldOfActivity}
                        onChange={(e) => setProfileDraft((p) => ({ ...p, fieldOfActivity: e.target.value }))}
                        className="w-full border border-crm-g200 rounded px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-crm-g600 mb-1">ایمیل</label>
                      <input
                        type="email"
                        value={profileDraft.email}
                        onChange={(e) => setProfileDraft((p) => ({ ...p, email: e.target.value }))}
                        className="w-full border border-crm-g200 rounded px-3 py-2"
                        dir="ltr"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block font-semibold text-crm-g600 mb-1">آدرس کامل</label>
                      <input
                        type="text"
                        value={profileDraft.address}
                        onChange={(e) => setProfileDraft((p) => ({ ...p, address: e.target.value }))}
                        className="w-full border border-crm-g200 rounded px-3 py-2"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4 text-xs">
                    <div>
                      <label className="block font-semibold text-crm-g700 mb-1.5">گرید لیست قیمت مشتری</label>
                      <select
                        value={priceListIdDraft}
                        onChange={(e) => setPriceListIdDraft(e.target.value)}
                        className="w-full border border-crm-g200 rounded px-3 py-2 bg-white"
                      >
                        {bootstrap.priceLists.map((pl) => (
                          <option key={pl.id} value={pl.id}>
                            گرید {pl.code} — {pl.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-crm-g700 mb-1.5">روش‌های مجاز فروش</label>
                      <div className="flex items-center gap-3 flex-wrap">
                        {(['cash', 'credit', 'check'] as PaymentMethodType[]).map((m) => {
                          const checked = paymentDraft.allowedMethods.includes(m);
                          return (
                            <label key={m} className="inline-flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => {
                                  setPaymentDraft((prev) => {
                                    const next = checked
                                      ? prev.allowedMethods.filter((x) => x !== m)
                                      : [...prev.allowedMethods, m];
                                    return {
                                      ...prev,
                                      allowedMethods: next,
                                      defaultMethod: next.includes(prev.defaultMethod) ? prev.defaultMethod : next[0] || prev.defaultMethod,
                                    };
                                  });
                                }}
                              />
                              <span>{METHOD_LABELS[m]}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold text-crm-g600 mb-1">سقف اعتبار (تومان)</label>
                        <input
                          type="number"
                          value={paymentDraft.creditLimit}
                          onChange={(e) =>
                            setPaymentDraft((p) => ({ ...p, creditLimit: Number(e.target.value) || 0 }))
                          }
                          className="w-full border border-crm-g200 rounded px-3 py-2 tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-crm-g600 mb-1">مهلت تسویه اعتباری (روز)</label>
                        <input
                          type="number"
                          value={paymentDraft.creditTermDays}
                          onChange={(e) =>
                            setPaymentDraft((p) => ({ ...p, creditTermDays: Number(e.target.value) || 0 }))
                          }
                          className="w-full border border-crm-g200 rounded px-3 py-2 tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-crm-g600 mb-1">سقف چک (تومان)</label>
                        <input
                          type="number"
                          value={paymentDraft.checkLimit}
                          onChange={(e) =>
                            setPaymentDraft((p) => ({ ...p, checkLimit: Number(e.target.value) || 0 }))
                          }
                          className="w-full border border-crm-g200 rounded px-3 py-2 tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-crm-g600 mb-1">درصد تخفیف نقدی</label>
                        <input
                          type="number"
                          value={paymentDraft.cashDiscountPercent}
                          onChange={(e) =>
                            setPaymentDraft((p) => ({
                              ...p,
                              cashDiscountPercent: Number(e.target.value) || 0,
                            }))
                          }
                          className="w-full border border-crm-g200 rounded px-3 py-2 tabular-nums"
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-3 border-t border-crm-g100">
                  <button
                    type="button"
                    onClick={() => setEditModalMode(null)}
                    className="px-4 py-2 text-xs text-crm-g600 hover:bg-crm-g100 rounded-md cursor-pointer"
                  >
                    انصراف
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="px-5 py-2 rounded-md bg-[#E56B1E] text-white text-xs font-semibold hover:bg-[#B4501A] cursor-pointer"
                  >
                    {savingEdit ? 'در حال ذخیره...' : 'ذخیره تغییرات'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
