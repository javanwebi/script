import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Inbox,
  Plus,
  Search,
  Clock,
  ArrowUpLeft,
  CheckCircle2,
  UserCheck,
  X,
  AlertCircle,
  Trash2,
  Package,
  ChevronLeft,
  ChevronRight,
  Loader2,
} from 'lucide-react';
import { CrmBootstrapData } from '../types';
import { crmApi, getInitialInquiryPage } from '../services/crmApi';
import { formatPersianNumber, toPersianDigits } from '../utils/persian';

interface InquiryDraftItem {
  id: string;
  sku: string;
  title: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  priceSource: 'catalog' | 'manual';
}

interface InquiriesInboxViewProps {
  bootstrap: CrmBootstrapData;
  onRefresh: () => Promise<void>;
  onNavigate: (moduleId: string) => void;
  onOpenProforma?: (proformaId: string) => void;
}

const CHANNEL_LABELS: Record<string, string> = {
  website_sanatpish: 'سایت sanatpish.com',
  in_person: 'حضوری',
  phone: 'تلفنی',
  exhibition: 'نمایشگاه',
  referral: 'معرفی',
  messenger: 'پیام‌رسان',
  social: 'شبکه اجتماعی',
  forza: 'FORZA',
  accounting: 'حسابداری',
  manual: 'ثبت دستی',
};

const EDITABLE_INQUIRY_STATUSES = new Set(['new', 'reviewing', 'technical_check', 'supply_check', 'pricing', 'proforma_ready', 'converted', 'cancelled']);

const STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  new: { label: 'جدید', cls: 'bg-crm-info-soft text-crm-info border-crm-info-soft' },
  reviewing: { label: 'در حال بررسی', cls: 'bg-crm-warning-soft text-crm-warning border-crm-warning-soft' },
  technical_check: { label: 'بررسی فنی', cls: 'bg-crm-info-soft text-crm-info border-crm-info-soft' },
  supply_check: { label: 'بررسی تأمین', cls: 'bg-crm-brand-soft text-crm-brand-hover border-crm-brand-line' },
  pricing: { label: 'قیمت‌گذاری', cls: 'bg-crm-info-soft text-crm-info border-crm-info-soft' },
  proforma_ready: { label: 'آماده ادامه فروش', cls: 'bg-crm-brand-soft text-crm-brand-hover border-crm-brand-line' },
  revision_requested: { label: 'اصلاح قیمت درخواستی', cls: 'bg-crm-danger-soft text-crm-danger border-crm-danger-soft' },
  waiting_customer: { label: 'منتظر تصمیم مشتری', cls: 'bg-crm-g50 text-crm-g600 border-crm-g200' },
  converted: { label: 'تبدیل‌شده', cls: 'bg-crm-success-soft text-crm-success border-crm-success-soft' },
  cancelled: { label: 'لغوشده', cls: 'bg-crm-g100 text-crm-g600 border-crm-g200' },
};

export default function InquiriesInboxView({
  bootstrap,
  onRefresh,
  onNavigate,
  onOpenProforma,
}: InquiriesInboxViewProps) {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const pageRequestRef = useRef<AbortController | null>(null);
  const [pendingAssignments, setPendingAssignments] = useState<Record<string, string>>({});
  const assignmentLocks = useRef(new Set<string>());
  const [channelFilter, setChannelFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('needs_action');
  const [assignedFilter, setAssignedFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize] = useState(25);
  const [pageData, setPageData] = useState<any[]>(() => getInitialInquiryPage(bootstrap.meta?.updatedAt)?.data || []);
  const [pageTotal, setPageTotal] = useState(() => getInitialInquiryPage(bootstrap.meta?.updatedAt)?.total || 0);
  const [pageTotalPages, setPageTotalPages] = useState(() => Math.max(1, getInitialInquiryPage(bootstrap.meta?.updatedAt)?.totalPages || 1));
  const [isPageLoading, setIsPageLoading] = useState(() => !getInitialInquiryPage(bootstrap.meta?.updatedAt));
  const [pageError, setPageError] = useState('');
  const [listRefresh, setListRefresh] = useState(0);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Create form state
  const [channel, setChannel] = useState('in_person');
  const [contactId, setContactId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [phone, setPhone] = useState('');
  const [priority, setPriority] = useState<'low' | 'normal' | 'high' | 'urgent'>('normal');
  const [assignedExpert, setAssignedExpert] = useState('');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [inquiryItems, setInquiryItems] = useState<InquiryDraftItem[]>([
    { id: 'row-1', sku: '', title: '', quantity: 1, unit: 'عدد', unitPrice: 0, priceSource: 'manual' },
  ]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const staffOptions = (bootstrap.staffUsers || []).filter((u) => u.isActive);
  const catalogItems = bootstrap.priceListItems || [];
  const filtered = pageData;

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), search.trim() ? 180 : 0);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    pageRequestRef.current = controller;
    const filters: Record<string, string | number | boolean> = {};
    if (channelFilter !== 'all') filters.channel = channelFilter;
    if (statusFilter !== 'all') filters.status = statusFilter;
    if (assignedFilter) filters.assignedExpert = assignedFilter;
    if (dateFrom) filters.dateFrom = dateFrom;
    if (dateTo) filters.dateTo = dateTo;
    setIsPageLoading(true);
    setPageError('');
    void crmApi.moduleData<any>('inquiries', {
      page, pageSize, q: debouncedSearch, sort: 'createdAt', direction: 'desc', filters,
    }, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setPageData(result.data);
      setPageTotal(result.total);
      setPageTotalPages(Math.max(1, result.totalPages));
    }).catch((error: any) => {
      if (controller.signal.aborted || error?.name === 'AbortError') return;
      setPageData([]);
      setPageTotal(0);
      setPageTotalPages(1);
      setPageError(error?.message || 'بارگذاری کارتابل انجام نشد. دوباره تلاش کنید.');
    }).finally(() => {
      if (!controller.signal.aborted) setIsPageLoading(false);
    });
    return () => { controller.abort(); if (pageRequestRef.current === controller) pageRequestRef.current = null; };
  }, [page, pageSize, debouncedSearch, channelFilter, statusFilter, assignedFilter, dateFrom, dateTo, listRefresh, bootstrap.meta?.updatedAt]);

  const selectedContact = useMemo(
    () => bootstrap.contacts.find((c) => c.id === contactId) || null,
    [bootstrap.contacts, contactId]
  );

  const resolveCatalogPrice = (catItem: any, targetContact?: any) => {
    const plId = targetContact?.priceListId || selectedContact?.priceListId || 'pl-enduser';
    const gp = catItem?.gradePrices?.[plId];
    if (typeof gp === 'number' && gp > 0) return gp;
    return Number(catItem?.basePrice || 0);
  };

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return catalogItems.slice(0, 8);
    return catalogItems
      .filter(
        (it: any) =>
          String(it.title || '').toLowerCase().includes(q) ||
          String(it.sku || '').toLowerCase().includes(q) ||
          String(it.category || '').toLowerCase().includes(q)
      )
      .slice(0, 10);
  }, [catalogItems, catalogSearch]);

  const handleSelectContact = (cid: string) => {
    setContactId(cid);
    const found = bootstrap.contacts.find((c) => c.id === cid);
    if (found) {
      setCustomerName(found.name);
      setCompanyName(found.companyName || '');
      setPhone(found.mobile || found.phone || '');
      // Recalculate catalog prices if items were chosen from catalog
      setInquiryItems((prev) =>
        prev.map((row) => {
          if (row.priceSource !== 'catalog' || !row.sku) return row;
          const cat = catalogItems.find((c: any) => c.sku === row.sku);
          if (!cat) return row;
          return { ...row, unitPrice: resolveCatalogPrice(cat, found) };
        })
      );
    }
  };

  const handleAddCatalogItem = (catItem: any) => {
    const price = resolveCatalogPrice(catItem);
    setInquiryItems((prev) => {
      const existingIdx = prev.findIndex((r) => r.sku && r.sku === catItem.sku);
      if (existingIdx >= 0) {
        return prev.map((r, i) =>
          i === existingIdx ? { ...r, quantity: r.quantity + 1 } : r
        );
      }
      // If first row is empty, replace it
      if (prev.length === 1 && !prev[0].title.trim() && !prev[0].sku.trim()) {
        return [
          {
            id: prev[0].id,
            sku: catItem.sku || '',
            title: catItem.title || '',
            quantity: 1,
            unit: catItem.unit || 'عدد',
            unitPrice: price,
            priceSource: 'catalog',
          },
        ];
      }
      return [
        ...prev,
        {
          id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sku: catItem.sku || '',
          title: catItem.title || '',
          quantity: 1,
          unit: catItem.unit || 'عدد',
          unitPrice: price,
          priceSource: 'catalog',
        },
      ];
    });
    setCatalogSearch('');
  };

  const handleAddManualRow = () => {
    setInquiryItems((prev) => [
      ...prev,
      {
        id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sku: '',
        title: '',
        quantity: 1,
        unit: 'عدد',
        unitPrice: 0,
        priceSource: 'manual',
      },
    ]);
  };

  const handleUpdateRow = (id: string, patch: Partial<InquiryDraftItem>) => {
    setInquiryItems((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleRemoveRow = (id: string) => {
    setInquiryItems((prev) => {
      if (prev.length <= 1) {
        return [{ id: 'row-1', sku: '', title: '', quantity: 1, unit: 'عدد', unitPrice: 0, priceSource: 'manual' }];
      }
      return prev.filter((r) => r.id !== id);
    });
  };

  const inquiryDraftTotal = useMemo(
    () =>
      inquiryItems.reduce(
        (sum, r) => sum + Math.max(0, Number(r.quantity) || 0) * Math.max(0, Number(r.unitPrice) || 0),
        0
      ),
    [inquiryItems]
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim()) {
      setNotice({ type: 'err', text: 'نام مشتری الزامی است.' });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const items = inquiryItems
        .filter((r) => r.title.trim())
        .map((r) => {
          const qty = Math.max(1, Number(r.quantity) || 1);
          const up = Math.max(0, Number(r.unitPrice) || 0);
          return {
            sku: r.sku.trim() || 'MANUAL',
            title: r.title.trim(),
            quantity: qty,
            unit: r.unit.trim() || 'عدد',
            unitPrice: up,
            totalPrice: qty * up,
            priceSource: r.priceSource || 'manual',
          };
        });
      await crmApi.createInquiry({
        channel,
        contactId: contactId || undefined,
        customerName: customerName.trim(),
        companyName: companyName.trim() || undefined,
        phone: phone.trim() || undefined,
        priority,
        assignedExpert: assignedExpert || undefined,
        items,
        notes: notes.trim() || undefined,
      });
      setShowCreateModal(false);
      setCustomerName('');
      setCompanyName('');
      setPhone('');
      setContactId('');
      setCatalogSearch('');
      setInquiryItems([
        { id: 'row-1', sku: '', title: '', quantity: 1, unit: 'عدد', unitPrice: 0, priceSource: 'manual' },
      ]);
      setNotes('');
      setNotice({ type: 'ok', text: 'استعلام جدید با اقلام انتخابی در صندوق یکپارچه ثبت شد.' });
      setListRefresh(value => value + 1);
      void onRefresh().catch(() => undefined);
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در ثبت استعلام' });
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (id: string, status: string) => {
    setBusyId(id);
    try {
      const result = await crmApi.updateInquiry(id, { status });
      pageRequestRef.current?.abort();
      setPageData(current => current.map(record => record.id === id ? { ...record, status: result.data?.status ?? status } : record));
      setListRefresh(value => value + 1);
      void onRefresh().catch(() => undefined);
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در تغییر وضعیت استعلام' });
    } finally {
      setBusyId(null);
    }
  };

  const handleAssign = async (id: string, expertName: string) => {
    if (assignmentLocks.current.has(id)) return;
    assignmentLocks.current.add(id);
    setPendingAssignments(current => ({ ...current, [id]: expertName }));
    setNotice(null);
    try {
      const row = pageData.find(record => record.id === id);
      const websiteProformaId = row?.sourceRecordType === 'website_proforma' ? row.sourceRecordId : null;
      const result = websiteProformaId
        ? await crmApi.updateProforma(String(websiteProformaId), { assignedExpert: expertName })
        : await crmApi.updateInquiry(id, { assignedExpert: expertName });
      // Only after the API confirms the database commit, update the visible row.
      pageRequestRef.current?.abort();
      const committedExpert = String((result.data as any)?.assignedExpert ?? expertName);
      setPageData(current => current.map(record => record.id === id ? { ...record, assignedExpert: committedExpert } : record));
      setNotice({ type: 'ok', text: 'مسئول پیگیری ذخیره شد.' });
      setListRefresh(value => value + 1);
      void onRefresh().catch(() => undefined);
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در ارجاع کارشناس' });
    } finally {
      assignmentLocks.current.delete(id);
      setPendingAssignments(current => {
        const next = { ...current };
        delete next[id];
        return next;
      });
    }
  };

  const handleConvert = async (id: string) => {
    setBusyId(id);
    setNotice(null);
    try {
      const res = await crmApi.convertInquiry(id, 'TOMAN');
      setNotice({
        type: 'ok',
        text: `استعلام با موفقیت به پیش‌فاکتور #${toPersianDigits(res.proforma?.proformaSerial || '')} و معامله تبدیل شد.`,
      });
      setListRefresh(value => value + 1);
      void onRefresh().catch(() => undefined);
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در تبدیل استعلام به پیش‌فاکتور' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-[1600px] mx-auto" dir="rtl">
      {/* Header */}
      <div className="bg-white border border-crm-g200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-crm-g900 flex items-center gap-2">
            <Inbox className="w-5 h-5 text-crm-brand-hover" />
            <span>صندوق یکپارچه استعلام‌های چندکاناله</span>
          </h1>
          <p className="text-xs text-crm-g500 mt-0.5">
            درخواست‌های سایت sanatpish.com، حضوری، تلفن، نمایشگاه، پیام‌رسان و FORZA با کنترل SLA و تبدیل یک‌کلیکی به پیش‌فاکتور
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreateModal(true)}
          className="px-3.5 py-2 bg-[#E56B1E] hover:bg-[#CC5C15] text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>ثبت استعلام جدید</span>
        </button>
      </div>

      {notice && (
        <div
          className={`rounded-lg px-4 py-2.5 text-xs flex items-center justify-between border ${
            notice.type === 'ok'
              ? 'bg-crm-success-soft border-crm-success-soft text-crm-success'
              : 'bg-crm-danger-soft border-crm-danger-soft text-crm-danger'
          }`}
        >
          <span className="flex items-center gap-2">
            {notice.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            {notice.text}
          </span>
          <div className="flex items-center gap-3">
            {notice.type === 'ok' && (
              <button
                type="button"
                onClick={() => onNavigate('proformas')}
                className="underline font-bold cursor-pointer"
              >
                رفتن به پیش‌فاکتورها
              </button>
            )}
            <button type="button" onClick={() => setNotice(null)} className="cursor-pointer font-bold">
              بستن
            </button>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="bg-white border border-crm-g200 rounded-xl p-3 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-crm-g400 absolute right-3 top-2.5" />
          <input
            type="text"
            value={search}
            data-crm-filter onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="جستجو بر اساس کد، نام مشتری، شرکت یا شماره..."
            className="w-full pr-9 pl-3 py-2 text-xs border border-crm-g200 rounded-lg focus:outline-none focus:border-crm-brand-hover"
          />
        </div>

        <select
          value={channelFilter}
          data-crm-filter onChange={(e) => { setChannelFilter(e.target.value); setPage(1); }}
          className="px-3 py-2 text-xs border border-crm-g200 rounded-lg bg-white"
        >
          <option value="all">همه منابع</option>
          <option value="website_sanatpish">درخواست‌های سایت</option>
          <option value="sepidar">اسناد سپیدار (فقط موارد متصل)</option>
          {Object.entries(CHANNEL_LABELS).filter(([key]) => !['website_sanatpish', 'sepidar'].includes(key)).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          data-crm-filter onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
          className="px-3 py-2 text-xs border border-crm-g200 rounded-lg bg-white"
        >
          <option value="needs_action">نیازمند اقدام</option>
          <option value="all">همه وضعیت‌ها</option>
          <option value="overdue">عبور از مهلت SLA</option>
          <option value="unassigned">بدون کارشناس</option>
          <option value="converted">تبدیل‌شده</option>
          <option value="cancelled">لغوشده</option>
        </select>
        <select aria-label="مسئول فروش" value={assignedFilter} data-crm-filter onChange={(e) => { setAssignedFilter(e.target.value); setPage(1); }}
          className="px-3 py-2 text-xs border border-crm-g200 rounded-lg bg-white">
          <option value="">همه مسئولان فروش</option>
          {staffOptions.map((user) => <option key={user.id} value={user.fullName}>{user.fullName}</option>)}
        </select>
        <label className="flex items-center gap-2 text-[11px] text-crm-g500">از تاریخ
          <input aria-label="از تاریخ ثبت" type="date" value={dateFrom} data-crm-filter onChange={(e) => { setDateFrom(e.target.value); setPage(1); }} className="rounded-lg border border-crm-g200 px-2 py-1.5 text-xs" />
        </label>
        <label className="flex items-center gap-2 text-[11px] text-crm-g500">تا تاریخ
          <input aria-label="تا تاریخ ثبت" type="date" value={dateTo} data-crm-filter onChange={(e) => { setDateTo(e.target.value); setPage(1); }} className="rounded-lg border border-crm-g200 px-2 py-1.5 text-xs" />
        </label>
      </div>

      {isPageLoading && <p className="flex items-center gap-2 rounded-lg bg-crm-brand-soft px-3 py-2 text-xs text-crm-brand-hover" role="status"><Loader2 className="h-4 w-4 animate-spin" />در حال دریافت صفحه انتخاب‌شده…</p>}
      {pageError && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-crm-danger-soft bg-crm-danger-soft px-3 py-2 text-xs text-crm-danger"><span>{pageError}</span><button type="button" onClick={() => setListRefresh((value) => value + 1)} className="font-bold underline">تلاش دوباره</button></div>}
      {channelFilter === 'sepidar' && <p role="status" className="rounded-lg border border-crm-g200 bg-crm-g50 px-3 py-2 text-xs leading-6 text-crm-g600">در این نسخه هیچ سند سپیداری با اتصال و شناسه قابل‌تأیید برای نمایش دریافت نشده است؛ سندی حدس یا ادغام نمی‌شود.</p>}

      {/* Table */}
      <div className="bg-white border border-crm-g200 rounded-xl overflow-x-auto">
        <table className="w-full text-right text-xs">
          <thead className="bg-crm-g50 border-b border-crm-g200 text-crm-g600">
            <tr>
              <th className="py-3 px-3 font-semibold">کد و کانال</th>
              <th className="py-3 px-3 font-semibold">مشتری / شرکت</th>
              <th className="py-3 px-3 font-semibold">اقلام درخواستی</th>
              <th className="py-3 px-3 font-semibold">مسئول پیگیری</th>
              <th className="py-3 px-3 font-semibold">وضعیت و SLA</th>
              <th className="py-3 px-3 font-semibold">عملیات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-crm-g100">
            {isPageLoading && filtered.length === 0 ? (
              <tr><td colSpan={6} className="py-10 text-center text-crm-g500">در حال دریافت درخواست‌ها…</td></tr>
            ) : pageError && filtered.length === 0 ? (
              <tr><td colSpan={6} className="py-8 text-center text-crm-danger">اطلاعات این صفحه بارگذاری نشد. پیام خطا در بالای جدول آمده است.</td></tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-crm-g500">
                  {channelFilter === 'sepidar' ? 'سندی با شناسه معتبر از سپیدار برای نمایش در دسترس نیست.' : 'درخواستی مطابق فیلتر انتخاب‌شده یافت نشد.'}
                </td>
              </tr>
            ) : (
              filtered.map((inq: any) => {
                const st = STATUS_LABELS[inq.status] || {
                  label: inq.status,
                  cls: 'bg-crm-g100 text-crm-g700 border-crm-g200',
                };
                const isOverdue =
                  !['converted', 'cancelled', 'expired', 'rejected', 'waiting_customer'].includes(inq.status) &&
                  inq.slaDeadlineAt &&
                  new Date(inq.slaDeadlineAt).getTime() < Date.now();
                return (
                  <tr key={inq.id} className="hover:bg-crm-g50/80">
                    <td className="py-3 px-3 align-top">
                      <div className="font-mono font-bold text-crm-g800">{inq.code}</div>
                      <div className="text-[11px] text-crm-g500 mt-0.5">
                        {CHANNEL_LABELS[inq.channel] || inq.channel}
                      </div>
                    </td>
                    <td className="py-3 px-3 align-top">
                      <div className="font-bold text-crm-g900">{inq.customerName}</div>
                      {inq.companyName && (
                        <div className="text-[11px] text-crm-g500">{inq.companyName}</div>
                      )}
                      {inq.phone && (
                        <div className="text-[11px] text-crm-g500 font-mono mt-0.5">
                          {toPersianDigits(inq.phone)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 align-top">
                      {(inq.items || []).length === 0 ? (
                        <span className="text-crm-g400">شرح در یادداشت</span>
                      ) : (
                        <div className="space-y-0.5">
                          {(inq.items || []).slice(0, 2).map((it: any, idx: number) => (
                            <div key={idx} className="text-crm-g700">
                              {it.title} ({toPersianDigits(it.quantity)}{' '}
                              {it.unitPrice > 0
                                ? `× ${formatPersianNumber(it.unitPrice)}`
                                : 'بدون قیمت'}
                              )
                            </div>
                          ))}
                          {(inq.items || []).length > 2 && (
                            <div className="text-[11px] text-crm-g400">
                              +{toPersianDigits((inq.items || []).length - 2)} قلم دیگر
                            </div>
                          )}
                        </div>
                      )}
                      {inq.notes && (
                        <div className="text-[11px] text-crm-g500 mt-1 max-w-xs truncate">
                          {inq.notes}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 align-top">
                      <div className="flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5 text-crm-g400" />
                        <select
                          value={pendingAssignments[inq.id] ?? inq.assignedExpert ?? ''}
                          disabled={busyId === inq.id || Object.hasOwn(pendingAssignments, inq.id)}
                          onChange={(e) => handleAssign(inq.id, e.target.value)}
                          className="text-xs border border-crm-g200 rounded px-2 py-1 bg-white"
                        >
                          <option value="">ارجاع نشده</option>
                          {staffOptions.map((u) => (
                            <option key={u.id} value={u.fullName}>
                              {u.fullName}
                            </option>
                          ))}
                        </select>
                        {Object.hasOwn(pendingAssignments, inq.id) && <span className="text-[10px] text-crm-g500" role="status">در حال ذخیره</span>}
                      </div>
                    </td>
                    <td className="py-3 px-3 align-top space-y-1.5">
                      {inq.sourceRecordType === 'website_proforma' ? (
                        <span className={`inline-flex rounded-full border px-2 py-1 text-[11px] font-semibold ${st.cls}`}>{st.label}</span>
                      ) : (
                        <select
                          value={inq.status}
                          disabled={busyId === inq.id || inq.status === 'converted'}
                          onChange={(e) => handleStatusChange(inq.id, e.target.value)}
                          className={`text-[11px] font-semibold border rounded px-2 py-1 ${st.cls}`}
                        >
                          {Object.entries(STATUS_LABELS).filter(([key]) => EDITABLE_INQUIRY_STATUSES.has(key)).map(([k, v]) => (
                            <option key={k} value={k}>{v.label}</option>
                          ))}
                        </select>
                      )}
                      {isOverdue && (
                        <div className="flex items-center gap-1 text-[10px] text-crm-danger font-bold">
                          <Clock className="w-3 h-3" />
                          <span>عبور از مهلت پاسخ</span>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 align-top">
                      {inq.sourceRecordType === 'website_proforma' ? (
                        <button type="button" onClick={() => onOpenProforma ? onOpenProforma(String(inq.sourceRecordId)) : onNavigate('proformas')}
                          className="px-2.5 py-1.5 bg-[#E56B1E] hover:bg-[#B4501A] text-white text-[11px] font-bold rounded-lg flex items-center gap-1 cursor-pointer">
                          <ArrowUpLeft className="w-3.5 h-3.5" />
                          <span>ادامه در پرونده پیش‌فاکتور</span>
                        </button>
                      ) : inq.status !== 'converted' && inq.status !== 'cancelled' ? (
                        <button
                          type="button"
                          disabled={busyId === inq.id}
                          onClick={() => handleConvert(inq.id)}
                          className="px-2.5 py-1.5 bg-[#E56B1E] hover:bg-[#B4501A] text-white text-[11px] font-bold rounded-lg flex items-center gap-1 cursor-pointer"
                        >
                          <ArrowUpLeft className="w-3.5 h-3.5" />
                          <span>تبدیل به پیش‌فاکتور</span>
                        </button>
                      ) : inq.proformaId ? (
                        <button
                          type="button"
                          onClick={() => onNavigate('proformas')}
                          className="px-2.5 py-1.5 bg-crm-g100 hover:bg-crm-g200 text-crm-g700 text-[11px] font-semibold rounded-lg cursor-pointer"
                        >
                          مشاهده پیش‌فاکتور
                        </button>
                      ) : (
                        <span className="text-crm-g400">—</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-crm-g200 bg-white px-3 py-2.5 text-xs text-crm-g600" aria-label="صفحه‌بندی کارتابل">
        <span>{toPersianDigits(pageTotal ? (page - 1) * pageSize + 1 : 0)} تا {toPersianDigits(Math.min(page * pageSize, pageTotal))} از {toPersianDigits(pageTotal)} مورد</span>
        <div className="flex items-center gap-2">
          <button type="button" disabled={page <= 1 || isPageLoading} onClick={() => setPage((value) => Math.max(1, value - 1))}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-crm-g200 px-3 font-bold disabled:opacity-40"><ChevronRight size={15}/> قبلی</button>
          <span aria-live="polite">صفحه {toPersianDigits(page)} از {toPersianDigits(pageTotalPages)}</span>
          <button type="button" disabled={page >= pageTotalPages || isPageLoading} onClick={() => setPage((value) => Math.min(pageTotalPages, value + 1))}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-crm-g200 px-3 font-bold disabled:opacity-40">بعدی <ChevronLeft size={15}/></button>
        </div>
      </footer>

      {/* Create Inquiry Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-crm-g900/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-crm-g200 w-full max-w-2xl overflow-hidden shadow-xl my-6">
            <div className="px-5 py-3.5 bg-[#2E2F33] text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">ثبت استعلام جدید (چندکاناله و چندکالایی)</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-crm-g300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-5 space-y-3.5 text-xs max-h-[82vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-crm-g700 mb-1">کانال ورود</label>
                  <select
                    value={channel}
                    onChange={(e) => setChannel(e.target.value)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
                  >
                    {Object.entries(CHANNEL_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-crm-g700 mb-1">اولویت</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as any)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
                  >
                    <option value="low">عادی / کم</option>
                    <option value="normal">معمولی</option>
                    <option value="high">بالا</option>
                    <option value="urgent">فوری</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-crm-g700 mb-1">
                  انتخاب از مشتریان موجود (اختیاری — محاسبه خودکار قیمت گرید مشتری)
                </label>
                <select
                  value={contactId}
                  onChange={(e) => handleSelectContact(e.target.value)}
                  className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
                >
                  <option value="">-- مشتری جدید / ثبت مستقیم --</option>
                  {bootstrap.contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.companyName ? `(${c.companyName})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-crm-g700 mb-1">نام مشتری *</label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
                    required
                  />
                </div>
                <div>
                  <label className="block font-semibold text-crm-g700 mb-1">شرکت / کارخانه</label>
                  <input
                    type="text"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-crm-g700 mb-1">تلفن / موبایل</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-lg text-left font-mono"
                  />
                </div>
              </div>

              {/* Multi-item live catalog selector */}
              <div className="p-3.5 bg-crm-g50 border border-crm-g200 rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-crm-g800 flex items-center gap-1.5">
                    <Package className="w-4 h-4 text-crm-brand-hover" />
                    <span>اقلام درخواستی استعلام (انتخاب زنده از کاتالوگ یا ثبت دستی)</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddManualRow}
                    className="px-2.5 py-1 bg-white hover:bg-crm-g100 border border-crm-g300 rounded-lg font-bold text-crm-g700 cursor-pointer"
                  >
                    + افزودن ردیف دستی
                  </button>
                </div>

                {/* Live Catalog Search Bar */}
                {catalogItems.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-crm-g400 absolute right-2.5 top-2.5" />
                      <input
                        type="text"
                        value={catalogSearch}
                        onChange={(e) => setCatalogSearch(e.target.value)}
                        placeholder="جستجوی سریع در کاتالوگ کالاها (نام قطعه، کد فنی SKU، دسته‌بندی)..."
                        className="w-full pr-8 pl-3 py-1.5 border border-crm-brand-line rounded-lg bg-white focus:outline-none focus:border-crm-brand-hover"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pt-0.5">
                      {filteredCatalog.map((cat: any) => {
                        const unitPrice = resolveCatalogPrice(cat);
                        return (
                          <button
                            key={cat.id || cat.sku}
                            type="button"
                            onClick={() => handleAddCatalogItem(cat)}
                            className="px-2.5 py-1 bg-white hover:bg-crm-brand-soft border border-crm-g200 hover:border-crm-brand rounded-lg text-[11px] flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <span className="font-bold text-crm-g800">{cat.title}</span>
                            {cat.sku && (
                              <span className="font-mono text-[10px] text-crm-g500">[{cat.sku}]</span>
                            )}
                            <span className="text-crm-brand-hover font-semibold">
                              {formatPersianNumber(unitPrice)} تومان
                            </span>
                            {typeof cat.stockQuantity === 'number' && (
                              <span className="text-[10px] text-crm-g400">
                                (موجودی: {toPersianDigits(cat.stockQuantity)})
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Rows Table */}
                <div className="space-y-2">
                  {inquiryItems.map((row, idx) => (
                    <div
                      key={row.id}
                      className="grid grid-cols-12 gap-1.5 items-center bg-white p-2 rounded-lg border border-crm-g200"
                    >
                      <div className="col-span-12 sm:col-span-4">
                        <input
                          type="text"
                          placeholder={`عنوان کالا / قطعه (ردیف ${toPersianDigits(idx + 1)})`}
                          value={row.title}
                          onChange={(e) => handleUpdateRow(row.id, { title: e.target.value })}
                          className="w-full px-2 py-1.5 border border-crm-g300 rounded"
                        />
                      </div>
                      <div className="col-span-4 sm:col-span-2">
                        <input
                          type="text"
                          placeholder="کد فنی / SKU"
                          value={row.sku}
                          onChange={(e) => handleUpdateRow(row.id, { sku: e.target.value })}
                          className="w-full px-2 py-1.5 border border-crm-g300 rounded font-mono text-[11px]"
                        />
                      </div>
                      <div className="col-span-4 sm:col-span-2">
                        <input
                          type="number"
                          min={1}
                          placeholder="تعداد"
                          value={row.quantity}
                          onChange={(e) => handleUpdateRow(row.id, { quantity: Number(e.target.value) })}
                          className="w-full px-2 py-1.5 border border-crm-g300 rounded tabular-nums"
                        />
                      </div>
                      <div className="col-span-4 sm:col-span-3">
                        <input
                          type="number"
                          min={0}
                          placeholder="قیمت واحد (تومان)"
                          value={row.unitPrice}
                          onChange={(e) =>
                            handleUpdateRow(row.id, {
                              unitPrice: Number(e.target.value),
                              priceSource: 'manual',
                            })
                          }
                          className="w-full px-2 py-1.5 border border-crm-g300 rounded tabular-nums"
                        />
                      </div>
                      <div className="col-span-12 sm:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(row.id)}
                          className="p-1.5 text-crm-danger hover:bg-crm-danger-soft rounded cursor-pointer"
                          title="حذف ردیف"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between pt-1 text-[11px] text-crm-g600">
                  <span>
                    تعداد اقلام با عنوان معتبر:{' '}
                    <strong>{toPersianDigits(inquiryItems.filter((r) => r.title.trim()).length)}</strong> ردیف
                  </span>
                  <span>
                    جمع برآوردی استعلام:{' '}
                    <strong className="text-crm-brand-hover">{formatPersianNumber(inquiryDraftTotal)} تومان</strong>
                  </span>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-crm-g700 mb-1">مسئول پیگیری</label>
                <select
                  value={assignedExpert}
                  onChange={(e) => setAssignedExpert(e.target.value)}
                  className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
                >
                  <option value="">ارجاع خودکار / بدون انتخاب</option>
                  {staffOptions.map((u) => (
                    <option key={u.id} value={u.fullName}>
                      {u.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-crm-g700 mb-1">شرح درخواست</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
                  placeholder="مشخصات فنی، برند درخواستی، زمان تحویل مورد انتظار..."
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-crm-g100">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 border border-crm-g300 rounded-lg text-crm-g700 cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 bg-[#E56B1E] hover:bg-[#CC5C15] text-white font-bold rounded-lg cursor-pointer"
                >
                  {saving ? 'در حال ثبت...' : 'ثبت استعلام'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
