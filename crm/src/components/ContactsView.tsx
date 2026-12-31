import { useState, useMemo, useRef, ChangeEvent, FormEvent, type ReactNode } from 'react';
import {
  Building2,
  Building,
  Smile,
  Search,
  ChevronRight,
  ChevronLeft,
  X,
  Phone,
  Plus,
  Trash2,
  FileSpreadsheet,
  Upload,
  Download,
  Globe,
  CreditCard,
  Layers,
  Star,
  Check,
  Loader2,
  SlidersHorizontal,
  ExternalLink,
} from 'lucide-react';
import {
  ContactItem,
  CustomerEvent,
  Deal,
  FinalInvoiceItem,
  PaymentMethodType,
  PriceList,
  ProformaItem,
} from '../types';
import { crmApi } from '../services/crmApi';
import {
  downloadSampleContactsTemplate,
  exportContactsToExcel,
  parseExcelOrCsvFile,
  ParsedExcelWorkbook,
} from '../utils/excel';
import { formatIRR, toPersianDigits } from '../utils/persian';
import CustomerDetailDrawer from './CustomerDetailDrawer';
import DuplicateContactsModal from './DuplicateContactsModal';

const PERSIAN_ALPHABET = [
  'همه',
  'الف',
  'ب',
  'پ',
  'ت',
  'ث',
  'ج',
  'چ',
  'ح',
  'خ',
  'د',
  'ذ',
  'ر',
  'ز',
  'ژ',
  'س',
  'ش',
  'ص',
  'ض',
  'ط',
  'ظ',
  'ع',
  'غ',
  'ف',
  'ق',
  'ک',
  'گ',
  'ل',
  'م',
  'ن',
  'و',
  'ه',
  'ی',
];

interface ContactsViewProps {
  pageToolbar?: ReactNode;
  contacts: ContactItem[];
  serverPage?: boolean;
  totalCount?: number;
  priceLists: PriceList[];
  deals: Deal[];
  proformas?: ProformaItem[];
  finalInvoices?: FinalInvoiceItem[];
  customerEvents?: CustomerEvent[];
  onRefreshBootstrap: () => Promise<void>;
  onOpenDeal?: (deal: Deal) => void;
  onOpenContactDossier?: (contactId: string) => void;
  onShowToast: (msg: string, type?: 'success' | 'error') => void;
  onBackToDeals?: () => void;
}

export default function ContactsView({
  pageToolbar,
  contacts,
  serverPage = false,
  totalCount,
  priceLists,
  deals,
  proformas = [],
  finalInvoices = [],
  customerEvents = [],
  onRefreshBootstrap,
  onOpenDeal,
  onOpenContactDossier,
  onShowToast,
}: ContactsViewProps) {
  const [entityFilter, setEntityFilter] = useState<'all' | 'person' | 'company'>('all');
  const [gradeFilter, setGradeFilter] = useState<string>('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | PaymentMethodType>('all');
  const [portalFilter, setPortalFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [starredOnly, setStarredOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLetter, setSelectedLetter] = useState('همه');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 15;

  // Selection for real bulk updates
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkPriceListId, setBulkPriceListId] = useState('');
  const [bulkPaymentMode, setBulkPaymentMode] = useState('');
  const [bulkEnablePortal, setBulkEnablePortal] = useState(false);
  const [isBulkSaving, setIsBulkSaving] = useState(false);
  const [showDuplicatesModal, setShowDuplicatesModal] = useState(false);

  // Active 360° Customer Drawer
  const [activeContactId, setActiveContactId] = useState<string | null>(null);
  const [provisioningId, setProvisioningId] = useState<string | null>(null);

  // Create Contact Modal
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<'person' | 'company'>('person');
  const [newCompany, setNewCompany] = useState('');
  const [newMobile, setNewMobile] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newCustomerCode, setNewCustomerCode] = useState('');
  const [newAccountingCode, setNewAccountingCode] = useState('');
  const [newCity, setNewCity] = useState('تهران');
  const [newFieldOfActivity, setNewFieldOfActivity] = useState('');
  const [newPriceListId, setNewPriceListId] = useState<string | undefined>(priceLists[0]?.id);
  const [newAllowedMethods, setNewAllowedMethods] = useState<PaymentMethodType[]>([]);
  const [newCreditLimit, setNewCreditLimit] = useState('');
  const [newCheckLimit, setNewCheckLimit] = useState('');
  const [newOpenPortalImmediately, setNewOpenPortalImmediately] = useState(false);
  const [isCreating, setIsCreating] = useState(false);

  // Real Excel Import Modal for Customers
  const [isExcelImportOpen, setIsExcelImportOpen] = useState(false);
  const [parsedWorkbook, setParsedWorkbook] = useState<ParsedExcelWorkbook | null>(null);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [columnMap, setColumnMap] = useState<Record<string, string>>({});
  const [duplicateStrategy, setDuplicateStrategy] = useState<'merge' | 'duplicate'>('merge');
  const [importDefaultListId, setImportDefaultListId] = useState(
    priceLists.find((p) => p.isDefault)?.id || priceLists[0]?.id
  );
  const [isImporting, setIsImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const priceListMap = useMemo(
    () => new Map(priceLists.map((pl) => [pl.id, pl])),
    [priceLists]
  );

  const activeContact = useMemo(
    () => contacts.find((c) => c.id === activeContactId) || null,
    [contacts, activeContactId]
  );

  const filteredContacts = useMemo(() => {
    if (serverPage) return contacts;
    return contacts.filter((c) => {
      if (entityFilter === 'person' && c.type !== 'person') return false;
      if (entityFilter === 'company' && c.type !== 'company') return false;
      if (starredOnly && !c.isStarred) return false;
      if (gradeFilter !== 'all' && c.priceListId !== gradeFilter) return false;
      if (
        paymentFilter !== 'all' &&
        !(c.paymentProfile?.allowedMethods || []).includes(paymentFilter)
      ) {
        return false;
      }
      if (portalFilter === 'active' && !c.portalAccount?.enabled) return false;
      if (portalFilter === 'inactive' && c.portalAccount?.enabled) return false;

      if (selectedLetter !== 'همه') {
        const firstChar = c.name.trim().charAt(0);
        if (selectedLetter === 'الف') {
          if (!['ا', 'آ', 'أ', 'إ'].includes(firstChar)) return false;
        } else if (firstChar !== selectedLetter) {
          return false;
        }
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const hit =
          c.name.toLowerCase().includes(q) ||
          (c.companyName && c.companyName.toLowerCase().includes(q)) ||
          (c.mobile && c.mobile.toLowerCase().includes(q)) ||
          (c.customerCode && c.customerCode.toLowerCase().includes(q)) ||
          (c.accountingCode && c.accountingCode.toLowerCase().includes(q)) ||
          (c.city && c.city.toLowerCase().includes(q));
        if (!hit) return false;
      }

      return true;
    });
  }, [
    contacts,
    serverPage,
    entityFilter,
    starredOnly,
    gradeFilter,
    paymentFilter,
    portalFilter,
    selectedLetter,
    searchQuery,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredContacts.length / itemsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedContacts = serverPage ? filteredContacts : filteredContacts.slice(
    (safePage - 1) * itemsPerPage,
    safePage * itemsPerPage
  );

  const realCounts = useMemo(
    () => ({
      all: serverPage && totalCount !== undefined ? totalCount : contacts.length,
      persons: contacts.filter((c) => c.type === 'person').length,
      companies: contacts.filter((c) => c.type === 'company').length,
      activePortals: contacts.filter((c) => c.portalAccount?.enabled).length,
      creditEnabled: contacts.filter((c) =>
        c.paymentProfile?.allowedMethods?.includes('credit')
      ).length,
    }),
    [contacts, serverPage, totalCount]
  );

  const hasActiveFilters =
    entityFilter !== 'all' ||
    gradeFilter !== 'all' ||
    paymentFilter !== 'all' ||
    portalFilter !== 'all' ||
    starredOnly ||
    selectedLetter !== 'همه' ||
    searchQuery.trim() !== '';

  const resetFilters = () => {
    setEntityFilter('all');
    setGradeFilter('all');
    setPaymentFilter('all');
    setPortalFilter('all');
    setStarredOnly(false);
    setSelectedLetter('همه');
    setSearchQuery('');
    setCurrentPage(1);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectPage = () => {
    const pageIds = paginatedContacts.map((c) => c.id);
    const allSelected = pageIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const handleQuickProvisionPortal = async (contact: ContactItem) => {
    setProvisioningId(contact.id);
    try {
      await crmApi.provisionCustomerPortal(contact.id, 'activate');
      await onRefreshBootstrap();
      onShowToast(
        `پنل سایت sanatpish.com برای «${contact.name}» فعال شد.`
      );
    } catch (err: any) {
      onShowToast(err.message || 'خطا در فعال‌سازی پنل سایت');
    } finally {
      setProvisioningId(null);
    }
  };

  const handleToggleStar = async (contact: ContactItem) => {
    try {
      await crmApi.updateContact(contact.id, { isStarred: !contact.isStarred });
      await onRefreshBootstrap();
    } catch {
      //
    }
  };

  const handleBulkApply = async () => {
    if (selectedIds.length === 0) return;
    setIsBulkSaving(true);
    try {
      const allowedMethods: PaymentMethodType[] | undefined =
        bulkPaymentMode === 'cash'
          ? ['cash']
          : bulkPaymentMode === 'cash_credit'
          ? ['cash', 'credit']
          : bulkPaymentMode === 'cash_check'
          ? ['cash', 'check']
          : bulkPaymentMode === 'all_three'
          ? ['cash', 'credit', 'check']
          : undefined;

      const res = await crmApi.bulkUpdateContacts({
        ids: selectedIds,
        priceListId: bulkPriceListId || undefined,
        allowedMethods,
        enablePortal: bulkEnablePortal || undefined,
      });
      await onRefreshBootstrap();
      setSelectedIds([]);
      setBulkPriceListId('');
      setBulkPaymentMode('');
      setBulkEnablePortal(false);
      onShowToast(`تغییرات گروهی روی ${toPersianDigits(res.updatedCount)} مشتری اعمال شد.`);
    } catch (err: any) {
      onShowToast(err.message || 'خطا در ویرایش گروهی');
    } finally {
      setIsBulkSaving(false);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    if (!window.confirm('آیا از حذف/آرشیو مخاطبان انتخاب‌شده اطمینان دارید؟')) return;
    try {
      const res = await crmApi.bulkDeleteContacts(selectedIds);
      await onRefreshBootstrap();
      setSelectedIds([]);
      onShowToast(`${toPersianDigits(res.deletedCount)} مشتری حذف شد.`);
    } catch (err: any) {
      onShowToast(err.message || 'خطا در حذف گروهی');
    }
  };

  const handleCreateContact = async (e: FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      onShowToast('نام مشتری یا شرکت الزامی است.');
      return;
    }
    setIsCreating(true);
    try {
      const methods: PaymentMethodType[] = newAllowedMethods;
      await crmApi.createContact({
        name: newName.trim(),
        type: newType,
        companyName: newCompany.trim() || undefined,
        mobile: newMobile.trim() || undefined,
        phone: newPhone.trim() || undefined,
        customerCode: newCustomerCode.trim() || undefined,
        accountingCode: newAccountingCode.trim() || undefined,
        city: newCity.trim() || undefined,
        fieldOfActivity: newFieldOfActivity.trim() || undefined,
        priceListId: newPriceListId,
        paymentProfile: {
          allowedMethods: methods,
          defaultMethod: methods[0] || 'cash',
          cashDiscountPercent: 0,
          creditLimit: Number(newCreditLimit) || 0,
          creditUsed: 0,
          creditTermDays: methods.includes('credit') ? 30 : 0,
          checkLimit: Number(newCheckLimit) || 0,
          checkMaxDays: methods.includes('check') ? 45 : 0,
          activeChecksCount: 0,
          activeChecksAmount: 0,
        },
        portalAccount: {
          enabled: newOpenPortalImmediately,
          siteUrl: 'https://sanatpish.com/panel',
          username: newMobile.trim(),
          status: newOpenPortalImmediately ? 'active' : 'not_created',
        },
      });
      await onRefreshBootstrap();
      setIsAddModalOpen(false);
      setNewName('');
      setNewCompany('');
      setNewMobile('');
      setNewPhone('');
      setNewCustomerCode('');
      setNewAccountingCode('');
      setNewCreditLimit('');
      setNewCheckLimit('');
      setNewAllowedMethods([]);
      setNewOpenPortalImmediately(false);
      onShowToast('مشتری جدید ثبت شد؛ روش پرداخت فقط در صورت ثبت صریح ذخیره می‌شود.');
    } catch (err: any) {
      onShowToast(err.message || 'خطا در ایجاد مشتری');
    } finally {
      setIsCreating(false);
    }
  };

  // Real Customer Excel Upload & Mapping
  const handleExcelFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const wb = await parseExcelOrCsvFile(file);
      if (wb.sheets.length === 0 || wb.sheets[0].headers.length === 0) {
        onShowToast('فایل اکسل خالی است.');
        return;
      }
      setParsedWorkbook(wb);
      setActiveSheetIdx(0);
      autoMapCustomerHeaders(wb.sheets[0].headers);
      onShowToast(
        `فایل «${file.name}» با ${toPersianDigits(wb.sheets[0].rows.length)} مشتری خوانده شد.`
      );
    } catch {
      onShowToast('خطا در خواندن فایل اکسل.');
    }
  };

  const autoMapCustomerHeaders = (headers: string[]) => {
    const map: Record<string, string> = {};
    headers.forEach((h) => {
      const low = h.toLowerCase();
      if (low.includes('نام شرکت') || low.includes('شرکت') || low.includes('company')) map.companyName = h;
      else if (low.includes('نام') || low.includes('name')) map.name = h;
      else if (low.includes('موبایل') || low.includes('همراه') || low.includes('mobile')) map.mobile = h;
      else if (low.includes('تلفن') || low.includes('phone')) map.phone = h;
      else if (low.includes('ایمیل') || low.includes('email')) map.email = h;
      else if (low.includes('تفضیلی') || low.includes('حسابداری')) map.accountingCode = h;
      else if (low.includes('کد مشتری') || low.includes('code')) map.customerCode = h;
      else if (low.includes('شهر') || low.includes('استان') || low.includes('city')) map.city = h;
      else if (low.includes('زمینه') || low.includes('فعالیت')) map.fieldOfActivity = h;
      else if (low.includes('گرید') || low.includes('لیست قیمت') || low.includes('grade')) map.grade = h;
      else if (low.includes('پرداخت') || low.includes('نقد') || low.includes('payment')) map.paymentMethods = h;
      else if (low.includes('سقف اعتبار') || low.includes('credit')) map.creditLimit = h;
      else if (low.includes('سقف چک') || low.includes('check')) map.checkLimit = h;
    });
    setColumnMap(map);
  };

  const activeSheet = parsedWorkbook?.sheets[activeSheetIdx] || null;

  const handleConfirmCustomerImport = async () => {
    if (!activeSheet || !parsedWorkbook) return;
    if (!columnMap.name) {
      onShowToast('لطفاً ستون «نام مشتری» را انتخاب کنید.');
      return;
    }
    setIsImporting(true);
    try {
      const headerIdx = new Map<string, number>(activeSheet.headers.map((h, i) => [h, i]));
      const getVal = (row: string[], key: string) => {
        const col = columnMap[key];
        if (!col) return undefined;
        const idx = headerIdx.get(col);
        return idx !== undefined ? row[idx] : undefined;
      };

      const rows = activeSheet.rows.map((r) => ({
        name: getVal(r, 'name'),
        companyName: getVal(r, 'companyName'),
        mobile: getVal(r, 'mobile'),
        phone: getVal(r, 'phone'),
        email: getVal(r, 'email'),
        customerCode: getVal(r, 'customerCode'),
        accountingCode: getVal(r, 'accountingCode'),
        city: getVal(r, 'city'),
        fieldOfActivity: getVal(r, 'fieldOfActivity'),
        grade: getVal(r, 'grade'),
        paymentMethods: getVal(r, 'paymentMethods'),
        creditLimit: getVal(r, 'creditLimit'),
        checkLimit: getVal(r, 'checkLimit'),
      }));

      const res = await crmApi.importContacts({
        rows,
        duplicateStrategy,
        fileName: parsedWorkbook.fileName,
        defaultPriceListId: importDefaultListId,
      });

      await onRefreshBootstrap();
      setIsExcelImportOpen(false);
      setParsedWorkbook(null);
      onShowToast(
        `ایمپورت اکسل مشتریان انجام شد: ${toPersianDigits(res.createdCount)} جدید، ${toPersianDigits(
          res.updatedCount
        )} ادغام/به‌روزرسانی.`
      );
    } catch (err: any) {
      onShowToast(err.message || 'خطا در ایمپورت مشتریان');
    } finally {
      setIsImporting(false);
    }
  };

  const handleExportExcel = async () => {
    exportContactsToExcel(filteredContacts, priceLists);
    await crmApi
      .logExport('contacts', filteredContacts.length, 'خروجی_مشتریان_صنعت_پیش.xlsx')
      .catch(() => {});
    onShowToast(`فایل اکسل ${toPersianDigits(filteredContacts.length)} مشتری دانلود شد.`);
  };

  return (
    <div className="crm-contacts-v2 flex-1 flex flex-col md:flex-row bg-crm-canvas text-crm-g800 text-xs min-w-0" dir="rtl">
      {/* ==================== RIGHT FILTER SIDEBAR ==================== */}
      {!serverPage && <aside className="w-full md:w-56 bg-white border-l border-crm-g200 flex flex-col shrink-0 overflow-y-auto">
        <div className="p-3 border-b border-crm-g200 space-y-2">
          <button
            type="button"
            onClick={() => setIsAddModalOpen(true)}
            className="w-full py-2 bg-[#2F7D57] hover:bg-[#2F7D57] text-white rounded-md text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>افزودن مشتری / شرکت</span>
          </button>

          <button
            type="button"
            onClick={() => setIsExcelImportOpen(true)}
            className="w-full py-1.5 bg-white border border-[#E56B1E] text-[#E56B1E] hover:bg-crm-brand-soft rounded-md text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>ایمپورت اکسل مشتریان</span>
          </button>
        </div>

        <div className="p-3 space-y-4">
          {/* Grade Filter */}
          <div className="space-y-1.5">
            <div className="font-bold text-crm-g800 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#E56B1E]" />
              <span>گرید لیست قیمت</span>
            </div>
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  setGradeFilter('all');
                  setCurrentPage(1);
                }}
                className={`w-full text-right px-2.5 py-1.5 rounded flex items-center justify-between cursor-pointer ${
                  gradeFilter === 'all'
                    ? 'bg-crm-brand-soft text-[#CC5C15] font-bold'
                    : 'text-crm-g600 hover:bg-crm-g50'
                }`}
              >
                <span>همه گریدها</span>
                <span className="font-mono tabular-nums text-[11px]">
                  {toPersianDigits(contacts.length)}
                </span>
              </button>
              {priceLists.map((pl) => {
                const count = contacts.filter((c) => c.priceListId === pl.id).length;
                return (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => {
                      setGradeFilter(pl.id);
                      setCurrentPage(1);
                    }}
                    className={`w-full text-right px-2.5 py-1.5 rounded flex items-center justify-between cursor-pointer ${
                      gradeFilter === pl.id
                        ? 'bg-crm-brand-soft text-[#CC5C15] font-bold'
                        : 'text-crm-g600 hover:bg-crm-g50'
                    }`}
                  >
                    <span>گرید {pl.code}</span>
                    <span className="font-mono tabular-nums text-[11px]">
                      {toPersianDigits(count)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Payment Method Filter */}
          <div className="space-y-1.5 pt-3 border-t border-crm-g100">
            <div className="font-bold text-crm-g800 flex items-center gap-1.5">
              <CreditCard className="w-3.5 h-3.5 text-[#E56B1E]" />
              <span>روش همکاری مالی</span>
            </div>
            <div className="space-y-0.5">
              {[
                { id: 'all', label: 'همه روش‌ها' },
                { id: 'cash', label: 'نقدی' },
                { id: 'credit', label: 'اعتباری (مدت‌دار)' },
                { id: 'check', label: 'چکی (صیادی)' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setPaymentFilter(opt.id as any);
                    setCurrentPage(1);
                  }}
                  className={`w-full text-right px-2.5 py-1.5 rounded cursor-pointer ${
                    paymentFilter === opt.id
                      ? 'bg-crm-brand-soft text-[#CC5C15] font-bold'
                      : 'text-crm-g600 hover:bg-crm-g50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Portal Status Filter */}
          <div className="space-y-1.5 pt-3 border-t border-crm-g100">
            <div className="font-bold text-crm-g800 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-[#E56B1E]" />
              <span>پنل سایت sanatpish.com</span>
            </div>
            <div className="space-y-0.5">
              {[
                { id: 'all', label: `همه (${toPersianDigits(realCounts.all)})` },
                { id: 'active', label: `پنل فعال (${toPersianDigits(realCounts.activePortals)})` },
                {
                  id: 'inactive',
                  label: `بدون پنل (${toPersianDigits(realCounts.all - realCounts.activePortals)})`,
                },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setPortalFilter(opt.id as any);
                    setCurrentPage(1);
                  }}
                  className={`w-full text-right px-2.5 py-1.5 rounded cursor-pointer ${
                    portalFilter === opt.id
                      ? 'bg-crm-brand-soft text-[#CC5C15] font-bold'
                      : 'text-crm-g600 hover:bg-crm-g50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Starred Toggle */}
          <div className="pt-3 border-t border-crm-g100">
            <button
              type="button"
              onClick={() => setStarredOnly((v) => !v)}
              className={`w-full text-right px-2.5 py-1.5 rounded flex items-center gap-2 cursor-pointer ${
                starredOnly
                  ? 'bg-crm-warning-soft text-crm-warning font-bold'
                  : 'text-crm-g600 hover:bg-crm-g50'
              }`}
            >
              <Star className={`w-3.5 h-3.5 ${starredOnly ? 'fill-crm-warning text-crm-warning' : ''}`} />
              <span>فقط مشتریان نشانه‌دار</span>
            </button>
          </div>
        </div>
      </aside>}

      {/* ==================== MAIN CONTACTS WORKSPACE ==================== */}
      <div className="flex-1 flex flex-col min-w-0">
        {serverPage && <div className="crm-contact-heading">
          <div><h1 className="crm-page-title">کارپوشه مشتریان</h1><p className="crm-page-description">پرونده، اسناد فروش و اطلاعات ارتباطی</p></div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="crm-secondary-action" onClick={() => setIsExcelImportOpen(true)}><Upload size={17} /> ورود اکسل</button>
            <button type="button" className="crm-primary-action" onClick={() => setIsAddModalOpen(true)}><Plus size={18} /> مشتری جدید</button>
          </div>
        </div>}
        {serverPage && pageToolbar}
        {/* Top Sub-Toolbar */}
        <div className="bg-white border-b border-crm-g200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
          {!serverPage && <div className="flex flex-wrap items-center gap-3">
            {/* Real Counts & Entity Switcher */}
            <div className="flex items-center border border-crm-g300 rounded-md overflow-hidden divide-x divide-x-reverse divide-crm-g200 bg-white">
              <button
                type="button"
                onClick={() => setEntityFilter('all')}
                className={`px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                  entityFilter === 'all'
                    ? 'bg-crm-g100 text-crm-g900'
                    : 'text-crm-g600 hover:bg-crm-g50'
                }`}
              >
                <Building className="w-3.5 h-3.5" />
                <span>همه ({toPersianDigits(realCounts.all)})</span>
              </button>
              <button
                type="button"
                onClick={() => setEntityFilter('person')}
                className={`px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                  entityFilter === 'person'
                    ? 'bg-crm-g100 text-crm-g900'
                    : 'text-crm-g600 hover:bg-crm-g50'
                }`}
              >
                <Smile className="w-3.5 h-3.5" />
                <span>اشخاص ({toPersianDigits(realCounts.persons)})</span>
              </button>
              <button
                type="button"
                onClick={() => setEntityFilter('company')}
                className={`px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                  entityFilter === 'company'
                    ? 'bg-crm-g100 text-crm-g900'
                    : 'text-crm-g600 hover:bg-crm-g50'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>شرکت‌ها ({toPersianDigits(realCounts.companies)})</span>
              </button>
            </div>

            {/* Search */}
            <div className="relative w-64">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="جستجو نام، شرکت، موبایل، کد مشتری..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-crm-g50 border border-crm-g300 rounded-md focus:bg-white focus:outline-none focus:border-[#E56B1E]"
              />
              <Search className="w-3.5 h-3.5 text-crm-g400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="px-2.5 py-1.5 bg-crm-danger-soft text-crm-danger border border-crm-danger-soft hover:bg-crm-danger-soft rounded-md text-xs font-semibold cursor-pointer"
              >
                حذف فیلترها
              </button>
            )}
          </div>}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowDuplicatesModal(true)}
              className="px-3 py-1.5 bg-crm-warning-soft border border-crm-warning-soft hover:bg-crm-warning-soft text-crm-warning rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              {serverPage ? 'بررسی تکراری‌های همین صفحه' : 'تشخیص و ادغام تکراری‌ها'}
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              className="px-3 py-1.5 bg-white border border-crm-g300 hover:bg-crm-g50 text-crm-g700 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-crm-g500" />
              <span>خروجی اکسل</span>
            </button>

            {/* Real Pagination */}
            <div className={`flex items-center gap-1 text-crm-g600 text-xs px-2 py-1 bg-white border border-crm-g200 rounded-md tabular-nums ${serverPage ? 'hidden' : ''}`}>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="hover:text-crm-g900 disabled:opacity-40 p-0.5 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <span className="px-1 font-mono">
                {toPersianDigits(safePage)} از {toPersianDigits(totalPages)}
              </span>
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="hover:text-crm-g900 disabled:opacity-40 p-0.5 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Bulk Action Bar (Shown when rows selected) */}
        {selectedIds.length > 0 && (
          <div className="bg-[#2E2F33] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2 font-semibold">
              <span>{toPersianDigits(selectedIds.length)} مشتری انتخاب شده</span>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="text-crm-g300 hover:text-white underline text-[11px] cursor-pointer"
              >
                لغو انتخاب
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={bulkPriceListId}
                onChange={(e) => setBulkPriceListId(e.target.value)}
                className="bg-crm-g800 border border-crm-g600 text-white rounded px-2.5 py-1 text-xs"
              >
                <option value="">تغییر گرید لیست قیمت...</option>
                {priceLists.map((pl) => (
                  <option key={pl.id} value={pl.id}>
                    تخصیص گرید {pl.code}
                  </option>
                ))}
              </select>

              <select
                value={bulkPaymentMode}
                onChange={(e) => setBulkPaymentMode(e.target.value)}
                className="bg-crm-g800 border border-crm-g600 text-white rounded px-2.5 py-1 text-xs"
              >
                <option value="">تغییر روش پرداخت...</option>
                <option value="cash">فقط نقدی</option>
                <option value="cash_credit">نقدی + اعتباری</option>
                <option value="cash_check">نقدی + چکی</option>
                <option value="all_three">نقدی + اعتباری + چکی</option>
              </select>

              <label className="flex items-center gap-1.5 text-xs bg-crm-g800 border border-crm-g600 rounded px-2.5 py-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bulkEnablePortal}
                  onChange={(e) => setBulkEnablePortal(e.target.checked)}
                  className="accent-crm-brand"
                />
                <span>فعال‌سازی پنل سایت</span>
              </label>

              <button
                type="button"
                disabled={isBulkSaving}
                onClick={handleBulkApply}
                className="px-3.5 py-1 bg-[#2F7D57] hover:bg-[#2F7D57] text-white rounded font-semibold cursor-pointer flex items-center gap-1"
              >
                {isBulkSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>اعمال گروهی</span>
              </button>

              <button
                type="button"
                onClick={handleBulkDelete}
                className="px-2.5 py-1 bg-crm-danger hover:bg-crm-danger text-white rounded font-semibold cursor-pointer flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>حذف</span>
              </button>
            </div>
          </div>
        )}

        {/* Alphabet Filter Strip */}
        {!serverPage && <div className="bg-white border-b border-crm-g200 px-3 py-1.5 flex items-center gap-0.5 overflow-x-auto shrink-0">
          {PERSIAN_ALPHABET.map((letter) => (
            <button
              key={letter}
              type="button"
              onClick={() => {
                setSelectedLetter(letter);
                setCurrentPage(1);
              }}
              className={`px-2 py-0.5 rounded text-[11px] transition-colors cursor-pointer whitespace-nowrap ${
                selectedLetter === letter
                  ? 'bg-[#E56B1E] text-white font-bold'
                  : 'text-crm-g600 hover:bg-crm-g100'
              }`}
            >
              {letter}
            </button>
          ))}
        </div>}

        {/* Main Data Table */}
        <div className="flex-1 overflow-auto p-3 sm:p-4">
          <div className="bg-white border border-crm-g200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-crm-line flex items-center justify-between text-[13px]">
              <strong>{toPersianDigits(filteredContacts.length)} مشتری در این صفحه</strong>
              <span className="text-crm-ink-muted">{selectedIds.length > 0 ? toPersianDigits(selectedIds.length) + ' انتخاب شده' : ''}</span>
            </div>
            <div className="md:hidden divide-y divide-crm-line">
              {paginatedContacts.length === 0 && <p className="p-5 text-center text-crm-ink-muted">مشتری در این صفحه یافت نشد.</p>}
              {paginatedContacts.map(contact => <article key={contact.id} className="crm-contact-mobile-card">
                <div className="flex items-start gap-3">
                  <input type="checkbox" checked={selectedIds.includes(contact.id)} onChange={() => toggleSelect(contact.id)} aria-label={`انتخاب ${contact.name}`} className="accent-crm-brand mt-2" />
                  <div className="crm-contact-avatar">{(contact.name || 'م').slice(0,1)}</div>
                  <button type="button" className="flex-1 min-w-0 text-right" onClick={() => onOpenContactDossier ? onOpenContactDossier(contact.id) : setActiveContactId(contact.id)}>
                    <span className="block text-[15px] font-extrabold text-crm-g900 break-words">{contact.name}</span>
                    <span className="block text-[12px] text-crm-g500 mt-1">{contact.companyName || contact.city || (contact.type === 'company' ? 'شرکت' : 'شخص')}</span>
                  </button>
                  <button type="button" onClick={() => void handleToggleStar(contact)} aria-label={contact.isStarred ? 'حذف نشان' : 'نشانه‌گذاری'} className="p-2"><Star size={18} className={contact.isStarred ? 'fill-crm-warning text-crm-warning' : 'text-crm-g400'} /></button>
                </div>
                <div className="flex items-center flex-wrap gap-2 mt-3 text-xs">
                  <span className="crm-contact-chip">{contact.gradeCode || priceListMap.get(contact.priceListId || '')?.code ? 'گرید ' + (contact.gradeCode || priceListMap.get(contact.priceListId || '')?.code) : 'گرید تعیین نشده'}</span>
                  <span className="crm-contact-chip">{contact.portalAccount?.enabled ? 'پنل فعال' : 'بدون پنل فعال'}</span>
                  {(contact.mobile || contact.phone) && <span dir="ltr" className="text-crm-g700">{toPersianDigits(contact.mobile || contact.phone || '')}</span>}
                </div>
                <button type="button" className="crm-contact-open" onClick={() => onOpenContactDossier ? onOpenContactDossier(contact.id) : setActiveContactId(contact.id)}>باز کردن پرونده <ChevronLeft size={16} /></button>
              </article>)}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-right border-collapse text-xs">
                <thead>
                  <tr className="bg-crm-g50/70 border-b border-crm-g200 text-crm-g600 font-bold">
                    <th className="py-2.5 px-3 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={
                          paginatedContacts.length > 0 &&
                          paginatedContacts.every((c) => selectedIds.includes(c.id))
                        }
                        onChange={toggleSelectPage}
                        className="accent-[#E56B1E] cursor-pointer"
                      />
                    </th>
                    <th className="py-2.5 px-3 min-w-[200px]">مشتری و شرکت</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">تماس و کدینگ</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">گرید لیست قیمت</th>
                    <th className="py-2.5 px-3 min-w-[180px]">شرایط پرداخت (نقدی / اعتباری / چکی)</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">پنل سایت sanatpish.com</th>
                    <th className="py-2.5 px-3 text-center whitespace-nowrap">مدیریت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-crm-g100">
                  {paginatedContacts.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-crm-g500 space-y-2">
                        <div>مشتری مطابق فیلتر انتخابی یافت نشد.</div>
                        <button
                          type="button"
                          onClick={() => setIsExcelImportOpen(true)}
                          className="text-[#E56B1E] font-semibold hover:underline cursor-pointer"
                        >
                          ایمپورت مشتریان از فایل اکسل
                        </button>
                      </td>
                    </tr>
                  ) : (
                    paginatedContacts.map((c) => {
                      const pl = c.priceListId ? priceListMap.get(c.priceListId) : undefined;
                      const methods = c.paymentProfile?.allowedMethods || [];
                      const creditRem = Math.max(
                        0,
                        (c.paymentProfile?.creditLimit || 0) - (c.paymentProfile?.creditUsed || 0)
                      );

                      return (
                        <tr
                          key={c.id}
                          className="hover:bg-crm-g50/80 transition-colors"
                        >
                          <td className="py-3 px-3 text-center">
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(c.id)}
                              onChange={() => toggleSelect(c.id)}
                              className="accent-[#E56B1E] cursor-pointer"
                            />
                          </td>

                          {/* Name & Company */}
                          <td className="py-3 px-3">
                            <div className="flex items-start gap-2">
                              <button
                                type="button"
                                onClick={() => handleToggleStar(c)}
                                className="mt-0.5 text-crm-g300 hover:text-crm-warning cursor-pointer"
                                title="نشانه‌گذاری"
                              >
                                <Star
                                  className={`w-3.5 h-3.5 ${
                                    c.isStarred ? 'fill-crm-warning text-crm-warning' : ''
                                  }`}
                                />
                              </button>
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenContactDossier
                                      ? onOpenContactDossier(c.id)
                                      : setActiveContactId(c.id)
                                  }
                                  className="font-bold text-crm-g900 hover:text-[#E56B1E] text-right cursor-pointer"
                                >
                                  {c.name}
                                </button>
                                <div className="text-[11px] text-crm-g500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                                  {c.companyName && <span>{c.companyName}</span>}
                                  {c.companyName && c.city && <span aria-hidden="true">·</span>}
                                  {c.city && <span>{c.city}</span>}
                                  {c.externalId && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-mono text-[10px] text-crm-brand-hover" dir="ltr">
                                        {c.externalId}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Contact & Codes */}
                          <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                            {c.mobile && (
                              <div className="text-crm-g800 flex items-center gap-1" dir="ltr">
                                <span>{toPersianDigits(c.mobile)}</span>
                                <Phone className="w-3 h-3 text-crm-g400" />
                              </div>
                            )}
                            <div className="text-[11px] text-crm-g500 mt-0.5">
                              {c.customerCode || '-'}
                              {c.accountingCode ? ` · تفضیلی: ${c.accountingCode}` : ''}
                            </div>
                          </td>

                          {/* Assigned Grade / Price List */}
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="font-bold text-[#CC5C15]">
                              {pl?.code || c.gradeCode ? 'گرید ' + (pl?.code || c.gradeCode) : 'گرید تعیین نشده'}
                            </div>
                            <div className="text-[11px] text-crm-g500 truncate max-w-[160px]">
                              {pl?.name || 'لیست پایه'}
                            </div>
                          </td>

                          {/* Payment Profile (Cash / Credit / Check) */}
                          <td className="py-3 px-3">
                            <div className="font-semibold text-crm-g800">
                              {methods.length > 0 ? methods
                                .map((m) =>
                                  m === 'cash' ? 'نقدی' : m === 'credit' ? 'اعتباری' : 'چکی'
                                )
                                .join(' · ') : 'روش مجاز پرداخت ثبت نشده'}
                            </div>
                            <div className="text-[11px] text-crm-g500 mt-0.5 font-mono tabular-nums">
                              {methods.length === 0
                                ? 'شرایط مالی هنوز تأیید نشده است'
                                : methods.includes('credit') && (c.paymentProfile?.creditLimit || 0) > 0
                                ? `اعتبار باقیمانده: ${toPersianDigits(formatIRR(creditRem))}`
                                : methods.includes('check') && (c.paymentProfile?.checkLimit || 0) > 0
                                ? `سقف چک: ${toPersianDigits(
                                    formatIRR(c.paymentProfile?.checkLimit || 0)
                                  )}`
                                : 'تسویه نقدی'}
                            </div>
                          </td>

                          {/* Portal Status + One-click Provision */}
                          <td className="py-3 px-3 whitespace-nowrap">
                            {c.portalAccount?.enabled ? (
                              <div className="space-y-0.5">
                                <div className="text-crm-success font-bold flex items-center gap-1">
                                  <Check className="w-3.5 h-3.5" />
                                  <span>پنل فعال</span>
                                </div>
                                <div className="text-[10px] font-mono text-crm-g500" dir="ltr">
                                  {c.portalAccount.portalUserId || c.portalAccount.username}
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={provisioningId === c.id}
                                onClick={() => handleQuickProvisionPortal(c)}
                                className="px-2.5 py-1 bg-white border border-[#E56B1E] text-[#E56B1E] hover:bg-crm-brand-soft rounded text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                              >
                                {provisioningId === c.id ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Globe className="w-3 h-3" />
                                )}
                                <span>افتتاح پنل سایت</span>
                              </button>
                            )}
                          </td>

                          {/* Open Full-Page 360 Dossier */}
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() =>
                                onOpenContactDossier
                                  ? onOpenContactDossier(c.id)
                                  : setActiveContactId(c.id)
                              }
                              className="px-3 py-1.5 bg-crm-g100 hover:bg-[#2E2F33] hover:text-white text-crm-g700 rounded text-[11px] font-semibold transition-colors cursor-pointer inline-flex items-center gap-1"
                            >
                              <SlidersHorizontal className="w-3 h-3" />
                              <span>پرونده ۳۶۰ مشتری</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* ==================== 360 CUSTOMER DETAIL DRAWER ==================== */}
      <CustomerDetailDrawer
        contact={activeContact}
        priceLists={priceLists}
        deals={deals}
        proformas={proformas}
        finalInvoices={finalInvoices}
        customerEvents={customerEvents}
        onClose={() => setActiveContactId(null)}
        onUpdated={onRefreshBootstrap}
        onOpenDeal={onOpenDeal}
        onShowToast={onShowToast}
      />

      {/* ==================== ADD CUSTOMER MODAL ==================== */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-crm-g900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateContact}
            className="bg-white border border-crm-g200 rounded-lg shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden text-right"
          >
            <div className="px-5 py-3.5 border-b border-crm-g200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-crm-g900">
                ثبت سریع مشتری — اطلاعات پایه و جزئیات اختیاری
              </h2>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="text-crm-g400 hover:text-crm-g700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-crm-g700 mb-1">نام و نام خانوادگی *</label>
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="نام مشتری یا نماینده"
                    className="w-full px-3 py-2 border border-crm-g300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-crm-g700 mb-1">نوع مخاطب</label>
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as any)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-md bg-white"
                  >
                    <option value="person">شخص</option>
                    <option value="company">شرکت / سازمان</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-crm-g700 mb-1">نام شرکت / فروشگاه</label>
                  <input
                    type="text"
                    value={newCompany}
                    onChange={(e) => setNewCompany(e.target.value)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-crm-g700 mb-1">شماره موبایل</label>
                  <input
                    type="text"
                    value={newMobile}
                    onChange={(e) => setNewMobile(e.target.value)}
                    placeholder="09120000000"
                    className="w-full px-3 py-2 border border-crm-g300 rounded-md font-mono text-left"
                    dir="ltr"
                  />
                </div>
              </div>

              <details className="rounded-xl border border-crm-g200 bg-crm-g50/70 p-3">
                <summary className="cursor-pointer text-xs font-bold text-crm-g700">جزئیات تکمیلی، شرایط قیمت و دسترسی پنل (اختیاری)</summary>
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-crm-g700 mb-1">کد مشتری</label>
                  <input
                    type="text"
                    value={newCustomerCode}
                    onChange={(e) => setNewCustomerCode(e.target.value)}
                    placeholder="تولید خودکار در صورت خالی بودن"
                    className="w-full px-3 py-2 border border-crm-g300 rounded-md font-mono text-left"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-crm-g700 mb-1">کد تفضیلی حسابداری</label>
                  <input
                    type="text"
                    value={newAccountingCode}
                    onChange={(e) => setNewAccountingCode(e.target.value)}
                    placeholder="مثال: TAF-20200"
                    className="w-full px-3 py-2 border border-crm-g300 rounded-md font-mono text-left"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-crm-g700 mb-1">شهر</label>
                  <input
                    type="text"
                    value={newCity}
                    onChange={(e) => setNewCity(e.target.value)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-crm-g700 mb-1">زمینه فعالیت</label>
                  <input
                    type="text"
                    value={newFieldOfActivity}
                    onChange={(e) => setNewFieldOfActivity(e.target.value)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-md"
                  />
                </div>
              </div>

              {/* Grade & Payment Setup */}
              <div className="pt-3 border-t border-crm-g200 space-y-3">
                <div>
                  <label className="block font-bold text-crm-g800 mb-1">
                    گرید لیست قیمت اختصاصی (A تا E)
                  </label>
                  <select
                    value={newPriceListId}
                    onChange={(e) => setNewPriceListId(e.target.value)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-md bg-white"
                  >
                    {priceLists.map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        گرید {pl.code} — {pl.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-crm-g800 mb-1.5">
                    روش‌های مجاز همکاری مالی
                  </label>
                  <div className="flex flex-wrap items-center gap-3">
                    {(
                      [
                        { id: 'cash', label: 'نقدی' },
                        { id: 'credit', label: 'اعتباری' },
                        { id: 'check', label: 'چکی' },
                      ] as { id: PaymentMethodType; label: string }[]
                    ).map((m) => (
                      <label
                        key={m.id}
                        className="flex items-center gap-2 px-3 py-1.5 border border-crm-g300 rounded-md cursor-pointer bg-crm-g50"
                      >
                        <input
                          type="checkbox"
                          checked={newAllowedMethods.includes(m.id)}
                          onChange={() =>
                            setNewAllowedMethods((prev) =>
                              prev.includes(m.id)
                                ? prev.filter((x) => x !== m.id)
                                : [...prev, m.id]
                            )
                          }
                          className="accent-[#E56B1E]"
                        />
                        <span className="font-semibold">{m.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  {newAllowedMethods.includes('credit') && (
                    <div>
                      <label className="block text-crm-g600 mb-1">سقف اعتبار (ریال)</label>
                      <input
                        type="number"
                        value={newCreditLimit}
                        onChange={(e) => setNewCreditLimit(e.target.value)}
                        placeholder="200000000"
                        className="w-full px-3 py-2 border border-crm-g300 rounded-md font-mono text-left"
                        dir="ltr"
                      />
                    </div>
                  )}
                  {newAllowedMethods.includes('check') && (
                    <div>
                      <label className="block text-crm-g600 mb-1">سقف چک (ریال)</label>
                      <input
                        type="number"
                        value={newCheckLimit}
                        onChange={(e) => setNewCheckLimit(e.target.value)}
                        placeholder="300000000"
                        className="w-full px-3 py-2 border border-crm-g300 rounded-md font-mono text-left"
                        dir="ltr"
                      />
                    </div>
                  )}
                </div>

                <label className="flex items-center gap-2 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newOpenPortalImmediately}
                    onChange={(e) => setNewOpenPortalImmediately(e.target.checked)}
                    className="accent-[#E56B1E] w-4 h-4"
                  />
                  <span className="font-semibold text-crm-g800">
                    بلافاصله پس از ثبت، پنل سایت sanatpish.com را برای این مشتری افتتاح کن
                  </span>
                </label>
              </div>
              </details>
            </div>

            <div className="px-5 py-3 bg-crm-g50 border-t border-crm-g200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="px-4 py-2 bg-white border border-crm-g300 rounded-md text-xs text-crm-g700 cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={isCreating}
                className="px-5 py-2 bg-[#2F7D57] hover:bg-[#2F7D57] disabled:opacity-50 text-white rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                {isCreating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>ذخیره مشتری</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== REAL CUSTOMER EXCEL IMPORT MODAL ==================== */}
      {isExcelImportOpen && (
        <div className="fixed inset-0 z-50 bg-crm-g900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-crm-g200 rounded-lg shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden text-right">
            <div className="px-5 py-3.5 border-b border-crm-g200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-[#2F7D57]" />
                <h2 className="text-sm font-bold text-crm-g900">
                  ایمپورت واقعی مشتریان از فایل اکسل (.xlsx / .csv)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsExcelImportOpen(false)}
                className="text-crm-g400 hover:text-crm-g700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 text-xs">
              <div className="border border-dashed border-crm-g300 rounded-lg p-5 bg-crm-g50 flex flex-col sm:flex-row items-center justify-between gap-4">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleExcelFileSelected}
                  className="hidden"
                />
                <div>
                  <div className="font-bold text-crm-g800">
                    {parsedWorkbook
                      ? `فایل انتخاب‌شده: ${parsedWorkbook.fileName}`
                      : 'فایل اکسل مشتریان خود را انتخاب کنید'}
                  </div>
                  <div className="text-[11px] text-crm-g500 mt-1">
                    پشتیبانی از ستون‌های گرید (A تا E)، روش پرداخت (نقدی، اعتباری، چکی)، سقف اعتبار و کد تفضیلی حسابداری
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={downloadSampleContactsTemplate}
                    className="px-3 py-2 bg-white border border-crm-g300 hover:bg-crm-g50 rounded-md font-medium text-crm-g700 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>دانلود فایل نمونه</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-4 py-2 bg-[#2F7D57] hover:bg-[#2F7D57] text-white rounded-md font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>انتخاب فایل اکسل</span>
                  </button>
                </div>
              </div>

              {activeSheet && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-crm-g50 p-3.5 rounded-lg border border-crm-g200">
                    <div>
                      <label className="block text-[11px] font-semibold text-crm-g700 mb-1">
                        شیت فایل اکسل
                      </label>
                      <select
                        value={activeSheetIdx}
                        onChange={(e) => {
                          const idx = Number(e.target.value);
                          setActiveSheetIdx(idx);
                          if (parsedWorkbook?.sheets[idx]) {
                            autoMapCustomerHeaders(parsedWorkbook.sheets[idx].headers);
                          }
                        }}
                        className="w-full bg-white border border-crm-g300 rounded px-2.5 py-1.5"
                      >
                        {parsedWorkbook?.sheets.map((s, idx) => (
                          <option key={s.name} value={idx}>
                            {s.name} ({toPersianDigits(s.rows.length)} ردیف)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-crm-g700 mb-1">
                        گرید پیش‌فرض (اگر در اکسل خالی بود)
                      </label>
                      <select
                        value={importDefaultListId}
                        onChange={(e) => setImportDefaultListId(e.target.value)}
                        className="w-full bg-white border border-crm-g300 rounded px-2.5 py-1.5"
                      >
                        {priceLists.map((pl) => (
                          <option key={pl.id} value={pl.id}>
                            گرید {pl.code} — {pl.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-crm-g700 mb-1">
                        مدیریت موارد تکراری (موبایل / کد مشتری)
                      </label>
                      <select
                        value={duplicateStrategy}
                        onChange={(e) => setDuplicateStrategy(e.target.value as any)}
                        className="w-full bg-white border border-crm-g300 rounded px-2.5 py-1.5"
                      >
                        <option value="merge">ادغام و به‌روزرسانی مشتری موجود</option>
                        <option value="duplicate">ثبت به عنوان مشتری جدید</option>
                      </select>
                    </div>
                  </div>

                  {/* Column Mapping */}
                  <div className="bg-white border border-crm-g200 rounded-lg p-4 space-y-3">
                    <div className="font-bold text-crm-g800">
                      نگاشت ستون‌های فایل اکسل به فیلدهای پرونده مشتری:
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {[
                        { key: 'name', label: 'نام و نام خانوادگی *' },
                        { key: 'companyName', label: 'نام شرکت' },
                        { key: 'mobile', label: 'شماره موبایل' },
                        { key: 'phone', label: 'تلفن ثابت' },
                        { key: 'customerCode', label: 'کد مشتری' },
                        { key: 'accountingCode', label: 'کد تفضیلی حسابداری' },
                        { key: 'city', label: 'شهر / استان' },
                        { key: 'fieldOfActivity', label: 'زمینه فعالیت' },
                        { key: 'grade', label: 'ستون گرید (A تا E)' },
                        { key: 'paymentMethods', label: 'ستون روش پرداخت (نقدی/اعتباری/چکی)' },
                        { key: 'creditLimit', label: 'ستون سقف اعتبار' },
                        { key: 'checkLimit', label: 'ستون سقف چک' },
                      ].map((f) => (
                        <div key={f.key}>
                          <label className="block text-[11px] text-crm-g700 font-semibold mb-1">
                            {f.label}
                          </label>
                          <select
                            value={columnMap[f.key] || ''}
                            onChange={(e) =>
                              setColumnMap((prev) => ({ ...prev, [f.key]: e.target.value }))
                            }
                            className="w-full bg-white border border-crm-g300 rounded px-2.5 py-1.5"
                          >
                            <option value="">-- بدون اتصال --</option>
                            {activeSheet.headers.map((h) => (
                              <option key={h} value={h}>
                                {h}
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Preview Table */}
                  <div className="border border-crm-g200 rounded-lg overflow-x-auto">
                    <table className="w-full text-right border-collapse text-[11px]">
                      <thead>
                        <tr className="bg-crm-g50 border-b border-crm-g200 text-crm-g600">
                          {activeSheet.headers.map((h) => (
                            <th key={h} className="py-2 px-3 border-l border-crm-g200 whitespace-nowrap">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-crm-g100">
                        {activeSheet.rows.slice(0, 5).map((r, rIdx) => (
                          <tr key={rIdx}>
                            {r.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className="py-1.5 px-3 border-l border-crm-g100 text-crm-g700 whitespace-nowrap"
                              >
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 bg-crm-g50 border-t border-crm-g200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsExcelImportOpen(false)}
                className="px-4 py-2 bg-white border border-crm-g300 rounded-md text-xs text-crm-g700 cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={!activeSheet || isImporting}
                onClick={handleConfirmCustomerImport}
                className="px-5 py-2 bg-[#2F7D57] hover:bg-[#2F7D57] disabled:opacity-50 text-white rounded-md text-xs font-semibold flex items-center gap-2 cursor-pointer"
              >
                {isImporting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>شروع ایمپورت واقعی مشتریان</span>
              </button>
            </div>
          </div>
        </div>
      )}
      <DuplicateContactsModal
        isOpen={showDuplicatesModal}
        onClose={() => setShowDuplicatesModal(false)}
        onMerged={onRefreshBootstrap}
      />
    </div>
  );
}
