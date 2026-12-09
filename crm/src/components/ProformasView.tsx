import React, { useEffect, useMemo, useState } from 'react';
import { parseQuotePaymentPolicy } from '../../server/quotePaymentPolicy';
import {
  FileText,
  Plus,
  RefreshCw,
  Search,
  Send,
  Printer,
  Trash2,
  Eye,
  CheckCircle2,
  Settings,
  Stamp,
  Loader2,
  ArrowRight,
  PackageSearch,
  Upload,
  X,
  Clock,
  Layers,
  AlertCircle,
  Pause,
  Play,
  Receipt,
  Download,
  Link2,
} from 'lucide-react';
import {
  ContactItem,
  FinalInvoiceItem,
  PaymentMethodType,
  PriceList,
  PriceListItem,
  ProformaBuyerInfo,
  ProformaItem,
  ProformaLineItem,
  ProformaStatus,
  SanatpishCatalogSku,
  SanatpishClientConfig,
  SanatpishSyncState,
  SellerProfile,
  SepidarAuthorityStatus,
  SepidarCommercialDocument,
} from '../types';
import {
  addDaysJalaliClient,
  formatJalaliDateClient,
  formatPersianNumber,
  numberToPersianWords,
  toEnglishDigits,
  toPersianDigits,
} from '../utils/persian';
import { crmApi } from '../services/crmApi';
import { exportProformasToExcel } from '../utils/excel';
import OfficialProformaDocument from './OfficialProformaDocument';
import CustomerPanelPreviewModal from './CustomerPanelPreviewModal';

interface ProformasViewProps {
  proformas: ProformaItem[];
  finalInvoices?: FinalInvoiceItem[];
  sellerProfile: SellerProfile;
  sanatpishConfig: SanatpishClientConfig;
  syncState?: SanatpishSyncState;
  contacts: ContactItem[];
  priceLists: PriceList[];
  priceListItems: PriceListItem[];
  salesReps?: string[];
  sepidarAuthority: SepidarAuthorityStatus;
  onRefreshBootstrap: () => Promise<void>;
  onOpenProformaDossier?: (proformaId: string) => void;
  onShowToast: (msg: string, type?: 'success' | 'error') => void;
}

const STATUS_META: Record<
  ProformaStatus,
  { label: string; textColor: string; dotColor: string }
> = {
  inquiry_new: {
    label: 'استعلام جدید (در انتظار قیمت)',
    textColor: 'text-amber-700',
    dotColor: 'bg-amber-500',
  },
  proforma_draft: {
    label: 'پیش‌نویس پیش‌فاکتور',
    textColor: 'text-slate-700',
    dotColor: 'bg-slate-400',
  },
  proforma_sent: {
    label: 'ارسال‌شده — در انتظار تایید مشتری',
    textColor: 'text-blue-700',
    dotColor: 'bg-blue-500',
  },
  customer_approved: {
    label: 'تاییدشده — در سبد خرید سایت',
    textColor: 'text-indigo-700',
    dotColor: 'bg-indigo-500',
  },
  revision_requested: {
    label: 'درخواست اصلاح از مشتری',
    textColor: 'text-orange-700',
    dotColor: 'bg-orange-500',
  },
  payment_completed: {
    label: 'پرداخت‌شده — آماده فاکتور نهایی',
    textColor: 'text-teal-700',
    dotColor: 'bg-teal-600',
  },
  final_invoice_issued: {
    label: 'فاکتور فروش نهایی صادرشد',
    textColor: 'text-emerald-700',
    dotColor: 'bg-emerald-600',
  },
  expired: {
    label: 'منقضی‌شده',
    textColor: 'text-rose-700',
    dotColor: 'bg-rose-500',
  },
  rejected: {
    label: 'ردشده توسط مشتری',
    textColor: 'text-rose-700',
    dotColor: 'bg-rose-500',
  },
};

const PAYMENT_LABELS: Record<PaymentMethodType, string> = {
  cash: 'نقدی',
  credit: 'اعتباری',
  check: 'چکی',
};

function computeLineNet(item: Partial<ProformaLineItem>): number {
  const qty = Math.max(0, Number(item.quantity) || 0);
  const price = Math.max(0, Number(item.unitPrice) || 0);
  const pct = Math.min(100, Math.max(0, Number(item.discountPercent) || 0));
  return Math.round(qty * price * (1 - pct / 100));
}

function computeDraftTotals(
  items: ProformaLineItem[],
  additions: number,
  discount: number,
  taxEnabled: boolean,
  taxPercent: number
) {
  const subtotal = items.reduce((sum, it) => sum + computeLineNet(it), 0);
  const taxableBase = Math.max(0, subtotal + Math.max(0, additions) - Math.max(0, discount));
  const taxAmount = taxEnabled ? Math.round((taxableBase * Math.max(0, taxPercent)) / 100) : 0;
  const payableAmount = taxableBase + taxAmount;
  return { subtotal, taxAmount, payableAmount };
}

export default function ProformasView({
  proformas,
  finalInvoices = [],
  sellerProfile,
  sanatpishConfig,
  syncState,
  contacts,
  priceLists,
  priceListItems,
  salesReps = ['مدیر سیستم'],
  onRefreshBootstrap,
  onOpenProformaDossier,
  onShowToast,
}: ProformasViewProps) {
  const [listSubTab, setListSubTab] = useState<'proformas' | 'final_invoices'>('proformas');
  const [viewingFinalInvoice, setViewingFinalInvoice] = useState<FinalInvoiceItem | null>(null);
  const [isTogglingPolling, setIsTogglingPolling] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | ProformaStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isIssuingFinal, setIsIssuingFinal] = useState(false);
  const [previewDocMode, setPreviewDocMode] = useState<'proforma' | 'final_invoice'>('proforma');
  const [includeStampDraft, setIncludeStampDraft] = useState(true);
  const [showCustomerPanelModal, setShowCustomerPanelModal] = useState(false);
  const [showSellerSettingsModal, setShowSellerSettingsModal] = useState(false);

  // Live catalog search (sanatpish.com 10,438 SKUs + local Price Lists)
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogResults, setCatalogResults] = useState<SanatpishCatalogSku[]>([]);
  const [isSearchingCatalog, setIsSearchingCatalog] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  // Editor state for selected proforma
  const selectedProforma = useMemo(
    () => proformas.find((p) => p.id === selectedId) || null,
    [proformas, selectedId]
  );

  const [draftContactId, setDraftContactId] = useState<string>('');
  const [draftBuyer, setDraftBuyer] = useState<ProformaBuyerInfo>({ name: '' });
  const [draftItems, setDraftItems] = useState<ProformaLineItem[]>([]);
  const [draftAdditions, setDraftAdditions] = useState<number>(0);
  const [draftDiscount, setDraftDiscount] = useState<number>(0);
  const [draftTaxEnabled, setDraftTaxEnabled] = useState<boolean>(sellerProfile.defaultTaxEnabled);
  const [draftTaxPercent, setDraftTaxPercent] = useState<number>(sellerProfile.defaultTaxPercent);
  const [draftIssueDate, setDraftIssueDate] = useState<string>(formatJalaliDateClient());
  const [draftValidityDays, setDraftValidityDays] = useState<number>(sellerProfile.defaultValidityDays);
  const [draftValidUntil, setDraftValidUntil] = useState<string>(
    addDaysJalaliClient(sellerProfile.defaultValidityDays)
  );
  const [draftCurrency, setDraftCurrency] = useState<'IRR' | 'TOMAN'>('TOMAN');
  const [draftAssignedExpert, setDraftAssignedExpert] = useState<string>(salesReps[0] || '');
  const [draftSalesTermMode, setDraftSalesTermMode] = useState<'cash' | 'non_cash'>('cash');
  const [draftAllowedMethods, setDraftAllowedMethods] = useState<PaymentMethodType[]>(['cash']);
  const [draftNotes, setDraftNotes] = useState<string>('');

  // Seller Settings Modal State
  const [sellerForm, setSellerForm] = useState<SellerProfile>(sellerProfile);
  const [isSavingSeller, setIsSavingSeller] = useState(false);

  const openProformaEditor = (item: ProformaItem) => {
    setSelectedId(item.id);
    setDraftContactId(item.contactId || '');
    setDraftBuyer({ ...item.buyer });
    setDraftItems(item.items.map((it) => ({ ...it })));
    setDraftAdditions(item.additions || 0);
    setDraftDiscount(item.discount || 0);
    setDraftTaxEnabled(item.taxEnabled);
    setDraftTaxPercent(item.taxPercent);
    setDraftIssueDate(item.issueDateJalali);
    setDraftValidityDays(item.validityDays);
    setDraftValidUntil(item.validUntilJalali);
    setDraftCurrency(item.currency || 'TOMAN');
    setDraftAssignedExpert(item.assignedExpert || salesReps[0] || '');
    setDraftSalesTermMode(item.salesTermMode || 'cash');
    setDraftAllowedMethods(
      item.allowedPaymentMethods && item.allowedPaymentMethods.length > 0
        ? item.allowedPaymentMethods
        : ['cash']
    );
    setDraftNotes(item.notes || '');
    setIncludeStampDraft(item.includeStampOnFinalInvoice || Boolean(sellerProfile.stampImageDataUrl));
    setPreviewDocMode(item.status === 'final_invoice_issued' ? 'final_invoice' : 'proforma');
    setCatalogResults([]);
    setCatalogError(null);
  };

  const handleTogglePolling = async () => {
    setIsTogglingPolling(true);
    try {
      const nextPaused = !(syncState?.isPaused ?? false);
      const res = await crmApi.toggleSanatpishPolling({ isPaused: nextPaused });
      await onRefreshBootstrap();
      onShowToast(res.message || (nextPaused ? 'همگام‌سازی خودکار مکث شد.' : 'همگام‌سازی خودکار ۱۵ ثانیه‌ای فعال شد.'));
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در تغییر وضعیت همگام‌سازی', 'error');
    } finally {
      setIsTogglingPolling(false);
    }
  };

  const handleCreateNewProforma = async (mode: 'manual' | 'website_inquiry_demo' = 'manual') => {
    try {
      const res = await crmApi.createProforma({
        source: mode === 'website_inquiry_demo' ? 'website_sanatpish' : 'manual',
        status: 'inquiry_new',
        currency: 'TOMAN',
        assignedExpert: salesReps[0] || undefined,
        buyer: { name: 'خریدار جدید', companyName: '' },
        items: [
          {
            sku: '',
            title: '',
            quantity: 1,
            unit: 'عدد',
            unitPrice: 0,
            discountPercent: 0,
            priceSource: 'manual',
          },
        ],
        taxEnabled: sellerProfile.defaultTaxEnabled,
        taxPercent: sellerProfile.defaultTaxPercent,
        validityDays: sellerProfile.defaultValidityDays,
      });
      await onRefreshBootstrap();
      if (res.data) {
        openProformaEditor(res.data);
        onShowToast(`پیش‌فاکتور جدید با سریال ${toPersianDigits(res.data.proformaSerial)} ایجاد شد.`);
      }
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ایجاد پیش‌فاکتور جدید', 'error');
    }
  };

  const handleSyncFromSanatpish = async () => {
    setIsSyncing(true);
    try {
      const res = await crmApi.syncSanatpishLive();
      await onRefreshBootstrap();
      const s = res.summary || {};
      onShowToast(
        `همگام‌سازی با sanatpish.com انجام شد: ${toPersianDigits(s.newInquiries || 0)} استعلام جدید، ${toPersianDigits(s.newCustomers || 0)} مشتری جدید و ${toPersianDigits(s.updatedOrders || 0)} پرداخت تاییدشده.`
      );
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در همگام‌سازی با سایت sanatpish.com', 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSelectContact = (contactId: string) => {
    setDraftContactId(contactId);
    const contact = contacts.find((c) => c.id === contactId);
    if (!contact) return;
    setDraftBuyer({
      name: contact.name,
      companyName: contact.companyName || '',
      economicCode: contact.nationalOrEconomicId || '',
      registrationOrNationalNo: contact.nationalOrEconomicId || '',
      phone: contact.phone || contact.mobile || '',
      mobile: contact.mobile || '',
      postalCode: '',
      address: contact.address || '',
    });
    const methods =
      contact.paymentProfile?.allowedMethods && contact.paymentProfile.allowedMethods.length > 0
        ? contact.paymentProfile.allowedMethods
        : (['cash'] as PaymentMethodType[]);
    setDraftAllowedMethods(methods);
    setDraftSalesTermMode(methods.length === 1 && methods[0] === 'cash' ? 'cash' : 'non_cash');
  };

  const handleApplyCustomerGradePrices = () => {
    const contact = contacts.find((c) => c.id === draftContactId);
    const targetPlId =
      contact?.priceListId || priceLists.find((pl) => pl.isDefault)?.id || priceLists[0]?.id;
    if (!targetPlId || priceListItems.length === 0) {
      onShowToast('لیست قیمتی برای تطبیق خودکار یافت نشد؛ می‌توانید قیمت را مستقیماً وارد کنید.');
      return;
    }

    let matched = 0;
    const nextItems = draftItems.map((it) => {
      const found = priceListItems.find(
        (pli) =>
          (it.sku && pli.sku.toLowerCase() === it.sku.toLowerCase()) ||
          (it.accountingCode && pli.accountingCode === it.accountingCode) ||
          (it.title && pli.title.trim() === it.title.trim())
      );
      if (!found) return it;
      const gradePrice =
        found.prices[targetPlId] !== undefined ? found.prices[targetPlId] : found.basePrice;
      matched += 1;
      return {
        ...it,
        unitPrice: gradePrice,
        totalPrice: Math.round(it.quantity * gradePrice),
        priceSource: 'price_list' as const,
      };
    });
    setDraftItems(nextItems);
    onShowToast(
      matched > 0
        ? `قیمت ${toPersianDigits(matched)} ردیف از لیست قیمت گرید مشتری اعمال شد.`
        : 'کد کالای منطبق با لیست قیمت داخلی پیدا نشد؛ قیمت را به صورت دستی وارد کنید.'
    );
  };

  const handleSearchRemoteCatalog = async () => {
    if (!catalogQuery.trim()) return;
    setCatalogError(null);
    setIsSearchingCatalog(true);
    try {
      const res = await crmApi.searchSanatpishCatalog(catalogQuery.trim(), 15);
      setCatalogResults(res.data?.items || []);
      if (!res.data?.items?.length) {
        setCatalogError('کالایی با این عبارت در کاتالوگ سایت پیدا نشد.');
      }
    } catch (err: any) {
      setCatalogError(err?.message || 'برای جستجوی کاتالوگ سایت، ابتدا کلیدهای sanatpish.com را در بخش اتصالات وارد کنید.');
    } finally {
      setIsSearchingCatalog(false);
    }
  };

  const handleAddCatalogItem = (skuItem: SanatpishCatalogSku) => {
    const titleParts = [skuItem.name, skuItem.brand, skuItem.size, skuItem.model].filter(Boolean);
    const fullTitle = titleParts.join(' - ');
    setDraftItems((prev) => [
      ...prev.filter((row) => row.title.trim() !== '' || row.sku.trim() !== ''),
      {
        id: `pitem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sku: skuItem.code,
        accountingCode: skuItem.accountingCode,
        vitrinCode: skuItem.vitrinCode,
        brand: skuItem.brand,
        size: skuItem.size,
        model: skuItem.model,
        title: fullTitle,
        quantity: 1,
        unit: skuItem.unit || 'عدد',
        unitPrice: 0,
        discountPercent: 0,
        totalPrice: 0,
        priceSource: 'sanatpish_catalog',
      },
    ]);
    onShowToast(`کالای «${skuItem.name}» اضافه شد؛ اکنون قیمت واحد را وارد کنید.`);
  };

  const handleAddLocalPriceListItem = (pli: PriceListItem) => {
    const contact = contacts.find((c) => c.id === draftContactId);
    const plId = contact?.priceListId || priceLists.find((p) => p.isDefault)?.id || '';
    const price = plId && pli.prices[plId] !== undefined ? pli.prices[plId] : pli.basePrice;
    setDraftItems((prev) => [
      ...prev.filter((row) => row.title.trim() !== '' || row.sku.trim() !== ''),
      {
        id: `pitem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sku: pli.sku,
        accountingCode: pli.accountingCode,
        title: pli.title,
        quantity: 1,
        unit: pli.unit || 'عدد',
        unitPrice: price,
        discountPercent: 0,
        totalPrice: price,
        priceSource: 'price_list',
      },
    ]);
  };

  const updateLineItem = (idx: number, patch: Partial<ProformaLineItem>) => {
    setDraftItems((prev) =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        const next = { ...it, ...patch };
        next.totalPrice = computeLineNet(next);
        return next;
      })
    );
  };

  const addEmptyLineItem = () => {
    setDraftItems((prev) => [
      ...prev,
      {
        id: `pitem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sku: '',
        title: '',
        quantity: 1,
        unit: 'عدد',
        unitPrice: 0,
        discountPercent: 0,
        totalPrice: 0,
        priceSource: 'manual',
      },
    ]);
  };

  const removeLineItem = (idx: number) => {
    setDraftItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const toggleAllowedMethod = (method: PaymentMethodType) => {
    setDraftAllowedMethods((prev) => {
      if (prev.includes(method)) {
        const next = prev.filter((m) => m !== method);
        return next.length > 0 ? next : ['cash'];
      }
      return [...prev, method];
    });
  };

  const liveTotals = useMemo(
    () => computeDraftTotals(draftItems, draftAdditions, draftDiscount, draftTaxEnabled, draftTaxPercent),
    [draftItems, draftAdditions, draftDiscount, draftTaxEnabled, draftTaxPercent]
  );

  const livePreviewProforma: ProformaItem | null = useMemo(() => {
    if (!selectedProforma) return null;
    return {
      ...selectedProforma,
      contactId: draftContactId || undefined,
      assignedExpert: draftAssignedExpert || undefined,
      buyer: draftBuyer,
      items: draftItems.map((it) => ({
        ...it,
        totalPrice: computeLineNet(it),
      })),
      subtotal: liveTotals.subtotal,
      additions: draftAdditions,
      discount: draftDiscount,
      taxEnabled: draftTaxEnabled,
      taxPercent: draftTaxPercent,
      taxAmount: liveTotals.taxAmount,
      payableAmount: liveTotals.payableAmount,
      issueDateJalali: draftIssueDate,
      validUntilJalali: draftValidUntil,
      validityDays: draftValidityDays,
      currency: draftCurrency,
      salesTermMode: draftSalesTermMode,
      allowedPaymentMethods: draftAllowedMethods,
      notes: draftNotes,
      includeStampOnFinalInvoice: includeStampDraft,
    };
  }, [
    selectedProforma,
    draftContactId,
    draftAssignedExpert,
    draftBuyer,
    draftItems,
    liveTotals,
    draftAdditions,
    draftDiscount,
    draftTaxEnabled,
    draftTaxPercent,
    draftIssueDate,
    draftValidUntil,
    draftValidityDays,
    draftCurrency,
    draftSalesTermMode,
    draftAllowedMethods,
    draftNotes,
    includeStampDraft,
  ]);

  const handleSaveDraft = async (): Promise<boolean> => {
    if (!selectedProforma) return false;
    setIsSaving(true);
    try {
      await crmApi.updateProforma(selectedProforma.id, {
        contactId: draftContactId || '',
        assignedExpert: draftAssignedExpert || '',
        buyer: draftBuyer,
        items: draftItems,
        additions: draftAdditions,
        discount: draftDiscount,
        taxEnabled: draftTaxEnabled,
        taxPercent: draftTaxPercent,
        issueDateJalali: draftIssueDate,
        validUntilJalali: draftValidUntil,
        validityDays: draftValidityDays,
        currency: draftCurrency,
        salesTermMode: draftSalesTermMode,
        allowedPaymentMethods: draftAllowedMethods,
        notes: draftNotes,
      });
      await onRefreshBootstrap();
      onShowToast('تغییرات پیش‌فاکتور ذخیره شد.');
      return true;
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ذخیره پیش‌فاکتور', 'error');
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleSendToCustomer = async () => {
    if (!selectedProforma) return;
    const saved = await handleSaveDraft();
    if (!saved) return;
    setIsSending(true);
    try {
      const res = await crmApi.sendProformaToCustomer(selectedProforma.id);
      await onRefreshBootstrap();
      onShowToast(
        res?.message ||
          'پیش‌فاکتور بدون مهر با موفقیت برای مشتری ارسال شد.'
      );
    } catch (err: any) {
      await onRefreshBootstrap();
      onShowToast(err?.message || 'خطا در ارسال پیش‌فاکتور به سایت / پنل مشتری', 'error');
    } finally {
      setIsSending(false);
    }
  };

  const handleIssueFinalInvoice = async () => {
    if (!selectedProforma) return;
    setIsIssuingFinal(true);
    try {
      const res = await crmApi.issueFinalInvoice(selectedProforma.id, includeStampDraft);
      await onRefreshBootstrap();
      setPreviewDocMode('final_invoice');
      onShowToast(
        res.message ||
          `فاکتور فروش نهایی شماره ${toPersianDigits(res.data?.finalInvoiceSerial || '')} با موفقیت صادر شد.`
      );
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در صدور فاکتور نهایی', 'error');
    } finally {
      setIsIssuingFinal(false);
    }
  };

  const handleDeleteProforma = async (id: string) => {
    try {
      await crmApi.deleteProforma(id);
      if (selectedId === id) setSelectedId(null);
      await onRefreshBootstrap();
      onShowToast('پیش‌فاکتور حذف شد.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در حذف پیش‌فاکتور');
    }
  };

  const handleStampFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      onShowToast('فقط تصاویر PNG، JPG یا WEBP مجاز هستند.');
      return;
    }
    if (file.size > 1_400_000) {
      onShowToast('حجم تصویر مهر باید کمتر از ۱.۴ مگابایت باشد.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSellerForm((prev) => ({ ...prev, stampImageDataUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveSellerProfile = async () => {
    setIsSavingSeller(true);
    try {
      await crmApi.saveSellerProfile(sellerForm);
      await onRefreshBootstrap();
      setShowSellerSettingsModal(false);
      onShowToast('مشخصات فروشنده و تنظیمات پیش‌فاکتور ذخیره شد.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ذخیره تنظیمات فروشنده');
    } finally {
      setIsSavingSeller(false);
    }
  };

  const filteredProformas = useMemo(() => {
    return proformas.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchSerial = String(p.proformaSerial).includes(toEnglishDigits(q));
        const matchBuyer =
          p.buyer.name.toLowerCase().includes(q) ||
          (p.buyer.companyName || '').toLowerCase().includes(q) ||
          (p.buyer.mobile || '').includes(toEnglishDigits(q));
        const matchItems = p.items.some(
          (it) => it.title.toLowerCase().includes(q) || it.sku.toLowerCase().includes(q)
        );
        return matchSerial || matchBuyer || matchItems;
      }
      return true;
    });
  }, [proformas, statusFilter, searchQuery]);

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: proformas.length };
    for (const p of proformas) {
      map[p.status] = (map[p.status] || 0) + 1;
    }
    return map;
  }, [proformas]);

  const linkedContact = useMemo(
    () => contacts.find((c) => c.id === draftContactId),
    [contacts, draftContactId]
  );

  const [sepidarProformas, setSepidarProformas] = useState<SepidarCommercialDocument[]>([]);
  const [sepidarInvoices, setSepidarInvoices] = useState<SepidarCommercialDocument[]>([]);
  const [sepidarLoading, setSepidarLoading] = useState(false);
  const [sepidarError, setSepidarError] = useState('');
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [publishMessage, setPublishMessage] = useState('');
  const [offer, setOffer] = useState<{document: SepidarCommercialDocument; credit: boolean; check: boolean; creditDays: string; checkDays: string} | null>(null);
  const [offerError, setOfferError] = useState('');

  useEffect(() => {
    if (!sepidarAuthority.connected) {
      setSepidarProformas([]);
      setSepidarInvoices([]);
      setSepidarError('');
      return;
    }
    let active = true;
    setSepidarLoading(true);
    setSepidarError('');
    Promise.all([crmApi.getSepidarProformas(), crmApi.getSepidarInvoices()])
      .then(([proformasResponse, invoicesResponse]) => {
        if (!active) return;
        setSepidarProformas(proformasResponse.data?.items || []);
        setSepidarInvoices(invoicesResponse.data?.items || []);
      })
      .catch((error: any) => {
        if (active) {
          setSepidarProformas([]);
          setSepidarInvoices([]);
          setSepidarError(error?.message || 'دریافت اسناد سپیدار ناموفق بود.');
        }
      })
      .finally(() => { if (active) setSepidarLoading(false); });
    return () => { active = false; };
  }, [sepidarAuthority.connected]);


  const publishSepidarDocument = async (document: SepidarCommercialDocument) => {
    if (!document.relatedInquiryReference || publishingId || !offer || offer.document.id !== document.id) return;
    const paymentPolicy = parseQuotePaymentPolicy({methods:['online', ...(offer.credit ? ['credit'] : []), ...(offer.check ? ['check'] : [])], creditDays:offer.credit ? Number(offer.creditDays) : null, checkDays:offer.check ? Number(offer.checkDays) : null});
    if (!paymentPolicy) { setOfferError('مهلت تسویه هر روش غیرنقدی را بین ۱ تا ۳۶۵ روز تعیین کنید.'); return; }
    setOfferError('');
    setPublishingId(document.id);
    setPublishMessage('');
    setSepidarError('');
    try {
      const result = await crmApi.publishSepidarProformaToWebsite(document.id, paymentPolicy);
      setOffer(null);
      setPublishMessage(result.duplicate ? 'این سند قبلاً با موفقیت به پنل سایت متصل شده است.' : 'پیش‌فاکتور سپیدار به درخواست مشتری در سایت متصل شد.');
    } catch (error: any) {
      setOfferError(error?.message || 'ارسال مرجع سند به سایت ناموفق بود.');
    } finally {
      setPublishingId(null);
    }
  };

  // Official commercial documents are projections from Sepidar only.
  // This view intentionally contains no create/edit/delete/issue actions.
  return (
    <div className="flex-1 bg-slate-50 p-4 md:p-6 overflow-y-auto" dir="rtl">
      <div className="max-w-[1400px] mx-auto space-y-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-bold text-base text-slate-900">پیش‌فاکتورها و فاکتورهای سپیدار</h1>
            <p className="text-xs text-slate-500 mt-1">اسناد رسمی فقط در سپیدار صادر می‌شوند؛ CRM آن‌ها را می‌خواند و به پرونده مشتری و سایت متصل می‌کند.</p>
          </div>
          <span className={sepidarAuthority.connected ? 'rounded-full px-3 py-1.5 bg-emerald-50 text-emerald-700 text-xs' : 'rounded-full px-3 py-1.5 bg-amber-50 text-amber-800 text-xs'}>
            {sepidarAuthority.connected ? 'اتصال سپیدار فعال · فقط خواندنی' : 'در انتظار API سپیدار'}
          </span>
        </div>
        {offer && <div role="dialog" aria-modal="true" aria-label="تعیین شرایط پرداخت پیش‌فاکتور" className="rounded-xl bg-white border border-teal-200 p-4 space-y-3">
          <h2 className="font-bold text-slate-900">شرایط پرداخت پیش‌فاکتور {offer.document.number}</h2>
          <p className="text-xs text-slate-600">{offer.document.customerName} · مبلغ رسمی سند تغییر نمی‌کند.</p>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked disabled/> نقدی آنلاین (همیشه مجاز)</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={offer.credit} disabled={Boolean(publishingId)} onChange={e=>setOffer({...offer,credit:e.target.checked})}/> اعتباری</label>
          {offer.credit && <label className="block text-xs">مهلت تسویه (روز)<input type="number" min="1" max="365" value={offer.creditDays} disabled={Boolean(publishingId)} onChange={e=>setOffer({...offer,creditDays:e.target.value})} className="block mt-1 border rounded-lg p-2"/></label>}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={offer.check} disabled={Boolean(publishingId)} onChange={e=>setOffer({...offer,check:e.target.checked})}/> چکی</label>
          {offer.check && <label className="block text-xs">مهلت چک (روز)<input type="number" min="1" max="365" value={offer.checkDays} disabled={Boolean(publishingId)} onChange={e=>setOffer({...offer,checkDays:e.target.value})} className="block mt-1 border rounded-lg p-2"/></label>}
          {offerError && <p role="alert" className="text-xs text-rose-700">{offerError}</p>}
          <p className="text-xs text-slate-500">شرایط در سایت و CRM ثبت می‌شود، نه در سپیدار. ثبت و تأیید پرداخت مرحله جداگانه است.</p>
          <div className="flex gap-2"><button type="button" disabled={Boolean(publishingId)} onClick={()=>void publishSepidarDocument(offer.document)} className="px-4 py-2 bg-teal-700 text-white rounded-lg text-sm disabled:opacity-50">{publishingId?'در حال ارسال…':'تأیید شرایط و ارسال به مشتری'}</button><button type="button" disabled={Boolean(publishingId)} onClick={()=>setOffer(null)} className="px-3 py-2 border rounded-lg text-sm">انصراف</button></div>
        </div>}
        {!sepidarAuthority.connected ? (
          <div className="bg-white border border-amber-200 rounded-xl p-5 space-y-2">
            <h2 className="font-bold text-slate-800">اسناد آزمایشی یا محلی نمایش داده نمی‌شوند</h2>
            <p className="text-sm text-slate-600 leading-7">{sepidarAuthority.message}</p>
            <p className="text-xs text-slate-500">پس از دریافت API، فهرست پیش‌فاکتورها و فاکتورهای واقعی مشتریان از سپیدار دریافت می‌شود.</p>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-3 border-b border-slate-200 flex items-center gap-2">
              <button type="button" onClick={()=>setListSubTab('proformas')} className={listSubTab==='proformas'?'px-3 py-2 rounded-lg bg-slate-900 text-white text-xs':'px-3 py-2 rounded-lg border border-slate-200 text-xs'}>پیش‌فاکتورها ({sepidarProformas.length.toLocaleString('fa-IR')})</button>
              <button type="button" onClick={()=>setListSubTab('final_invoices')} className={listSubTab==='final_invoices'?'px-3 py-2 rounded-lg bg-slate-900 text-white text-xs':'px-3 py-2 rounded-lg border border-slate-200 text-xs'}>فاکتورها ({sepidarInvoices.length.toLocaleString('fa-IR')})</button>
              <span className="mr-auto text-[11px] text-slate-500">منبع قطعی: سپیدار</span>
            </div>
            {publishMessage && <div role="status" className="m-3 rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">{publishMessage}</div>}
            {sepidarLoading ? <div className="p-8 text-center text-sm text-slate-500">در حال دریافت اسناد از سپیدار…</div>
            : sepidarError ? <div role="alert" className="p-5 text-sm text-rose-700">{sepidarError}</div>
            : (listSubTab==='proformas'?sepidarProformas:sepidarInvoices).length===0 ? <div className="p-8 text-center text-sm text-slate-500">سندی از سپیدار دریافت نشد.</div>
            : <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead className="bg-slate-50 text-slate-600"><tr><th className="text-right p-3">شماره سند</th><th className="text-right p-3">مشتری</th><th className="text-right p-3">تاریخ</th><th className="text-right p-3">مبلغ</th><th className="text-right p-3">وضعیت</th><th className="text-right p-3">سند</th><th className="text-right p-3">ارسال به سایت</th></tr></thead>
                <tbody>{(listSubTab==='proformas'?sepidarProformas:sepidarInvoices).map((doc)=><tr key={doc.id} className="border-t border-slate-100">
                  <td className="p-3 font-mono">{doc.number}</td><td className="p-3">{doc.customerName}</td><td className="p-3">{doc.issueDate}</td><td className="p-3 tabular-nums">{Number(doc.totalAmount||0).toLocaleString('fa-IR')} {doc.currency==='TOMAN'?'تومان':'ریال'}</td><td className="p-3">{doc.paymentStatus || doc.status}</td><td className="p-3">{doc.pdfUrl && doc.pdfUrl.startsWith('https://') ? <a href={doc.pdfUrl} target="_blank" rel="noreferrer" className="text-teal-700 underline">مشاهده PDF</a> : '—'}</td><td className="p-3">{listSubTab==='proformas' && doc.relatedInquiryReference ? <button type="button" disabled={Boolean(publishingId)} onClick={()=>{setOfferError('');setOffer({document:doc,credit:false,check:false,creditDays:'',checkDays:''});}} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] disabled:opacity-50">{publishingId===doc.id?'در حال ارسال…':'شرایط پرداخت و ارسال'}</button> : '—'}</td>
                </tr>)}</tbody>
              </table></div>}
            <div className="p-3 border-t border-slate-200 text-xs text-slate-500">قیمت، مبلغ، مالیات، وضعیت پرداخت و شماره سند در CRM قابل تغییر نیست.</div>
          </div>
        )}
      </div>
    </div>
  );

  // ==================== DETAIL / EDITOR VIEW ====================
  if (selectedProforma && livePreviewProforma) {
    const statusInfo = STATUS_META[selectedProforma.status];
    const isFinalIssued = selectedProforma.status === 'final_invoice_issued';

    return (
      <div className="flex-1 flex flex-col min-h-0 bg-[#f4f6f9]" dir="rtl">
        {/* Top Context Bar */}
        <div className="bg-white border-b border-slate-200 px-5 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md flex items-center gap-1 cursor-pointer shrink-0"
            >
              <ArrowRight className="w-4 h-4" />
              بازگشت به فهرست
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900">
                <span>پیش‌فاکتور شماره {toPersianDigits(selectedProforma.proformaSerial)}</span>
                {selectedProforma.finalInvoiceSerial && (
                  <span className="text-xs font-semibold text-emerald-700">
                    / فاکتور نهایی {toPersianDigits(selectedProforma.finalInvoiceSerial)}
                  </span>
                )}
                {selectedProforma.externalInquiryId && (
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                    استعلام #{toPersianDigits(selectedProforma.externalInquiryId)}
                    {selectedProforma.externalRevision !== undefined
                      ? ` · Rev ${toPersianDigits(selectedProforma.externalRevision)}`
                      : ''}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2 mt-0.5">
                <span className={`font-semibold ${statusInfo.textColor}`}>{statusInfo.label}</span>
                <span aria-hidden="true">·</span>
                <span>
                  منبع:{' '}
                  {selectedProforma.source === 'website_sanatpish'
                    ? 'استعلام سایت sanatpish.com'
                    : 'ثبت مستقیم در CRM'}
                </span>
                {selectedProforma.siteResponseStatus && selectedProforma.siteResponseStatus !== 'not_submitted' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        selectedProforma.siteResponseStatus === 'error'
                          ? 'text-rose-600 font-semibold'
                          : 'text-emerald-700 font-semibold'
                      }
                    >
                      {selectedProforma.siteResponseMessage ||
                        (selectedProforma.siteResponseStatus === 'conflict_retried'
                          ? 'ارسال به سایت پس از بازیابی 409'
                          : selectedProforma.siteResponseStatus === 'submitted'
                            ? 'ارسال‌شده به API سایت'
                            : 'خطا در ارسال به سایت')}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={isSaving}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {isSaving ? 'در حال ذخیره...' : 'ذخیره تغییرات'}
            </button>

            <button
              type="button"
              onClick={handleSendToCustomer}
              disabled={isSending || isFinalIssued}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-600 rounded-md hover:bg-teal-700 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              {isSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              ارسال پیش‌فاکتور به پنل مشتری
            </button>

            <button
              type="button"
              onClick={async () => {
                if (!selectedProforma) return;
                try {
                  const res = await crmApi.generateProformaShareLink(selectedProforma.id);
                  const token = res.shareToken || res.data?.shareToken || '';
                  const publicUrl = `${window.location.origin}/?proformaShare=${token}`;
                  if (navigator.clipboard) {
                    await navigator.clipboard.writeText(publicUrl);
                  }
                  await onRefreshBootstrap();
                  onShowToast('لینک اختصاصی مشاهده و تایید آنلاین پیش‌فاکتور کپی شد.');
                } catch (err: any) {
                  onShowToast(err?.message || 'خطا در ساخت لینک تایید آنلاین', 'error');
                }
              }}
              className="px-3.5 py-2 text-xs font-bold text-teal-900 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Link2 className="w-4 h-4 text-[#009688]" />
              <span>کپی لینک تایید آنلاین مشتری</span>
            </button>

            <button
              type="button"
              onClick={() => setShowCustomerPanelModal(true)}
              className="px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-300 rounded-md hover:bg-slate-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Eye className="w-4 h-4" />
              پیش‌نمایش پنل مشتری و پرداخت
            </button>

            <button
              type="button"
              onClick={async () => {
                if (!selectedProforma) return;
                try {
                  await crmApi.createProformaRevision(selectedProforma.id, 'ایجاد نسخه اصلاحی از میزکار پیش‌فاکتور');
                  await onRefreshBootstrap();
                  onShowToast('نسخه اصلاحی پیش‌فاکتور با حفظ نسخه قبلی ایجاد شد.');
                } catch (err: any) {
                  onShowToast(err?.message || 'خطا در ایجاد نسخه اصلاحی', 'error');
                }
              }}
              className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              نسخه اصلاحی
            </button>

            <button
              type="button"
              onClick={async () => {
                if (!selectedProforma) return;
                const nextCur = selectedProforma.currency === 'TOMAN' ? 'IRR' : 'TOMAN';
                try {
                  await crmApi.convertProformaCurrency(selectedProforma.id, nextCur);
                  await onRefreshBootstrap();
                  onShowToast(`واحد پول پیش‌فاکتور به ${nextCur === 'TOMAN' ? 'تومان' : 'ریال'} تبدیل شد.`);
                } catch (err: any) {
                  onShowToast(err?.message || 'خطا در تبدیل واحد پول', 'error');
                }
              }}
              disabled={isFinalIssued}
              className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              تبدیل {selectedProforma.currency === 'TOMAN' ? 'به ریال' : 'به تومان'}
            </button>

            <button
              type="button"
              onClick={async () => {
                if (!selectedProforma) return;
                try {
                  const res = await crmApi.createOrderFromProforma(selectedProforma.id);
                  await onRefreshBootstrap();
                  onShowToast(`سفارش ${res.data?.orderNumber || ''} با موفقیت ایجاد شد.`);
                } catch (err: any) {
                  onShowToast(err?.message || 'خطا در تبدیل پیش‌فاکتور به سفارش', 'error');
                }
              }}
              className="px-3 py-2 text-xs font-semibold text-white bg-[#1c2841] rounded-md hover:bg-[#27385a] cursor-pointer whitespace-nowrap"
            >
              تبدیل به سفارش
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              {previewDocMode === 'final_invoice'
                ? 'چاپ / PDF فاکتور نهایی'
                : 'چاپ / PDF پیش‌فاکتور (بدون مهر)'}
            </button>
          </div>
        </div>

        {/* Main Workspace Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Payment Completed -> Final Invoice Issuance Banner */}
          {(selectedProforma.status === 'payment_completed' || isFinalIssued) && (
            <div className="bg-white border border-emerald-300 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-xs font-bold text-emerald-800 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  {isFinalIssued
                    ? `فاکتور فروش نهایی شماره ${toPersianDigits(selectedProforma.finalInvoiceSerial || '')} صادر شده است`
                    : 'پرداخت مشتری در سایت انجام شد — آماده صدور فاکتور فروش نهایی'}
                </div>
                <div className="text-[11px] text-slate-600 tabular-nums">
                  روش پرداخت:{' '}
                  <span className="font-semibold">
                    {PAYMENT_LABELS[selectedProforma.selectedPaymentMethod || 'cash']}
                  </span>{' '}
                  · کد پیگیری: <span className="font-semibold">{selectedProforma.paymentReference || '—'}</span>{' '}
                  · تاریخ تسویه: {selectedProforma.paidAt || '—'}
                </div>
              </div>

              <div className="flex items-center gap-4 flex-wrap">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeStampDraft}
                    onChange={(e) => setIncludeStampDraft(e.target.checked)}
                    className="w-4 h-4 accent-teal-600 rounded"
                  />
                  <Stamp className="w-4 h-4 text-slate-600" />
                  درج مهر فروشنده روی فاکتور نهایی
                </label>

                <button
                  type="button"
                  disabled={isIssuingFinal}
                  onClick={handleIssueFinalInvoice}
                  className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 rounded-md hover:bg-emerald-700 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {isIssuingFinal ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  {isFinalIssued ? 'به‌روزرسانی وضعیت مهر فاکتور نهایی' : 'صدور فاکتور فروش نهایی'}
                </button>
              </div>
            </div>
          )}

          {/* Customer Original Inquiry Note (if any) */}
          {selectedProforma.customerRequestNote && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 text-xs text-amber-900">
              <span className="font-bold ml-1.5">پیام / درخواست اولیه مشتری از سایت:</span>
              <span>{selectedProforma.customerRequestNote}</span>
            </div>
          )}

          {/* Section 1: Buyer Info & Pricing Settings */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Buyer Details Card */}
            <div className="xl:col-span-7 bg-white border border-slate-200 rounded-lg p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                <h3 className="text-xs font-bold text-slate-900">۱. مشخصات خریدار و اتصال به پروفایل CRM</h3>
                <select
                  value={draftContactId}
                  onChange={(e) => handleSelectContact(e.target.value)}
                  className="text-xs border border-slate-300 rounded-md px-2.5 py-1.5 bg-white text-slate-800 max-w-xs"
                >
                  <option value="">انتخاب مشتری ثبت‌شده در CRM...</option>
                  {contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.companyName ? `${c.companyName} (${c.name})` : c.name} — گرید{' '}
                      {c.gradeCode || 'E'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">نام خریدار / مسئول</label>
                  <input
                    type="text"
                    value={draftBuyer.name}
                    onChange={(e) => setDraftBuyer((p) => ({ ...p, name: e.target.value }))}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">نام شرکت / خریدار حقوقی</label>
                  <input
                    type="text"
                    value={draftBuyer.companyName || ''}
                    onChange={(e) => setDraftBuyer((p) => ({ ...p, companyName: e.target.value }))}
                    placeholder="مثلاً: شرکت کاشی جم"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">شماره اقتصادی</label>
                  <input
                    type="text"
                    value={draftBuyer.economicCode || ''}
                    onChange={(e) => setDraftBuyer((p) => ({ ...p, economicCode: e.target.value }))}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">شماره ثبت / شماره ملی</label>
                  <input
                    type="text"
                    value={draftBuyer.registrationOrNationalNo || ''}
                    onChange={(e) =>
                      setDraftBuyer((p) => ({ ...p, registrationOrNationalNo: e.target.value }))
                    }
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">تلفن / موبایل</label>
                  <input
                    type="text"
                    value={draftBuyer.phone || ''}
                    onChange={(e) => setDraftBuyer((p) => ({ ...p, phone: e.target.value }))}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">کد پستی</label>
                  <input
                    type="text"
                    value={draftBuyer.postalCode || ''}
                    onChange={(e) => setDraftBuyer((p) => ({ ...p, postalCode: e.target.value }))}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-teal-600"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[11px] text-slate-600 mb-1">نشانی خریدار</label>
                  <input
                    type="text"
                    value={draftBuyer.address || ''}
                    onChange={(e) => setDraftBuyer((p) => ({ ...p, address: e.target.value }))}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>
            </div>

            {/* Dates, Tax, and Payment Policy Card */}
            <div className="xl:col-span-5 bg-white border border-slate-200 rounded-lg p-4 space-y-3.5 text-xs">
              <div className="pb-2.5 border-b border-slate-100 font-bold text-slate-900">
                ۲. تاریخ اعتبار، مالیات و شرایط پرداخت پنل مشتری
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">تاریخ صدور</label>
                  <input
                    type="text"
                    value={draftIssueDate}
                    onChange={(e) => setDraftIssueDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">مدت اعتبار (روز)</label>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    value={draftValidityDays}
                    onChange={(e) => {
                      const days = Math.max(0, Number(e.target.value) || 0);
                      setDraftValidityDays(days);
                      setDraftValidUntil(addDaysJalaliClient(days));
                    }}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">تاریخ اعتبار</label>
                  <input
                    type="text"
                    value={draftValidUntil}
                    onChange={(e) => setDraftValidUntil(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="flex items-center justify-between gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-md">
                  <label className="inline-flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftTaxEnabled}
                      onChange={(e) => setDraftTaxEnabled(e.target.checked)}
                      className="w-4 h-4 accent-teal-600"
                    />
                    مالیات و عوارض
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      disabled={!draftTaxEnabled}
                      value={draftTaxPercent}
                      onChange={(e) => setDraftTaxPercent(Math.max(0, Number(e.target.value) || 0))}
                      className="w-14 px-2 py-1 text-center border border-slate-300 rounded bg-white disabled:bg-slate-100 tabular-nums"
                    />
                    <span className="text-slate-500">٪</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">واحد پول</label>
                    <select
                      value={draftCurrency}
                      onChange={(e) => setDraftCurrency(e.target.value as 'IRR' | 'TOMAN')}
                      className="w-full px-2 py-2 border border-slate-300 rounded-md bg-white"
                    >
                      <option value="TOMAN">تومان (TOMAN)</option>
                      <option value="IRR">ریال (IRR)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">کارشناس مسئول</label>
                    <select
                      value={draftAssignedExpert}
                      onChange={(e) => setDraftAssignedExpert(e.target.value)}
                      className="w-full px-2 py-2 border border-slate-300 rounded-md bg-white"
                    >
                      <option value="">انتخاب نشده</option>
                      {salesReps.map((rep) => (
                        <option key={rep} value={rep}>
                          {rep}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-700">
                    شرایط فروش و روش‌های مجاز پرداخت در سایت:
                  </span>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setDraftSalesTermMode('cash')}
                      className={`px-2 py-0.5 rounded border cursor-pointer ${
                        draftSalesTermMode === 'cash'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-300'
                      }`}
                    >
                      تیک نقدی
                    </button>
                    <button
                      type="button"
                      onClick={() => setDraftSalesTermMode('non_cash')}
                      className={`px-2 py-0.5 rounded border cursor-pointer ${
                        draftSalesTermMode === 'non_cash'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-300'
                      }`}
                    >
                      تیک غیرنقدی
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                  {(['cash', 'credit', 'check'] as PaymentMethodType[]).map((method) => (
                    <label
                      key={method}
                      className="inline-flex items-center gap-1.5 text-xs text-slate-800 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={draftAllowedMethods.includes(method)}
                        onChange={() => toggleAllowedMethod(method)}
                        className="w-3.5 h-3.5 accent-teal-600"
                      />
                      {PAYMENT_LABELS[method]}
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Section 2: Products Pricing Table (Manual OR Price List OR Live sanatpish.com Catalog) */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-xs font-bold text-slate-900">
                  ۳. اقلام درخواستی و قیمت‌گذاری (ورود دستی قیمت یا دریافت از لیست قیمت / کاتالوگ سایت)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  قیمت واحد هر ردیف را مستقیماً وارد کنید تا جمع کل، مالیات و مبلغ به حروف آنی محاسبه شود.
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {priceListItems.length > 0 && (
                  <button
                    type="button"
                    onClick={handleApplyCustomerGradePrices}
                    className="px-3 py-1.5 text-xs font-medium text-teal-700 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    تطبیق با لیست قیمت گرید مشتری
                  </button>
                )}
                <button
                  type="button"
                  onClick={addEmptyLineItem}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  افزودن ردیف دستی
                </button>
              </div>
            </div>

            {/* Live Catalog Search Bar (sanatpish.com 10,438 SKUs) */}
            <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[220px]">
                  <PackageSearch className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={catalogQuery}
                    onChange={(e) => setCatalogQuery(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSearchRemoteCatalog()}
                    placeholder="جستجو در ۱۰٬۴۳۸ کالای سایت sanatpish.com (کد کالا، نام تسمه، فورزا، سایز، کد حسابداری)..."
                    className="w-full pr-9 pl-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleSearchRemoteCatalog}
                  disabled={isSearchingCatalog}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-600 rounded-md hover:bg-teal-700 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {isSearchingCatalog ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  جستجو در کاتالوگ سایت
                </button>
              </div>

              {catalogError && (
                <div className="text-[11px] text-amber-700 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{catalogError}</span>
                </div>
              )}

              {catalogResults.length > 0 && (
                <div className="max-h-44 overflow-y-auto divide-y divide-slate-200 bg-white border border-slate-200 rounded-md">
                  {catalogResults.map((sku) => (
                    <div
                      key={sku.code}
                      className="px-3 py-2 flex items-center justify-between gap-3 text-xs hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">{sku.name}</div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          کد: {sku.code}
                          {sku.accountingCode ? ` · کد حسابداری: ${sku.accountingCode}` : ''}
                          {sku.brand ? ` · برند: ${sku.brand}` : ''}
                          {sku.size ? ` · سایز: ${sku.size}` : ''} · واحد: {sku.unit}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleAddCatalogItem(sku)}
                        className="px-2.5 py-1 text-[11px] font-semibold text-teal-700 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100 cursor-pointer shrink-0"
                      >
                        + افزودن به پیش‌فاکتور
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {priceListItems.length > 0 && (
                <div className="flex items-center gap-2 text-[11px] text-slate-600 pt-1">
                  <span>افزودن سریع از لیست قیمت داخلی:</span>
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      const found = priceListItems.find((i) => i.id === e.target.value);
                      if (found) handleAddLocalPriceListItem(found);
                      e.target.value = '';
                    }}
                    className="border border-slate-300 rounded px-2 py-1 bg-white text-xs max-w-xs"
                  >
                    <option value="">انتخاب کالا از لیست قیمت...</option>
                    {priceListItems.slice(0, 50).map((pli) => (
                      <option key={pli.id} value={pli.id}>
                        {pli.sku} - {pli.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Editable Items Table */}
            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-xs text-right border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-2 px-2 w-10 text-center">ردیف</th>
                    <th className="py-2 px-2 w-28">کد کالا / حسابداری</th>
                    <th className="py-2 px-2">شرح کالا و مشخصات فنی (برند، سایز، ویترین)</th>
                    <th className="py-2 px-2 w-20">تعداد</th>
                    <th className="py-2 px-2 w-20">واحد</th>
                    <th className="py-2 px-2 w-36">مبلغ واحد ({draftCurrency === 'TOMAN' ? 'تومان' : 'ریال'})</th>
                    <th className="py-2 px-2 w-20">تخفیف ٪</th>
                    <th className="py-2 px-2 w-32 text-left">مبلغ کل</th>
                    <th className="py-2 px-2 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {draftItems.map((item, idx) => (
                    <tr key={item.id} className="hover:bg-slate-50/70 align-top">
                      <td className="py-2 px-2 text-center tabular-nums text-slate-500">
                        {toPersianDigits(idx + 1)}
                      </td>
                      <td className="py-2 px-2 space-y-1">
                        <input
                          type="text"
                          value={item.accountingCode || item.sku}
                          onChange={(e) =>
                            updateLineItem(idx, {
                              sku: e.target.value,
                              accountingCode: e.target.value,
                            })
                          }
                          placeholder="کد SKU / حسابداری"
                          className="w-full px-2 py-1 border border-slate-300 rounded tabular-nums focus:outline-none focus:border-teal-600"
                        />
                        <input
                          type="text"
                          value={item.vitrinCode || ''}
                          onChange={(e) => updateLineItem(idx, { vitrinCode: e.target.value })}
                          placeholder="کد ویترین (اختیاری)"
                          className="w-full px-2 py-0.5 text-[10.5px] border border-slate-200 rounded tabular-nums text-slate-600 focus:outline-none focus:border-teal-600"
                        />
                      </td>
                      <td className="py-2 px-2 space-y-1">
                        <input
                          type="text"
                          value={item.title}
                          onChange={(e) => updateLineItem(idx, { title: e.target.value })}
                          placeholder="مثلاً: تسمه چمفر (FORZA 4PL * 9160 * 755)"
                          className="w-full px-2 py-1 border border-slate-300 rounded focus:outline-none focus:border-teal-600"
                        />
                        <div className="grid grid-cols-3 gap-1">
                          <input
                            type="text"
                            value={item.brand || ''}
                            onChange={(e) => updateLineItem(idx, { brand: e.target.value })}
                            placeholder="برند"
                            className="px-1.5 py-0.5 text-[10.5px] border border-slate-200 rounded text-slate-600"
                          />
                          <input
                            type="text"
                            value={item.size || ''}
                            onChange={(e) => updateLineItem(idx, { size: e.target.value })}
                            placeholder="سایز"
                            className="px-1.5 py-0.5 text-[10.5px] border border-slate-200 rounded text-slate-600"
                          />
                          <input
                            type="text"
                            value={item.technicalSpecs || ''}
                            onChange={(e) => updateLineItem(idx, { technicalSpecs: e.target.value })}
                            placeholder="مشخصات فنی"
                            className="px-1.5 py-0.5 text-[10.5px] border border-slate-200 rounded text-slate-600"
                          />
                        </div>
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={item.quantity}
                          onChange={(e) =>
                            updateLineItem(idx, { quantity: Math.max(0, Number(e.target.value) || 0) })
                          }
                          className="w-full px-2 py-1 border border-slate-300 rounded tabular-nums text-center focus:outline-none focus:border-teal-600"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="text"
                          value={item.unit}
                          onChange={(e) => updateLineItem(idx, { unit: e.target.value })}
                          placeholder="حلقه / عدد"
                          className="w-full px-2 py-1 border border-slate-300 rounded text-center focus:outline-none focus:border-teal-600"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min={0}
                          value={item.unitPrice}
                          onChange={(e) =>
                            updateLineItem(idx, {
                              unitPrice: Math.max(0, Number(e.target.value) || 0),
                              priceSource: 'manual',
                            })
                          }
                          placeholder="ورود قیمت واحد"
                          className="w-full px-2 py-1 border border-teal-400 bg-teal-50/30 rounded tabular-nums text-left font-semibold focus:outline-none focus:border-teal-600"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={item.discountPercent || 0}
                          onChange={(e) =>
                            updateLineItem(idx, {
                              discountPercent: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                            })
                          }
                          className="w-full px-1.5 py-1 border border-slate-300 rounded tabular-nums text-center focus:outline-none focus:border-teal-600"
                        />
                      </td>
                      <td className="py-2 px-2 text-left font-bold text-slate-900 tabular-nums">
                        {formatPersianNumber(computeLineNet(item))}
                      </td>
                      <td className="py-2 px-2 text-center">
                        <button
                          type="button"
                          onClick={() => removeLineItem(idx)}
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="حذف ردیف"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Additions, Discount, Notes & Live Summary */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-1">
              <div className="lg:col-span-7 space-y-2.5 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">
                      اضافات (حمل / بسته‌بندی و...)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={draftAdditions}
                      onChange={(e) => setDraftAdditions(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">تخفیف کل</label>
                    <input
                      type="number"
                      min={0}
                      value={draftDiscount}
                      onChange={(e) => setDraftDiscount(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-teal-600"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">
                    توضیحات درج‌شده روی پیش‌فاکتور
                  </label>
                  <textarea
                    rows={2}
                    value={draftNotes}
                    onChange={(e) => setDraftNotes(e.target.value)}
                    placeholder="مثلاً: پرداخت نقدی، تحویل درب انبار یزد، مدت اعتبار پیش‌فاکتور..."
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-md p-3.5 text-xs space-y-1.5 tabular-nums">
                <div className="flex justify-between text-slate-600">
                  <span>جمع کل کالاها:</span>
                  <span className="font-semibold">{formatPersianNumber(liveTotals.subtotal)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>
                    مالیات و عوارض ({toPersianDigits(draftTaxEnabled ? draftTaxPercent : 0)}٪):
                  </span>
                  <span className="font-semibold">{formatPersianNumber(liveTotals.taxAmount)}</span>
                </div>
                <div className="flex justify-between text-sm font-extrabold text-slate-950 pt-2 border-t border-slate-200">
                  <span>مبلغ قابل پرداخت:</span>
                  <span>
                    {formatPersianNumber(liveTotals.payableAmount)}{' '}
                    {draftCurrency === 'TOMAN' ? 'تومان' : 'ریال'}
                  </span>
                </div>
                <div className="text-[11px] text-slate-600 pt-1">
                  به حروف: {numberToPersianWords(liveTotals.payableAmount, draftCurrency)}
                </div>
              </div>
            </div>
          </div>

          {/* Section 3: Live Printable Official Document Preview */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-bold text-slate-900">
                  ۴. پیش‌نمایش زنده سند رسمی ({sellerProfile.name})
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  پیش‌فاکتور همواره بدون مهر چاپ و به مشتری نمایش داده می‌شود؛ مهر فقط پس از پرداخت روی
                  فاکتور نهایی در صورت انتخاب شما درج می‌گردد.
                </p>
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
                <button
                  type="button"
                  onClick={() => setPreviewDocMode('proforma')}
                  className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                    previewDocMode === 'proforma'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  پیش‌فاکتور (بدون مهر)
                </button>
                <button
                  type="button"
                  disabled={!isFinalIssued}
                  onClick={() => setPreviewDocMode('final_invoice')}
                  className={`px-3 py-1 text-xs font-medium rounded ${
                    !isFinalIssued
                      ? 'text-slate-400 cursor-not-allowed'
                      : previewDocMode === 'final_invoice'
                        ? 'bg-white text-emerald-700 shadow-sm cursor-pointer'
                        : 'text-slate-600 hover:text-slate-900 cursor-pointer'
                  }`}
                >
                  فاکتور فروش نهایی
                </button>
              </div>
            </div>

            <OfficialProformaDocument
              proforma={livePreviewProforma}
              seller={sellerProfile}
              mode={previewDocMode}
              includeStamp={previewDocMode === 'final_invoice' && includeStampDraft}
              printable={!showCustomerPanelModal}
            />
          </div>

          {/* Section 4: Activity Timeline */}
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <h3 className="text-xs font-bold text-slate-900 mb-3 flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-slate-500" />
              تاریخچه وضعیت و رویدادها
            </h3>
            <div className="space-y-2">
              {selectedProforma.timeline.map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-start justify-between gap-3 py-2 border-b border-slate-100 last:border-none text-xs"
                >
                  <div>
                    <div className="font-semibold text-slate-800">{ev.action}</div>
                    {ev.details && <div className="text-[11px] text-slate-500 mt-0.5">{ev.details}</div>}
                  </div>
                  <div className="text-[11px] text-slate-500 shrink-0 text-left tabular-nums">
                    <div>{ev.timestamp}</div>
                    <div className="text-[10px]">{ev.actor}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Customer Panel Live Preview Modal */}
        {showCustomerPanelModal && (
          <CustomerPanelPreviewModal
            proforma={livePreviewProforma}
            seller={sellerProfile}
            contact={linkedContact}
            onClose={() => setShowCustomerPanelModal(false)}
            onUpdated={onRefreshBootstrap}
            onShowToast={onShowToast}
          />
        )}
      </div>
    );
  }

  // ==================== LIST VIEW ====================
  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#f4f6f9]" dir="rtl">
      {/* Page Header */}
      <div className="bg-white border-b border-slate-200 px-6 py-4 flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-base font-bold text-slate-900">
            استعلام‌های سایت، پیش‌فاکتورها و فاکتورهای نهایی
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            دریافت درخواست محصول و تعداد از sanatpish.com · قیمت‌گذاری دستی یا بر پایه گرید · ارسال
            پیش‌فاکتور بدون مهر به پنل مشتری · صدور فاکتور نهایی پس از پرداخت
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => {
              exportProformasToExcel(proformas);
              onShowToast('فایل اکسل پیش‌فاکتورها با موفقیت آماده و دانلود شد.');
            }}
            className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4 text-[#009688]" />
            <span>خروجی اکسل پیش‌فاکتورها</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSellerForm(sellerProfile);
              setShowSellerSettingsModal(true);
            }}
            className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Settings className="w-4 h-4" />
            تنظیمات فروشنده ({sellerProfile.name}) و مهر
          </button>

          <button
            type="button"
            disabled={isSyncing}
            onClick={handleSyncFromSanatpish}
            className="px-3.5 py-2 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
            همگام‌سازی زنده از sanatpish.com
          </button>

          <button
            type="button"
            onClick={() => handleCreateNewProforma('manual')}
            className="px-4 py-2 text-xs font-semibold text-white bg-teal-600 rounded-md hover:bg-teal-700 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            ثبت استعلام / پیش‌فاکتور جدید
          </button>
        </div>
      </div>

      {/* Top Sub-tabs: Proformas vs Final Invoices + 15s Poller Status */}
      <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setListSubTab('proformas')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 cursor-pointer transition-colors ${
              listSubTab === 'proformas'
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            استعلام‌ها و پیش‌فاکتورها ({toPersianDigits(proformas.length)})
          </button>
          <button
            type="button"
            onClick={() => setListSubTab('final_invoices')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 cursor-pointer transition-colors ${
              listSubTab === 'final_invoices'
                ? 'bg-emerald-700 text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            فاکتورهای نهایی صادرشده ({toPersianDigits(finalInvoices.length)})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
          {syncState ? (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className={`w-2 h-2 rounded-full ${
                    syncState.isPaused
                      ? 'bg-amber-500'
                      : syncState.consecutiveFailures > 0
                        ? 'bg-rose-500'
                        : 'bg-emerald-500'
                  }`}
                />
                {syncState.isPaused
                  ? 'پولر ۱۵ ثانیه‌ای مکث‌شده'
                  : `بررسی خودکار هر ${toPersianDigits(syncState.intervalSeconds)} ثانیه فعال`}
              </span>
              {syncState.lastPollAt && (
                <span className="tabular-nums text-slate-500">
                  آخرین بررسی: {syncState.lastPollAt}
                </span>
              )}
              <button
                type="button"
                disabled={isTogglingPolling}
                onClick={handleTogglePolling}
                className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                {syncState.isPaused ? (
                  <>
                    <Play className="w-3 h-3 text-emerald-600" />
                    ادامه پولر
                  </>
                ) : (
                  <>
                    <Pause className="w-3 h-3 text-amber-600" />
                    مکث پولر
                  </>
                )}
              </button>
            </>
          ) : (
            sanatpishConfig.lastSyncMessage && (
              <span>{sanatpishConfig.lastSyncMessage}</span>
            )
          )}
        </div>
      </div>

      {/* Filter & Search Toolbar (only for Proformas sub-tab) */}
      {listSubTab === 'proformas' && (
        <div className="px-6 py-3 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
            {(
              [
                { id: 'all', label: 'همه' },
                { id: 'inquiry_new', label: 'استعلام جدید' },
                { id: 'proforma_draft', label: 'پیش‌نویس' },
                { id: 'proforma_sent', label: 'در انتظار تایید' },
                { id: 'revision_requested', label: 'درخواست اصلاح' },
                { id: 'customer_approved', label: 'تاییدشده / سبد' },
                { id: 'payment_completed', label: 'پرداخت‌شده' },
                { id: 'final_invoice_issued', label: 'فاکتور نهایی' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}{' '}
                <span className="text-[11px] text-slate-400 tabular-nums">
                  ({toPersianDigits(counts[tab.id] || 0)})
                </span>
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجو بر اساس شماره، خریدار، شرکت یا کالا..."
              className="w-full pr-9 pl-3 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
            />
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto p-6">
        {listSubTab === 'final_invoices' ? (
          finalInvoices.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-12 text-center max-w-2xl mx-auto space-y-3">
              <Receipt className="w-11 h-11 text-slate-300 mx-auto" />
              <h2 className="text-sm font-bold text-slate-900">
                هنوز فاکتور نهایی مستقلی صادر نشده است
              </h2>
              <p className="text-xs text-slate-500 leading-6">
                پس از تایید پیش‌فاکتور و ثبت پرداخت مشتری در سایت یا شبیه‌ساز، گزینه «صدور فاکتور
                فروش نهایی» در پرونده پیش‌فاکتور فعال می‌شود و سند مستقل فاکتور نهایی با سریال و
                مهر اختیاری اینجا ثبت می‌گردد.
              </p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="py-3 px-4">سریال فاکتور نهایی</th>
                      <th className="py-3 px-4">مرجع پیش‌فاکتور</th>
                      <th className="py-3 px-4">خریدار / شرکت</th>
                      <th className="py-3 px-4">روش تسویه</th>
                      <th className="py-3 px-4 text-left">مبلغ نهایی</th>
                      <th className="py-3 px-4">تاریخ صدور</th>
                      <th className="py-3 px-4">مهر</th>
                      <th className="py-3 px-4">انتشار در سایت</th>
                      <th className="py-3 px-4 text-left">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {finalInvoices.map((inv) => (
                      <tr key={inv.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-bold text-emerald-800 tabular-nums whitespace-nowrap">
                          #{toPersianDigits(inv.invoiceSerial)}
                        </td>
                        <td className="py-3 px-4 text-slate-700 tabular-nums whitespace-nowrap">
                          پیش‌فاکتور #{toPersianDigits(inv.proformaSerial)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">
                            {inv.buyer.companyName || inv.buyer.name}
                          </div>
                          {inv.paymentReference && (
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              پیگیری: {inv.paymentReference}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                          {PAYMENT_LABELS[inv.paymentMethod] || inv.paymentMethod}
                        </td>
                        <td className="py-3 px-4 text-left font-bold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatPersianNumber(inv.payableAmount)}{' '}
                          {inv.currency === 'TOMAN' ? 'تومان' : 'ریال'}
                        </td>
                        <td className="py-3 px-4 text-slate-600 tabular-nums whitespace-nowrap">
                          {toPersianDigits(inv.issueDateJalali)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`text-[11px] font-semibold ${
                              inv.includeStamp ? 'text-emerald-700' : 'text-slate-500'
                            }`}
                          >
                            {inv.includeStamp ? 'با مهر فروشنده' : 'بدون مهر'}
                          </span>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`text-[11px] font-medium px-2 py-0.5 rounded ${
                              inv.publishedToSiteStatus === 'published'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {inv.publishedToSiteStatus === 'published'
                              ? 'منتشرشده در سایت'
                              : 'در انتظار اتصال API فاکتور نهایی سایت'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-left whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setViewingFinalInvoice(inv)}
                            className="px-2.5 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 cursor-pointer"
                          >
                            مشاهده و چاپ فاکتور
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )
        ) : filteredProformas.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-12 text-center max-w-2xl mx-auto space-y-4">
            <FileText className="w-11 h-11 text-slate-300 mx-auto" />
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-slate-900">
                هنوز استعلام یا پیش‌فاکتوری ثبت نشده است
              </h2>
              <p className="text-xs text-slate-500 leading-6">
                استعلام‌های ثبت‌شده توسط مشتریان در سایت sanatpish.com پس از همگام‌سازی یا ارسال وب‌هوک
                اینجا ظاهر می‌شوند. همچنین می‌توانید همین الان به‌صورت دستی یک استعلام یا پیش‌فاکتور جدید
                ایجاد و قیمت‌گذاری کنید.
              </p>
            </div>
            <div className="flex items-center justify-center gap-3 flex-wrap pt-2">
              <button
                type="button"
                onClick={handleSyncFromSanatpish}
                disabled={isSyncing}
                className="px-4 py-2 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
                دریافت استعلام‌ها از sanatpish.com
              </button>
              <button
                type="button"
                onClick={() => handleCreateNewProforma('manual')}
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-600 rounded-md hover:bg-teal-700 flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                ایجاد اولین پیش‌فاکتور
              </button>
            </div>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-3 px-4">سریال</th>
                    <th className="py-3 px-4">خریدار / شرکت</th>
                    <th className="py-3 px-4">اقلام درخواستی</th>
                    <th className="py-3 px-4">شرایط پرداخت مجاز</th>
                    <th className="py-3 px-4 text-left">مبلغ قابل پرداخت</th>
                    <th className="py-3 px-4">اعتبار تا</th>
                    <th className="py-3 px-4">وضعیت چرخه</th>
                    <th className="py-3 px-4 text-left">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProformas.map((p) => {
                    const st = STATUS_META[p.status] || STATUS_META.proforma_draft;
                    return (
                      <tr
                        key={p.id}
                        onClick={() => openProformaEditor(p)}
                        className="hover:bg-slate-50 cursor-pointer transition-colors"
                      >
                        <td className="py-3 px-4 font-bold text-slate-900 tabular-nums whitespace-nowrap">
                          #{toPersianDigits(p.proformaSerial)}
                          {p.finalInvoiceSerial && (
                            <div className="text-[10.5px] font-medium text-emerald-700">
                              فاکتور #{toPersianDigits(p.finalInvoiceSerial)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">
                            {p.buyer.companyName || p.buyer.name}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {p.buyer.companyName && p.buyer.name !== p.buyer.companyName
                              ? `${p.buyer.name} · `
                              : ''}
                            {p.source === 'website_sanatpish' ? 'وب‌سایت' : 'دستی CRM'}
                            {p.assignedExpert ? ` · ${p.assignedExpert}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 max-w-xs">
                          <div className="truncate text-slate-800">
                            {p.items.map((it) => `${it.title || 'کالا'} (${toPersianDigits(it.quantity)})`).join('، ') || '—'}
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            {toPersianDigits(p.items.length)} ردیف کالا
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                          {(p.allowedPaymentMethods || ['cash'])
                            .map((m) => PAYMENT_LABELS[m])
                            .join(' / ')}
                        </td>
                        <td className="py-3 px-4 text-left font-bold text-slate-900 tabular-nums whitespace-nowrap">
                          {p.payableAmount > 0
                            ? `${formatPersianNumber(p.payableAmount)} ${
                                p.currency === 'TOMAN' ? 'تومان' : 'ریال'
                              }`
                            : 'در انتظار قیمت‌گذاری'}
                        </td>
                        <td className="py-3 px-4 text-slate-600 tabular-nums whitespace-nowrap">
                          {toPersianDigits(p.validUntilJalali)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className={`font-semibold ${st.textColor}`}>{st.label}</span>
                        </td>
                        <td
                          className="py-3 px-4 text-left whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1.5">
                            {onOpenProformaDossier && (
                              <button
                                type="button"
                                onClick={() => onOpenProformaDossier(p.id)}
                                className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#1c2841] rounded hover:bg-[#27385a] cursor-pointer"
                              >
                                پرونده کامل
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openProformaEditor(p)}
                              className="px-2.5 py-1 text-[11px] font-semibold text-teal-700 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100 cursor-pointer"
                            >
                              قیمت‌گذاری
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteProforma(p.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                              title="حذف"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Standalone Final Invoice Viewer Modal */}
      {viewingFinalInvoice && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
          dir="rtl"
        >
          <div className="bg-white w-full max-w-5xl max-h-[92vh] rounded-lg border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-3 bg-emerald-900 text-white flex items-center justify-between gap-3 shrink-0">
              <div className="text-xs font-bold">
                فاکتور فروش نهایی شماره {toPersianDigits(viewingFinalInvoice.invoiceSerial)} (مرجع
                پیش‌فاکتور #{toPersianDigits(viewingFinalInvoice.proformaSerial)})
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1.5 text-xs font-semibold bg-white text-slate-900 rounded hover:bg-slate-100 flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  چاپ / دانلود PDF
                </button>
                <button
                  type="button"
                  onClick={() => setViewingFinalInvoice(null)}
                  className="p-1 rounded hover:bg-emerald-800 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-5 bg-[#f4f6f9]">
              <OfficialProformaDocument
                proforma={{
                  id: viewingFinalInvoice.proformaId,
                  proformaSerial: viewingFinalInvoice.proformaSerial,
                  finalInvoiceSerial: viewingFinalInvoice.invoiceSerial,
                  externalInquiryId: viewingFinalInvoice.externalInquiryId,
                  externalOrderId: viewingFinalInvoice.externalOrderId,
                  contactId: viewingFinalInvoice.contactId,
                  dealId: viewingFinalInvoice.dealId,
                  source: viewingFinalInvoice.source,
                  status: 'final_invoice_issued',
                  issueDateJalali: viewingFinalInvoice.issueDateJalali,
                  validUntilJalali: viewingFinalInvoice.issueDateJalali,
                  validityDays: 0,
                  buyer: viewingFinalInvoice.buyer,
                  items: viewingFinalInvoice.items,
                  subtotal: viewingFinalInvoice.subtotal,
                  additions: viewingFinalInvoice.additions,
                  discount: viewingFinalInvoice.discount,
                  taxEnabled: viewingFinalInvoice.taxEnabled,
                  taxPercent: viewingFinalInvoice.taxPercent,
                  taxAmount: viewingFinalInvoice.taxAmount,
                  payableAmount: viewingFinalInvoice.payableAmount,
                  currency: viewingFinalInvoice.currency,
                  salesTermMode: viewingFinalInvoice.paymentMethod === 'cash' ? 'cash' : 'non_cash',
                  allowedPaymentMethods: [viewingFinalInvoice.paymentMethod],
                  selectedPaymentMethod: viewingFinalInvoice.paymentMethod,
                  paymentReference: viewingFinalInvoice.paymentReference,
                  paidAmount: viewingFinalInvoice.paidAmount,
                  paidAt: viewingFinalInvoice.paidAt,
                  notes: viewingFinalInvoice.notes,
                  includeStampOnFinalInvoice: viewingFinalInvoice.includeStamp,
                  timeline: [],
                  createdAt: viewingFinalInvoice.createdAt,
                  updatedAt: viewingFinalInvoice.updatedAt,
                }}
                seller={sellerProfile}
                mode="final_invoice"
                includeStamp={viewingFinalInvoice.includeStamp}
                printable={true}
              />
            </div>
          </div>
        </div>
      )}

      {/* Seller Profile & Digital Stamp Settings Modal */}
      {showSellerSettingsModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          dir="rtl"
        >
          <div className="bg-white w-full max-w-2xl max-h-[90vh] rounded-lg border border-slate-200 shadow-xl flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  تنظیمات مشخصات فروشنده، مالیات، اعتبار و مهر فاکتور نهایی
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  اطلاعات پیش‌فرض بر اساس الگوی «قطعه سرام» تنظیم شده و کاملاً قابل ویرایش است.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSellerSettingsModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">نام فروشنده</label>
                  <input
                    type="text"
                    value={sellerForm.name}
                    onChange={(e) => setSellerForm((p) => ({ ...p, name: e.target.value }))}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">شناسه ملی</label>
                  <input
                    type="text"
                    value={sellerForm.nationalId}
                    onChange={(e) => setSellerForm((p) => ({ ...p, nationalId: e.target.value }))}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-md tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">شماره اقتصادی</label>
                  <input
                    type="text"
                    value={sellerForm.economicCode}
                    onChange={(e) => setSellerForm((p) => ({ ...p, economicCode: e.target.value }))}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-md tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">شماره ثبت / شماره ملی</label>
                  <input
                    type="text"
                    value={sellerForm.registrationOrNationalNo}
                    onChange={(e) =>
                      setSellerForm((p) => ({ ...p, registrationOrNationalNo: e.target.value }))
                    }
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-md tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">کد پستی</label>
                  <input
                    type="text"
                    value={sellerForm.postalCode}
                    onChange={(e) => setSellerForm((p) => ({ ...p, postalCode: e.target.value }))}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-md tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">تلفن</label>
                  <input
                    type="text"
                    value={sellerForm.phone}
                    onChange={(e) => setSellerForm((p) => ({ ...p, phone: e.target.value }))}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-md tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">فکس</label>
                  <input
                    type="text"
                    value={sellerForm.fax}
                    onChange={(e) => setSellerForm((p) => ({ ...p, fax: e.target.value }))}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-md tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">
                    پیش‌فرض مدت اعتبار پیش‌فاکتور (روز)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    value={sellerForm.defaultValidityDays}
                    onChange={(e) =>
                      setSellerForm((p) => ({
                        ...p,
                        defaultValidityDays: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-md tabular-nums"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-slate-600 mb-1">نشانی فروشنده</label>
                  <input
                    type="text"
                    value={sellerForm.address}
                    onChange={(e) => setSellerForm((p) => ({ ...p, address: e.target.value }))}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              {/* Defaults: VAT & Serials */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-md flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium">
                    <input
                      type="checkbox"
                      checked={sellerForm.defaultTaxEnabled}
                      onChange={(e) =>
                        setSellerForm((p) => ({ ...p, defaultTaxEnabled: e.target.checked }))
                      }
                      className="w-4 h-4 accent-teal-600"
                    />
                    مالیات پیش‌فرض
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={sellerForm.defaultTaxPercent}
                    onChange={(e) =>
                      setSellerForm((p) => ({
                        ...p,
                        defaultTaxPercent: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="w-14 px-1.5 py-1 text-center border border-slate-300 rounded bg-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">شماره سریال بعدی پیش‌فاکتور</label>
                  <input
                    type="number"
                    min={1}
                    value={sellerForm.nextProformaSerial}
                    onChange={(e) =>
                      setSellerForm((p) => ({
                        ...p,
                        nextProformaSerial: Math.max(1, Number(e.target.value) || 1),
                      }))
                    }
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-md tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">شماره سریال بعدی فاکتور نهایی</label>
                  <input
                    type="number"
                    min={1}
                    value={sellerForm.nextInvoiceSerial}
                    onChange={(e) =>
                      setSellerForm((p) => ({
                        ...p,
                        nextInvoiceSerial: Math.max(1, Number(e.target.value) || 1),
                      }))
                    }
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-md tabular-nums"
                  />
                </div>
              </div>

              {/* Stamp Upload (strictly ONLY for Final Invoice!) */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900">تصویر مهر دیجیتال فروشنده (اختیاری)</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      این مهر هرگز روی پیش‌فاکتور درج نمی‌شود و صرفاً در صورت فعال‌سازی هنگام صدور فاکتور
                      نهایی نمایش داده می‌شود.
                    </div>
                  </div>
                  <label className="px-3 py-1.5 text-xs font-semibold text-teal-700 bg-white border border-teal-300 rounded-md hover:bg-teal-50 cursor-pointer inline-flex items-center gap-1.5 shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    آپلود تصویر مهر
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleStampFileChange}
                      className="hidden"
                    />
                  </label>
                </div>

                {sellerForm.stampImageDataUrl && (
                  <div className="flex items-center justify-between bg-white border border-slate-200 rounded p-2.5">
                    <img
                      src={sellerForm.stampImageDataUrl}
                      alt="پیش‌نمایش مهر فروشنده"
                      referrerPolicy="no-referrer"
                      className="h-14 object-contain"
                    />
                    <button
                      type="button"
                      onClick={() => setSellerForm((p) => ({ ...p, stampImageDataUrl: '' }))}
                      className="text-[11px] text-rose-600 hover:underline cursor-pointer"
                    >
                      حذف تصویر مهر
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSellerSettingsModal(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={isSavingSeller}
                onClick={handleSaveSellerProfile}
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-600 rounded-md hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
              >
                {isSavingSeller ? 'در حال ذخیره...' : 'ذخیره تنظیمات فروشنده'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
