import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Plus,
  Info,
  Calendar,
  User,
  Users,
  Lock,
  Search,
  Check,
  ChevronDown,
  Layers,
  CreditCard,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import {
  Stage,
  Deal,
  Pipeline,
  BuyerInfo,
  DealProduct,
  ContactItem,
  PriceList,
  PriceListItem,
  PaymentMethodType,
} from '../types';
import { toPersianDigits, formatCurrency, formatIRR } from '../utils/persian';
import DealProductTable, {
  ProductTableRow,
  calculateRowFinalPrice,
} from './DealProductTable';

interface DealModalProps {
  isOpen: boolean;
  onClose: () => void;
  stages: Stage[];
  pipelines?: Pipeline[];
  selectedPipelineId?: string;
  onSaveDeal: (dealData: Partial<Deal>) => void;
  initialDeal?: Deal | null;
  contacts?: ContactItem[];
  priceLists?: PriceList[];
  priceListItems?: PriceListItem[];
  salesReps?: string[];
}

export const PRESET_CONTACTS: BuyerInfo[] = [];

export default function DealModal({
  isOpen,
  onClose,
  stages,
  pipelines = [],
  selectedPipelineId = 'pipeline-sms',
  onSaveDeal,
  initialDeal,
  contacts = [],
  priceLists = [],
  priceListItems = [],
  salesReps = [],
}: DealModalProps) {
  const defaultOwner = salesReps[0] || 'مدیر سیستم';
  // Left Column Tabs: 'buyer' | 'products' (Images 1 & 2)
  const [activeLeftTab, setActiveLeftTab] = useState<'buyer' | 'products'>('buyer');

  // Right Column: Deal Core Fields
  const [title, setTitle] = useState('معامله جدید');
  const [isTitleManual, setIsTitleManual] = useState(false);
  const [customerSearchQuery, setCustomerSearchQuery] = useState('');
  const [selectedBuyer, setSelectedBuyer] = useState<BuyerInfo | null>(null);
  const [selectedContactId, setSelectedContactId] = useState<string | undefined>(undefined);
  const [selectedPriceListId, setSelectedPriceListId] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodType | ''>('');
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);
  const [companyName, setCompanyName] = useState('');
  const [amount, setAmount] = useState<number | string>(0);
  const [currency, setCurrency] = useState('');
  const [pipelineId, setPipelineId] = useState(selectedPipelineId);
  const [expectedCloseDate, setExpectedCloseDate] = useState('');
  const [stageIndex, setStageIndex] = useState(0);
  const [leadSource, setLeadSource] = useState('پیامک');
  const [owner, setOwner] = useState(defaultOwner);
  const [relatedUser, setRelatedUser] = useState('انتخاب کاربر مرتبط...');
  const [nextActivityNote, setNextActivityNote] = useState('');
  const [address, setAddress] = useState('');
  const [fieldOfActivity, setFieldOfActivity] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [visibility, setVisibility] = useState<'responsible_only' | 'all_users'>('responsible_only');

  // Left Column: Buyer Details Fields
  const [buyerMobile, setBuyerMobile] = useState('');
  const [buyerEmail, setBuyerEmail] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [buyerCategory1, setBuyerCategory1] = useState('یزد');
  const [buyerCategory2, setBuyerCategory2] = useState('تجهیزات پزشکی');
  const [sendSmsToBuyer, setSendSmsToBuyer] = useState(false);
  const [buyerCustomerCode, setBuyerCustomerCode] = useState('');
  const [buyerLandline, setBuyerLandline] = useState('');
  const [buyerDescription, setBuyerDescription] = useState('');
  const [buyerRole, setBuyerRole] = useState('');
  const [buyerFieldOfActivity, setBuyerFieldOfActivity] = useState('');

  // Products Tab (Image 2)
  const [productRows, setProductRows] = useState<ProductTableRow[]>([
    {
      id: 'row-1',
      title: '',
      description: '',
      quantity: 1,
      unit: 'عدد',
      unitPrice: 0,
      discount: 0,
      discountType: 'amount',
      tax: 10,
      finalPrice: 0,
    },
  ]);
  const [overallDiscount, setOverallDiscount] = useState<number>(0);

  const dropdownRef = useRef<HTMLDivElement>(null);

  // Active stages based on current pipeline
  const activeStages = React.useMemo(() => {
    const pipe = pipelines.find((p) => p.id === pipelineId);
    if (pipe && pipe.stages && pipe.stages.length > 0) {
      return pipe.stages;
    }
    return stages.length > 0
      ? stages
      : [
          { id: 'lead', title: 'ثبت درخواست', order: 1 },
          { id: 'contact', title: 'تماس اولیه', order: 2 },
          { id: 'quote', title: 'پیش فاکتور', order: 3 },
          { id: 'finance', title: 'تایید مالی', order: 4 },
          { id: 'won', title: 'فروش موفق', order: 5 },
        ];
  }, [pipelines, pipelineId, stages]);

  // Merge real contacts from backend with fallback presets
  const searchableContacts = React.useMemo(() => {
    if (contacts && contacts.length > 0) {
      return contacts.map((c) => ({
        id: c.id,
        name: c.name,
        company: c.companyName || (c.type === 'company' ? c.name : undefined),
        mobile: c.mobile,
        phone: c.phone,
        landline: c.phone,
        email: c.email,
        customerCode: c.customerCode,
        fieldOfActivity: c.fieldOfActivity,
        role: c.role,
        owner: c.owner,
        categories: c.city ? [c.city] : [],
        rawContact: c,
      }));
    }
    return PRESET_CONTACTS.map((p) => ({ ...p, rawContact: undefined as ContactItem | undefined }));
  }, [contacts]);

  const activeContactRecord = React.useMemo(
    () => contacts.find((c) => c.id === selectedContactId),
    [contacts, selectedContactId]
  );

  const activePriceList = React.useMemo(
    () => priceLists.find((p) => p.id === selectedPriceListId && p.isActive) || undefined,
    [priceLists, selectedPriceListId]
  );

  // Sync state when modal opens or initialDeal changes
  useEffect(() => {
    if (initialDeal) {
      setTitle(initialDeal.title || '');
      setIsTitleManual(true);
      setCustomerSearchQuery(initialDeal.customerName || '');
      setCompanyName(initialDeal.companyName || '');
      setAmount(initialDeal.amount || 0);
      setCurrency(initialDeal.currency || '');
      setPipelineId(initialDeal.pipelineId || selectedPipelineId);
      setExpectedCloseDate(initialDeal.expectedCloseDate || '۱۴۰۵/۰۶/۳۱');
      setLeadSource(initialDeal.leadSource || 'پیامک');
      setOwner(initialDeal.owner || defaultOwner);
      setAddress(initialDeal.address || '');
      setFieldOfActivity(initialDeal.fieldOfActivity || '');
      setPostalCode(initialDeal.postalCode || '');
      setVisibility(initialDeal.visibilityPermission || 'responsible_only');
      setSelectedContactId(initialDeal.contactId);
      setSelectedPriceListId(initialDeal.priceListId || '');
      setPaymentMethod(initialDeal.paymentMethod || '');

      const foundStageIdx = activeStages.findIndex((s) => s.id === initialDeal.stageId);
      setStageIndex(foundStageIdx >= 0 ? foundStageIdx : 0);

      if (initialDeal.buyerInfo) {
        setSelectedBuyer(initialDeal.buyerInfo);
        setBuyerMobile(initialDeal.buyerInfo.mobile || '');
        setBuyerEmail(initialDeal.buyerInfo.email || '');
        setBuyerPhone(initialDeal.buyerInfo.phone || '');
        setBuyerCustomerCode(initialDeal.buyerInfo.customerCode || '');
        setBuyerLandline(initialDeal.buyerInfo.landline || '');
        setBuyerDescription(initialDeal.buyerInfo.description || '');
        setBuyerRole(initialDeal.buyerInfo.role || '');
        setBuyerFieldOfActivity(initialDeal.buyerInfo.fieldOfActivity || '');
      } else {
        const foundContact = searchableContacts.find(
          (c) => c.id === initialDeal.contactId || c.name === initialDeal.customerName
        );
        if (foundContact) {
          setSelectedBuyer(foundContact);
          setSelectedContactId(foundContact.id);
          if (!initialDeal.priceListId && foundContact.rawContact?.priceListId) {
            setSelectedPriceListId(foundContact.rawContact.priceListId);
          }
          setBuyerMobile(foundContact.mobile || '');
          setBuyerPhone(foundContact.phone || '');
          setBuyerLandline(foundContact.landline || '');
          setBuyerCustomerCode(foundContact.customerCode || '');
          setBuyerRole(foundContact.role || '');
          setBuyerFieldOfActivity(foundContact.fieldOfActivity || '');
        } else {
          setSelectedBuyer({
            name: initialDeal.customerName,
            company: initialDeal.companyName,
            mobile: initialDeal.phone,
          });
          setBuyerMobile(initialDeal.phone || '');
        }
      }

      if (initialDeal.productList && initialDeal.productList.length > 0) {
        const convertedRows: ProductTableRow[] = initialDeal.productList.map((p, idx) => ({
          id: p.id || `row-${idx}`,
          title: p.title || '',
          description: p.description || '',
          quantity: p.quantity || 1,
          unit: p.unit || 'عدد',
          unitPrice: p.price || 0,
          discount: p.discount || 0,
          discountType: p.discountType || 'amount',
          tax: p.tax !== undefined ? p.tax : 10,
          finalPrice: p.finalPrice || (p.price || 0) * (p.quantity || 1),
        }));
        setProductRows(convertedRows);
      }
    } else {
      // Clean New Deal
      setSelectedBuyer(null);
      setSelectedContactId(undefined);
      setSelectedPriceListId('');
      setPaymentMethod('');
      setTitle('معامله جدید');
      setIsTitleManual(false);
      setCustomerSearchQuery('');
      setCompanyName('');
      setAmount(0);
      setCurrency('');
      setPipelineId(selectedPipelineId);
      setExpectedCloseDate('');
      setStageIndex(0);
      setLeadSource('پیامک');
      setOwner(defaultOwner);
      setNextActivityNote('');
      setAddress('');
      setFieldOfActivity('');
      setPostalCode('');
      setVisibility('responsible_only');
      setBuyerMobile('');
      setBuyerEmail('');
      setBuyerPhone('');
      setBuyerCustomerCode('');
      setBuyerLandline('');
      setBuyerDescription('');
      setBuyerRole('');
      setBuyerFieldOfActivity('');
      setActiveLeftTab('buyer');

      setProductRows([
        {
          id: 'row-1',
          title: '',
          description: '',
          quantity: 1,
          unit: 'عدد',
          unitPrice: 0,
          discount: 0,
          discountType: 'amount',
          tax: 10,
          finalPrice: 0,
        },
      ]);
      setOverallDiscount(0);
    }
  }, [initialDeal, isOpen, selectedPipelineId, activeStages, priceLists, searchableContacts]);

  // Click outside listener for customer autocomplete dropdown
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsCustomerDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  if (!isOpen) return null;

  // Filter contacts by search query
  const filteredContacts = searchableContacts.filter((c) => {
    const q = customerSearchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      (c.company && c.company.toLowerCase().includes(q)) ||
      (c.mobile && c.mobile.toLowerCase().includes(q)) ||
      (c.customerCode && c.customerCode.toLowerCase().includes(q))
    );
  });

  const recalculateRowsForPriceList = (targetPriceListId: string) => {
    if (!priceListItems.length) return;
    const nextRows = productRows.map((row) => {
      const matched = priceListItems.find(
        (it) => (row.sku && it.sku === row.sku) || it.title === row.title
      );
      if (!matched) return row;
      const rawPrice = matched.prices?.[targetPriceListId];
      const newUnitPrice = rawPrice !== undefined && Number.isFinite(Number(rawPrice)) && Number(rawPrice) > 0 ? Number(rawPrice) : 0;
      const updated = { ...row, unitPrice: newUnitPrice };
      updated.finalPrice = calculateRowFinalPrice(updated);
      return updated;
    });
    setProductRows(nextRows);
    const subtotal = nextRows.reduce((sum, r) => sum + r.finalPrice, 0);
    if (subtotal > 0) {
      setAmount(Math.max(0, subtotal - (Number(overallDiscount) || 0)));
    }
  };

  const handleSelectContact = (contact: (typeof searchableContacts)[number]) => {
    setSelectedBuyer(contact);
    setSelectedContactId(contact.id);
    setCustomerSearchQuery(contact.name);
    if (contact.company) setCompanyName(contact.company);
    if (contact.mobile) setBuyerMobile(contact.mobile);
    if (contact.phone) setBuyerPhone(contact.phone);
    if (contact.landline) setBuyerLandline(contact.landline);
    if (contact.customerCode) setBuyerCustomerCode(contact.customerCode);
    if (contact.role) setBuyerRole(contact.role);
    if (contact.fieldOfActivity) setBuyerFieldOfActivity(contact.fieldOfActivity);

    // Auto-apply customer's Grade price list & default payment method
    const raw = contact.rawContact;
    setSelectedPriceListId(raw?.priceListId || '');
    // Customer selection is not a payment choice; require the user to explicitly select a method later.
    setPaymentMethod('');

    setIsCustomerDropdownOpen(false);

    if (!isTitleManual) {
      setTitle(`معامله ${contact.name}`);
    }
  };

  const handleCreateNewPerson = () => {
    const name = customerSearchQuery.trim() || 'مشتری جدید';
    const newBuyer: BuyerInfo = {
      name,
      isNew: true,
      owner: defaultOwner,
    };
    setSelectedBuyer(newBuyer);
    setSelectedContactId(undefined);
    setSelectedPriceListId('');
    setBuyerMobile('');
    setBuyerEmail('');
    setBuyerPhone('');
    setBuyerCustomerCode('');
    setBuyerLandline('');
    setBuyerDescription('');
    setBuyerRole('');
    setBuyerFieldOfActivity('');
    setIsCustomerDropdownOpen(false);

    if (!isTitleManual) {
      setTitle(`معامله ${name}`);
    }
  };

  const handleClearSelectedBuyer = () => {
    setSelectedBuyer(null);
    setSelectedContactId(undefined);
    setSelectedPriceListId('');
    setCustomerSearchQuery('');
    setCompanyName('');
    setBuyerMobile('');
    setBuyerEmail('');
    setBuyerPhone('');
    setBuyerCustomerCode('');
    setBuyerLandline('');
    setBuyerDescription('');
    setBuyerRole('');
    setBuyerFieldOfActivity('');
    if (!isTitleManual) {
      setTitle('معامله جدید');
    }
  };

  // Credit / payment check for selected customer
  const allowedMethods: PaymentMethodType[] = activeContactRecord?.paymentProfile?.allowedMethods || [
    'cash',
    'credit',
    'check',
  ];
  const isSelectedMethodNotAllowed =
    !!activeContactRecord && Boolean(paymentMethod) && !allowedMethods.includes(paymentMethod as PaymentMethodType);
  const creditLimit = activeContactRecord?.paymentProfile?.creditLimit || 0;
  const creditUsed = activeContactRecord?.paymentProfile?.creditUsed || 0;
  const remainingCredit = Math.max(0, creditLimit - creditUsed);
  const isCreditLimitExceeded =
    paymentMethod === 'credit' &&
    !!activeContactRecord &&
    Number(amount) > 0 &&
    Number(amount) > remainingCredit;

  // Submit Deal
  const handleSave = (isWon: boolean) => {
    if (!currency) return;
    const customerDisplayName =
      selectedBuyer?.name || customerSearchQuery.trim() || 'مشتری بدون نام';
    const chosenStage = isWon
      ? activeStages[activeStages.length - 1]
      : activeStages[stageIndex] || activeStages[0];

    const currentPipe = pipelines.find((p) => p.id === pipelineId);

    const fullBuyerInfo: BuyerInfo = {
      name: customerDisplayName,
      company: companyName,
      mobile: buyerMobile,
      email: buyerEmail,
      phone: buyerPhone,
      categories: [buyerCategory1, buyerCategory2].filter(Boolean),
      sendSms: sendSmsToBuyer,
      customerCode: buyerCustomerCode,
      landline: buyerLandline,
      description: buyerDescription,
      role: buyerRole,
      fieldOfActivity: buyerFieldOfActivity,
      owner: owner,
      isNew: selectedBuyer?.isNew,
    };

    const validProducts: DealProduct[] = productRows
      .filter((r) => r.title.trim() !== '' || r.unitPrice > 0)
      .map((r) => ({
        id: r.id,
        title: r.title || 'محصول بدون عنوان',
        price: r.unitPrice,
        quantity: r.quantity,
        unit: r.unit,
        description: r.description,
        discount: r.discount,
        discountType: r.discountType,
        tax: r.tax,
        finalPrice: r.finalPrice,
      }));

    onSaveDeal({
      id: initialDeal?.id,
      contactId: selectedContactId,
      priceListId: activePriceList?.id || selectedPriceListId || undefined,
      gradeCode: activePriceList?.code,
      paymentMethod: paymentMethod || undefined,
      title: title.trim() || `معامله ${customerDisplayName}`,
      customerName: customerDisplayName,
      companyName: companyName.trim(),
      amount: Number(amount) || 0,
      currency,
      stageId: chosenStage.id,
      stageName: chosenStage.title,
      pipelineId,
      pipelineName: currentPipe?.name || 'کاریز پیامکی',
      status: isWon ? 'Won' : 'Pending',
      hasWarning: !isWon && !nextActivityNote,
      warningReason: nextActivityNote ? undefined : 'فعالیتی برای این معامله ثبت نشده است.',
      expectedCloseDate,
      owner,
      leadSource,
      relatedUsers: [relatedUser],
      nextActivityNote,
      address,
      fieldOfActivity,
      postalCode,
      visibilityPermission: visibility,
      buyerInfo: fullBuyerInfo,
      productList: validProducts,
      products:
        validProducts.map((p) => p.title).join('، ') || (initialDeal?.products || ''),
    });

    onClose();
  };

  const isFullScreen = activeLeftTab === 'products';

  return (
    <div
      className={
        isFullScreen
          ? 'fixed inset-0 z-50 flex flex-col bg-white overflow-hidden font-sans'
          : 'fixed inset-0 z-50 flex items-center justify-center bg-crm-g900/60 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto font-sans'
      }
      dir="rtl"
    >
      <div
        className={
          isFullScreen
            ? 'w-full h-full flex flex-col bg-white text-right overflow-hidden'
            : 'bg-white rounded-xl shadow-2xl border border-crm-g200 w-full max-w-5xl my-auto overflow-hidden flex flex-col max-h-[94vh] animate-in fade-in zoom-in-98 duration-150 text-right'
        }
      >
        {/* Modal Header (Images 1 & 2: always 'افزودن معامله') */}
        <div className="px-6 py-3.5 border-b border-crm-g200 flex items-center justify-between bg-white shrink-0">
          <h2 className="text-sm font-bold text-crm-g900 select-none">
            افزودن معامله
          </h2>
          <button
            onClick={onClose}
            className="text-crm-g400 hover:text-crm-g600 p-1 rounded-md hover:bg-crm-g100 transition-colors cursor-pointer"
            title="بستن"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body: Two Columns (Images 1 & 2) */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-crm-g200">
          {/* ================= RIGHT COLUMN: Deal Core Fields (Images 1 & 2) ================= */}
          <div
            className={
              isFullScreen
                ? 'lg:col-span-4 p-5 space-y-4 text-xs overflow-y-auto'
                : 'lg:col-span-5 p-5 space-y-4 text-xs overflow-y-auto'
            }
          >
            {/* 1. نام خانوادگی (Search + Autocomplete) */}
            <div className="relative" ref={dropdownRef}>
              <label className="block text-crm-g700 font-bold mb-1.5">نام خانوادگی</label>

              {selectedBuyer ? (
                /* Selected Contact Pill (Image 1 & 2) */
                <div className="flex items-center justify-between border border-crm-g300 rounded-md p-2 bg-crm-g50">
                  <div className="flex items-center gap-2 overflow-hidden text-ellipsis whitespace-nowrap">
                    <button
                      type="button"
                      onClick={handleClearSelectedBuyer}
                      className="text-crm-danger hover:text-crm-danger p-0.5 rounded cursor-pointer shrink-0"
                      title="حذف و تغییر مخاطب"
                    >
                      <X className="w-4 h-4" />
                    </button>
                    <span className="font-bold text-crm-g800 text-xs truncate">
                      {selectedBuyer.name}
                    </span>
                    {selectedBuyer.isNew ? (
                      <span className="bg-crm-info text-white text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0">
                        جدید
                      </span>
                    ) : (
                      selectedBuyer.owner && (
                        <span className="text-crm-g500 text-[11px] truncate">
                          [مسئول: {selectedBuyer.owner}]
                        </span>
                      )
                    )}
                  </div>
                </div>
              ) : (
                /* Live Search Input */
                <div className="relative">
                  <input
                    type="text"
                    value={customerSearchQuery}
                    onChange={(e) => {
                      setCustomerSearchQuery(e.target.value);
                      setIsCustomerDropdownOpen(true);
                    }}
                    onFocus={() => setIsCustomerDropdownOpen(true)}
                    placeholder="جستجو یا ایجاد نام شخص..."
                    className="w-full p-2.5 bg-white border border-crm-g300 rounded-md focus:outline-none focus:border-crm-brand-hover focus:ring-1 focus:ring-crm-brand text-xs"
                  />
                  <Search className="w-4 h-4 text-crm-g400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />

                  {/* Autocomplete Dropdown */}
                  {isCustomerDropdownOpen && (
                    <div className="absolute top-full right-0 left-0 mt-1 bg-white border border-crm-g200 rounded-md shadow-xl z-50 max-h-56 overflow-y-auto divide-y divide-crm-g100">
                      {filteredContacts.map((c) => (
                        <div
                          key={c.id || c.name}
                          onClick={() => handleSelectContact(c)}
                          className="p-2.5 hover:bg-crm-brand-soft cursor-pointer transition-colors text-right"
                        >
                          <div className="font-bold text-crm-g800 text-xs">
                            {c.name} {c.company ? `(${c.company})` : ''}
                          </div>
                          <div className="text-[11px] text-crm-g500 mt-0.5 flex items-center justify-between">
                            <span>مسئول: {c.owner || defaultOwner}</span>
                            {c.mobile && <span className="font-mono">{c.mobile}</span>}
                          </div>
                        </div>
                      ))}

                      {customerSearchQuery.trim() && (
                        <div
                          onClick={handleCreateNewPerson}
                          className="p-2.5 bg-crm-brand-soft/60 hover:bg-crm-brand-soft/80 cursor-pointer text-crm-brand-hover text-xs font-bold flex items-center gap-1.5"
                        >
                          <Plus className="w-4 h-4" />
                          <span>ایجاد شخص با عنوان "{customerSearchQuery.trim()}"</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 2. نام شرکت (Image 1 & 2) */}
            <div>
              <label className="block text-crm-g700 font-bold mb-1.5">نام شرکت</label>
              <input
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="نام شرکت یا سازمان خریدار"
                className="w-full p-2.5 bg-white border border-crm-g300 rounded-md focus:outline-none focus:border-crm-brand-hover focus:ring-1 focus:ring-crm-brand text-xs"
              />
            </div>

            {/* 3. عنوان معامله (Image 1 & 2) */}
            <div>
              <label className="block text-crm-g700 font-bold mb-1.5">عنوان معامله</label>
              <input
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setIsTitleManual(true);
                }}
                placeholder="معامله جدید"
                className="w-full p-2.5 bg-white border border-crm-g300 rounded-md focus:outline-none focus:border-crm-brand-hover focus:ring-1 focus:ring-crm-brand text-xs font-semibold"
              />
            </div>

            {/* 4. مبلغ حدودی معامله + پیوند افزودن محصول (Image 1 & 2) */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-crm-g700 font-bold">مبلغ حدودی معامله</label>
                <button
                  type="button"
                  onClick={() => setActiveLeftTab('products')}
                  className="text-crm-info hover:text-crm-info hover:underline font-bold text-[11px] cursor-pointer"
                >
                  افزودن محصول
                </button>
              </div>
              <div className="flex rounded-md border border-crm-g300 overflow-hidden focus-within:border-crm-brand-hover focus-within:ring-1 focus-within:ring-crm-brand">
                <input
                  type="number"
                  value={amount === 0 ? '' : amount}
                  onChange={(e) => setAmount(e.target.value === '' ? 0 : Number(e.target.value))}
                  placeholder="۰"
                  className="flex-1 p-2.5 text-xs text-left font-mono outline-none"
                  dir="ltr"
                />
                <select
                  required
                  aria-label="واحد پول معامله"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="bg-crm-g50 border-r border-crm-g300 px-3 text-xs font-semibold text-crm-g700 cursor-pointer outline-none"
                >
                  <option value="">انتخاب ارز</option>
                  <option value="IRR">IRR</option>
                  <option value="TOMAN">تومان</option>
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                </select>
              </div>
              {Number(amount) > 0 && (
                <div className="text-[11px] text-crm-g500 mt-1 font-mono tabular-nums">
                  {toPersianDigits(formatCurrency(Number(amount), currency))}
                </div>
              )}
              {!currency && <p role="status" className="mt-1 text-[11px] text-crm-warning">برای ذخیره معامله، ارز را صریحاً انتخاب کنید.</p>}
            </div>

            {/* 4.5 گرید لیست قیمت و روش پرداخت معامله (متصل به پروفایل مشتری) */}
            <div className="bg-crm-g50 border border-crm-g200 rounded-lg p-3 space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-crm-g800 font-bold text-[11px] flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-crm-brand-hover" />
                  <span>لیست قیمت (گرید معامله)</span>
                </label>
                {productRows.some((r) => r.title) && activePriceList && (
                  <button
                    type="button"
                    onClick={() => recalculateRowsForPriceList(activePriceList.id)}
                    className="text-[10px] text-crm-brand-hover hover:underline flex items-center gap-1 font-semibold cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>به‌روزرسانی قیمت اقلام</span>
                  </button>
                )}
              </div>

              <select
                value={selectedPriceListId}
                disabled={Boolean(selectedContactId)}
                onChange={(e) => {setSelectedPriceListId(e.target.value);if(e.target.value)recalculateRowsForPriceList(e.target.value);}}
                className="w-full bg-white border border-crm-g300 rounded-md p-2 text-xs font-semibold text-crm-g800 cursor-pointer focus:outline-none focus:border-crm-brand-hover disabled:opacity-70"
              >
                <option value="">انتخاب گرید معتبر</option>
                {priceLists.filter(pl=>pl.isActive).map((pl) => (
                  <option key={pl.id} value={pl.id}>
                    گرید {pl.code} — {pl.name}
                  </option>
                ))}
              </select>
              {selectedContactId&&!activePriceList&&<p className="mt-1 text-[11px] font-semibold text-crm-danger">گرید فعال این مشتری در پرونده مشخص نیست؛ پیش از قیمت‌گذاری، پرونده مشتری را اصلاح کنید.</p>}

              <div>
                <label className="block text-crm-g800 font-bold text-[11px] mb-1.5 flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 text-crm-brand-hover" />
                  <span>روش تسویه معامله</span>
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'cash', label: 'نقدی' },
                      { id: 'credit', label: 'اعتباری' },
                      { id: 'check', label: 'چکی' },
                    ] as { id: PaymentMethodType; label: string }[]
                  ).map((m) => {
                    const isAllowed = !activeContactRecord || allowedMethods.includes(m.id);
                    const isSelected = paymentMethod === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setPaymentMethod(m.id)}
                        className={`py-1.5 px-2 rounded border text-[11px] font-bold transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-crm-brand-hover text-white border-crm-brand-hover'
                            : isAllowed
                            ? 'bg-white text-crm-g700 border-crm-g300 hover:bg-crm-g100'
                            : 'bg-crm-g100 text-crm-g400 border-crm-g200'
                        }`}
                      >
                        {m.label}
                        {activeContactRecord && !isAllowed ? ' (غیرمجاز)' : ''}
                      </button>
                    );
                  })}
                </div>
                {!paymentMethod && (
                  <p className="mt-1.5 text-[10px] text-crm-warning">
                    {activeContactRecord && allowedMethods.length === 0
                      ? 'روش مجاز برای این مشتری ثبت نشده است؛ در صورت تعیین برای همین معامله، انتخاب را صریحاً ثبت کنید.'
                      : 'روش پرداخت برای این معامله هنوز انتخاب نشده است.'}
                  </p>
                )}
              </div>

              {activeContactRecord && paymentMethod === 'credit' && (
                <div className="text-[11px] flex items-center justify-between bg-white px-2.5 py-1.5 rounded border border-crm-g200">
                  <span className="text-crm-g500">مانده اعتبار مشتری:</span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      isCreditLimitExceeded ? 'text-crm-danger' : 'text-crm-success'
                    }`}
                  >
                    {toPersianDigits(formatIRR(remainingCredit))} IRR
                  </span>
                </div>
              )}

              {(isSelectedMethodNotAllowed || isCreditLimitExceeded) && (
                <div className="flex items-start gap-2 bg-crm-warning-soft border border-crm-warning-soft rounded p-2 text-[11px] text-crm-warning">
                  <AlertTriangle className="w-4 h-4 text-crm-warning shrink-0 mt-0.5" />
                  <div>
                    {isSelectedMethodNotAllowed && (
                      <div>
                        روش پرداخت انتخاب‌شده در پروفایل این مشتری مجاز تعریف نشده است.
                      </div>
                    )}
                    {isCreditLimitExceeded && (
                      <div>
                        مبلغ معامله از سقف اعتبار باقی‌مانده مشتری بیشتر است!
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* 5. کاریز (Image 1 & 2) */}
            <div>
              <label className="block text-crm-g700 font-bold mb-1.5 flex items-center gap-1">
                <span>کاریز</span>
                <Info className="w-3.5 h-3.5 text-crm-g400" />
              </label>
              <div className="relative">
                <select
                  value={pipelineId}
                  onChange={(e) => setPipelineId(e.target.value)}
                  className="w-full appearance-none bg-white border border-crm-g300 rounded-md p-2.5 pl-8 text-xs font-semibold text-crm-g800 cursor-pointer focus:outline-none focus:border-crm-brand-hover"
                >
                  {pipelines.length > 0 ? (
                    pipelines.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))
                  ) : (
                    <>
                      <option value="pipeline-sms">کاریز پیامکی</option>
                      <option value="pipeline-site">کاریز سایت</option>
                    </>
                  )}
                </select>
                <ChevronDown className="w-4 h-4 text-crm-g400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            {/* 6. تاریخ احتمالی بسته شدن معامله (Image 1 & 2) */}
            <div>
              <label className="block text-crm-g700 font-bold mb-1.5 flex items-center gap-1">
                <span>تاریخ احتمالی بسته شدن معامله</span>
                <Info className="w-3.5 h-3.5 text-crm-g400" />
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={expectedCloseDate}
                  onChange={(e) => setExpectedCloseDate(e.target.value)}
                  placeholder="۱۴۰۵/۰۶/۳۱"
                  className="w-full p-2.5 pr-9 bg-white border border-crm-g300 rounded-md focus:outline-none focus:border-crm-brand-hover text-xs font-mono"
                />
                <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1 text-crm-g400 pointer-events-none">
                  <Calendar className="w-4 h-4" />
                </div>
              </div>
            </div>

            {/* 7. مراحل کاریز (Chevron Arrow Breadcrumbs - Image 1 & 2) */}
            <div>
              <label className="block text-crm-g700 font-bold mb-1.5 flex items-center gap-1">
                <span>مراحل کاریز</span>
                <Info className="w-3.5 h-3.5 text-crm-g400" />
              </label>
              <div className="flex items-center gap-1.5 overflow-x-auto py-1">
                {activeStages.map((stg, idx) => {
                  const isSelected = idx <= stageIndex;
                  const isExact = idx === stageIndex;

                  return (
                    <button
                      key={stg.id}
                      type="button"
                      onClick={() => setStageIndex(idx)}
                      title={stg.title}
                      className={`flex-1 h-7 rounded-xs transition-all relative flex items-center justify-center text-[10px] font-bold cursor-pointer ${
                        isSelected
                          ? isExact
                            ? 'bg-crm-success text-white shadow-xs'
                            : 'bg-crm-success text-white'
                          : 'bg-crm-g200 text-crm-g600 hover:bg-crm-g300'
                      }`}
                    >
                      <span className="truncate px-1">{stg.title}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 8. شیوه آشنایی (Image 1 & 2) */}
            <div>
              <label className="block text-crm-g700 font-bold mb-1.5">شیوه آشنایی</label>
              <select
                value={leadSource}
                onChange={(e) => setLeadSource(e.target.value)}
                className="w-full bg-white border border-crm-g300 rounded-md p-2.5 text-xs text-crm-g800 cursor-pointer focus:outline-none focus:border-crm-brand-hover"
              >
                <option value="پیامک">پیامک (کاریز پیامکی ربات)</option>
                <option value="وب‌سایت">وب‌سایت دیدار</option>
                <option value="تماس تلفنی">تماس ورودی تلفنی</option>
                <option value="اینستاگرام">اینستاگرام و شبکه‌های اجتماعی</option>
                <option value="معرف">معرفی از مشتریان</option>
                <option value="نمایشگاه">نمایشگاه و رویداد</option>
              </select>
            </div>

            {/* 9. مسئول معامله */}
            <div>
              <label className="block text-crm-g700 font-bold mb-1.5">مسئول معامله</label>
              <select
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                className="w-full bg-white border border-crm-g300 rounded-md p-2.5 text-xs text-crm-g800 cursor-pointer focus:outline-none focus:border-crm-brand-hover font-medium"
              >
                {Array.from(new Set([...salesReps, owner, 'مدیر سیستم'].filter(Boolean))).map(
                  (repName) => (
                    <option key={repName} value={repName}>
                      {repName}
                    </option>
                  )
                )}
              </select>
            </div>

            {/* 10. کاربران مرتبط */}
            <div>
              <label className="block text-crm-g700 font-bold mb-1.5 flex items-center gap-1">
                <span>کاربران مرتبط</span>
                <Info className="w-3.5 h-3.5 text-crm-g400" />
              </label>
              <select
                value={relatedUser}
                onChange={(e) => setRelatedUser(e.target.value)}
                className="w-full bg-white border border-crm-g300 rounded-md p-2.5 text-xs text-crm-g600 cursor-pointer focus:outline-none focus:border-crm-brand-hover"
              >
                <option value="انتخاب کاربر مرتبط...">انتخاب کاربر مرتبط...</option>
                {Array.from(new Set([...salesReps, 'واحد حسابداری'].filter(Boolean))).map(
                  (repName) => (
                    <option key={repName} value={repName}>
                      {repName}
                    </option>
                  )
                )}
              </select>
            </div>

            {/* 11. فعالیت بعدی */}
            <div>
              <label className="block text-crm-g700 font-bold mb-1.5 flex items-center gap-1">
                <span>فعالیت بعدی</span>
                <Info className="w-3.5 h-3.5 text-crm-g400" />
              </label>
              <input
                type="text"
                value={nextActivityNote}
                onChange={(e) => setNextActivityNote(e.target.value)}
                placeholder="مثال: تماس تلفنی جهت ارسال پیش‌فاکتور"
                className="w-full p-2.5 bg-white border border-crm-g300 rounded-md focus:outline-none focus:border-crm-brand-hover text-xs"
              />
            </div>

            {/* 12. فیلدهای معامله */}
            <div className="space-y-3 pt-2 border-t border-crm-g100">
              <span className="block font-bold text-crm-g800 text-xs">فیلدها</span>

              <div>
                <label className="block text-crm-g600 mb-1 text-[11px]">آدرس</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="آدرس خریدار یا محل تحویل"
                  className="w-full p-2 border border-crm-g300 rounded-md text-xs"
                />
              </div>

              <div>
                <label className="block text-crm-g600 mb-1 text-[11px]">زمینه فعالیت</label>
                <input
                  type="text"
                  value={fieldOfActivity}
                  onChange={(e) => setFieldOfActivity(e.target.value)}
                  placeholder="مثال: تجهیزات و کالای پزشکی"
                  className="w-full p-2 border border-crm-g300 rounded-md text-xs"
                />
              </div>

              <div>
                <label className="block text-crm-g600 mb-1 text-[11px]">کد پستی</label>
                <input
                  type="text"
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                  placeholder="کد پستی ۱۰ رقمی"
                  className="w-full p-2 border border-crm-g300 rounded-md text-xs font-mono text-left"
                  dir="ltr"
                />
              </div>
            </div>
          </div>

          {/* ================= LEFT COLUMN: Buyer Info OR Product Table (Images 1 & 2) ================= */}
          <div
            className={
              isFullScreen
                ? 'lg:col-span-8 p-5 flex flex-col bg-white overflow-y-auto'
                : 'lg:col-span-7 p-5 flex flex-col bg-white overflow-y-auto'
            }
          >
            {/* Top Tabs: [اطلاعات خریدار] [افزودن محصول] (Images 1 & 2) */}
            <div className="flex items-center gap-2 border-b border-crm-g200 pb-3 mb-4">
              <button
                type="button"
                onClick={() => setActiveLeftTab('buyer')}
                className={`px-4 py-2 rounded-md text-xs font-bold transition-all cursor-pointer ${
                  activeLeftTab === 'buyer'
                    ? 'bg-crm-g200 text-crm-g900 shadow-2xs'
                    : 'text-crm-g600 hover:bg-crm-g100'
                }`}
              >
                اطلاعات خریدار
              </button>

              <button
                type="button"
                onClick={() => setActiveLeftTab('products')}
                className={`px-4 py-2 rounded-md text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  activeLeftTab === 'products'
                    ? 'bg-crm-g200 text-crm-g900 shadow-2xs'
                    : 'text-crm-g600 hover:bg-crm-g100'
                }`}
              >
                <span>افزودن محصول</span>
                {productRows.filter((r) => r.title || r.unitPrice > 0).length > 0 && (
                  <span className="bg-crm-brand-hover text-white rounded-full px-1.5 py-0.2 text-[10px] font-mono">
                    {toPersianDigits(
                      productRows.filter((r) => r.title || r.unitPrice > 0).length
                    )}
                  </span>
                )}
              </button>
            </div>

            {/* View 1: اطلاعات خریدار (Image 1) */}
            {activeLeftTab === 'buyer' && (
              <div className="space-y-4 text-xs">
                {!selectedBuyer ? (
                  /* Case A: No Buyer Selected yet (Empty White Area - Image 1) */
                  <div className="flex-1 min-h-[380px] w-full bg-white" />
                ) : selectedBuyer.isNew ? (
                  /* Case B: New Buyer */
                  <>
                    <div className="bg-[#2F7D57] text-white p-3 rounded-lg text-xs font-bold text-center shadow-xs">
                      شما می‌توانید اطلاعات خریدار جدید را در این قسمت کامل کنید
                    </div>

                    {/* شماره موبایل شخص */}
                    <div>
                      <label className="block text-crm-g700 font-bold mb-1">
                        شماره موبایل شخص
                      </label>
                      <input
                        type="text"
                        value={buyerMobile}
                        onChange={(e) => setBuyerMobile(e.target.value)}
                        placeholder="۰۹۱۲۳۴۵۶۷۸۹"
                        className="w-full p-2.5 bg-white border border-crm-g300 rounded-md focus:outline-none focus:border-crm-brand-hover font-mono text-left"
                        dir="ltr"
                      />
                    </div>

                    {/* تلفن شخص */}
                    <div>
                      <label className="block text-crm-g700 font-bold mb-1">تلفن شخص</label>
                      <input
                        type="text"
                        value={buyerPhone}
                        onChange={(e) => setBuyerPhone(e.target.value)}
                        placeholder="۰۲۱-۸۸۸۸۸۸۸۸"
                        className="w-full p-2.5 bg-white border border-crm-g300 rounded-md focus:outline-none focus:border-crm-brand-hover font-mono text-left"
                        dir="ltr"
                      />
                    </div>

                    {/* ایمیل شخص */}
                    <div>
                      <label className="block text-crm-g700 font-bold mb-1">ایمیل شخص</label>
                      <input
                        type="email"
                        value={buyerEmail}
                        onChange={(e) => setBuyerEmail(e.target.value)}
                        placeholder="email@example.com"
                        className="w-full p-2.5 bg-white border border-crm-g300 rounded-md focus:outline-none focus:border-crm-brand-hover font-mono text-left"
                        dir="ltr"
                      />
                    </div>

                    {/* گروه بندی شخص */}
                    <div>
                      <label className="block text-crm-g700 font-bold mb-1">گروه بندی شخص</label>
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={buyerCategory1}
                          onChange={(e) => setBuyerCategory1(e.target.value)}
                          className="p-2 border border-crm-g300 rounded-md text-xs bg-white"
                        >
                          <option value="یزد">یزد</option>
                          <option value="تهران">تهران</option>
                          <option value="مازندران">مازندران</option>
                          <option value="اهواز">اهواز</option>
                          <option value="سایر استان‌ها">سایر استان‌ها</option>
                        </select>
                        <select
                          value={buyerCategory2}
                          onChange={(e) => setBuyerCategory2(e.target.value)}
                          className="p-2 border border-crm-g300 rounded-md text-xs bg-white"
                        >
                          <option value="تجهیزات پزشکی">تجهیزات پزشکی</option>
                          <option value="مشتری">مشتری</option>
                          <option value="عمده‌فروش">عمده‌فروش</option>
                          <option value="همکار">همکار</option>
                        </select>
                      </div>
                    </div>

                    {/* Checkbox: ارسال پیامک به خریدار */}
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="checkbox"
                        id="sendSmsBuyer"
                        checked={sendSmsToBuyer}
                        onChange={(e) => setSendSmsToBuyer(e.target.checked)}
                        className="w-4 h-4 rounded text-crm-brand-hover cursor-pointer"
                      />
                      <label
                        htmlFor="sendSmsBuyer"
                        className="text-crm-g700 font-medium cursor-pointer flex items-center gap-1"
                      >
                        <span>ارسال پیامک به خریدار</span>
                        <Info className="w-3.5 h-3.5 text-crm-g400" />
                      </label>
                    </div>

                    {/* فیلدهای تکمیلی خریدار */}
                    <div className="pt-3 border-t border-crm-g200 space-y-3">
                      <span className="block font-bold text-crm-g800 text-xs">فیلدهای شخص</span>
                      <div>
                        <label className="block text-crm-g600 mb-1 text-[11px]">کد مشتری</label>
                        <input
                          type="text"
                          value={buyerCustomerCode}
                          onChange={(e) => setBuyerCustomerCode(e.target.value)}
                          placeholder="مثال: C-105"
                          className="w-full p-2 border border-crm-g300 rounded-md text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-crm-g600 mb-1 text-[11px]">تلفن ثابت</label>
                        <input
                          type="text"
                          value={buyerLandline}
                          onChange={(e) => setBuyerLandline(e.target.value)}
                          placeholder="۰۳۵-۳۷۲۶۱۹۵۰"
                          className="w-full p-2 border border-crm-g300 rounded-md text-xs font-mono text-left"
                          dir="ltr"
                        />
                      </div>
                      <div>
                        <label className="block text-crm-g600 mb-1 text-[11px]">سمت</label>
                        <input
                          type="text"
                          value={buyerRole}
                          onChange={(e) => setBuyerRole(e.target.value)}
                          placeholder="مثال: مدیر فروشگاه"
                          className="w-full p-2 border border-crm-g300 rounded-md text-xs"
                        />
                      </div>
                    </div>
                  </>
                ) : (
                  /* Case C: Already Registered in Didar (Image 1) */
                  <>
                    <div className="bg-[#f3f4f6] border border-crm-g200 text-crm-g800 p-3 rounded-lg text-xs font-bold text-center shadow-2xs leading-relaxed">
                      این خریدار قبلا در دیدار شما ثبت شده است، جهت ویرایش اطلاعات به پرونده ایشان
                      مراجعه کنید
                    </div>

                    {/* شماره موبایل شخص (Image 1) */}
                    <div>
                      <label className="block text-crm-g700 font-bold mb-1">
                        شماره موبایل شخص
                      </label>
                      <input
                        type="text"
                        readOnly
                        value={buyerMobile || '۰۳۵۳۷۲۶۱۹۵۰'}
                        className="w-full p-2.5 bg-crm-g50 border border-crm-g300 rounded-md font-mono text-left text-crm-g700 cursor-not-allowed"
                        dir="ltr"
                      />
                    </div>

                    {/* تلفن شخص + افزودن شماره جدید (Image 1) */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-crm-g700 font-bold">تلفن شخص</label>
                        <button
                          type="button"
                          className="text-crm-brand-hover hover:underline text-[11px] font-bold cursor-pointer"
                        >
                          + افزودن شماره جدید
                        </button>
                      </div>
                      <input
                        type="text"
                        readOnly
                        value={buyerPhone || ''}
                        placeholder=""
                        className="w-full p-2.5 bg-white border border-crm-g300 rounded-md font-mono text-left text-xs"
                        dir="ltr"
                      />
                    </div>

                    {/* ایمیل شخص + افزودن ایمیل جدید (Image 1) */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-crm-g700 font-bold">ایمیل شخص</label>
                        <button
                          type="button"
                          className="text-crm-brand-hover hover:underline text-[11px] font-bold cursor-pointer"
                        >
                          + افزودن ایمیل جدید
                        </button>
                      </div>
                      <input
                        type="email"
                        readOnly
                        value={buyerEmail || ''}
                        placeholder=""
                        className="w-full p-2.5 bg-white border border-crm-g300 rounded-md font-mono text-left text-xs"
                        dir="ltr"
                      />
                    </div>

                    {/* Checkbox: ارسال پیامک به خریدار (Image 1) */}
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="checkbox"
                        id="sendSmsBuyerExisting"
                        checked={sendSmsToBuyer}
                        onChange={(e) => setSendSmsToBuyer(e.target.checked)}
                        className="w-4 h-4 rounded text-crm-brand-hover cursor-pointer"
                      />
                      <label
                        htmlFor="sendSmsBuyerExisting"
                        className="text-crm-g700 font-medium cursor-pointer flex items-center gap-1"
                      >
                        <span>ارسال پیامک به خریدار</span>
                        <Info className="w-3.5 h-3.5 text-crm-g400" />
                      </label>
                    </div>

                    {/* فیلدهای شخص */}
                    <div className="pt-3 border-t border-crm-g200 space-y-3">
                      <span className="block font-bold text-crm-g800 text-xs">فیلدهای شخص</span>

                      <div>
                        <label className="block text-crm-g600 mb-1 text-[11px]">کد مشتری</label>
                        <input
                          type="text"
                          readOnly
                          value={buyerCustomerCode || 'C-103'}
                          className="w-full p-2 bg-crm-g50 border border-crm-g300 rounded-md text-xs font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-crm-g600 mb-1 text-[11px]">تلفن ثابت</label>
                        <input
                          type="text"
                          readOnly
                          value={buyerLandline || '۰۳۵-۳۷۲۶۱۹۵۰'}
                          className="w-full p-2 bg-crm-g50 border border-crm-g300 rounded-md text-xs font-mono text-left"
                          dir="ltr"
                        />
                      </div>

                      <div>
                        <label className="block text-crm-g600 mb-1 text-[11px]">
                          سمت شخص مرتبط
                        </label>
                        <input
                          type="text"
                          readOnly
                          value={buyerRole || 'مدیر فروشگاه'}
                          className="w-full p-2 bg-crm-g50 border border-crm-g300 rounded-md text-xs"
                        />
                      </div>

                      <div>
                        <label className="block text-crm-g600 mb-1 text-[11px]">
                          زمینه فعالیت
                        </label>
                        <input
                          type="text"
                          readOnly
                          value={buyerFieldOfActivity || 'کالای پزشکی و درمانی'}
                          className="w-full p-2 bg-crm-g50 border border-crm-g300 rounded-md text-xs"
                        />
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* View 2: افزودن محصول (Image 2: Exact Product Table) */}
            {activeLeftTab === 'products' && (
              <DealProductTable
                rows={productRows}
                onChangeRows={(newRows) => {
                  setProductRows(newRows);
                  const subtotal = newRows.reduce((sum, r) => sum + r.finalPrice, 0);
                  const total = Math.max(0, subtotal - (Number(overallDiscount) || 0));
                  setAmount(total);
                }}
                overallDiscount={overallDiscount}
                onChangeOverallDiscount={(newDisc) => {
                  setOverallDiscount(newDisc);
                  const subtotal = productRows.reduce((sum, r) => sum + r.finalPrice, 0);
                  const total = Math.max(0, subtotal - (Number(newDisc) || 0));
                  setAmount(total);
                }}
                currency={currency}
                catalogItems={priceListItems}
                activePriceList={activePriceList}
              />
            )}
          </div>
        </div>

        {/* Modal Bottom Action Bar (Images 1 & 2) */}
        <div className="p-4 bg-crm-g50 border-t border-crm-g200 flex flex-wrap items-center justify-between gap-3 select-none">
          {/* Action Buttons: [ذخیره معامله] [ذخیره به صورت فروش موفق] */}
          <div className="flex items-center gap-2">
            {/* Blue Save Deal Button (Image 1 & 2) */}
            <button
              type="button"
              onClick={() => handleSave(false)}
              disabled={!currency}
              className="bg-[#2563eb] hover:bg-[#1d4ed8] text-white px-5 py-2 rounded-md font-bold text-xs transition-colors shadow-xs cursor-pointer"
            >
              ذخیره معامله
            </button>

            {/* Green Save as Won Button (Image 1 & 2) */}
            <button
              type="button"
              onClick={() => handleSave(true)}
              disabled={!currency}
              className="bg-[#2F7D57] hover:bg-[#0b8a61] text-white px-5 py-2 rounded-md font-bold text-xs transition-colors shadow-xs cursor-pointer flex items-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>ذخیره به صورت فروش موفق</span>
            </button>
          </div>

          {/* Visibility Permissions (Image 1 & 2) */}
          <div className="flex items-center gap-2 text-xs">
            <span className="text-crm-g500 flex items-center gap-1">
              <span>مجوز مشاهده</span>
              <Info className="w-3.5 h-3.5 text-crm-g400" />
            </span>
            <select
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as 'responsible_only' | 'all_users')}
              className="bg-white border border-crm-g300 rounded px-2.5 py-1.5 text-xs text-crm-g800 cursor-pointer font-medium focus:outline-none"
            >
              <option value="responsible_only">فقط مسئول</option>
              <option value="all_users">همه کاربران</option>
            </select>
            <div className="flex items-center gap-1 text-crm-g500">
              <Lock className="w-4 h-4 text-crm-g600" />
              <Users className="w-4 h-4 text-crm-g400" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
