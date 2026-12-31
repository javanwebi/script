import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  User,
  Users,
  Building,
  Calendar,
  Info,
  Smile,
  Maximize2,
  Clipboard,
  AlignRight,
  List,
  ListOrdered,
  Plus,
  ChevronDown,
  Check,
  Tag,
  AlertCircle,
  Briefcase,
} from 'lucide-react';
import { CardItem, CardPipeline, Deal } from '../types';

interface AddCardModalProps {
  isOpen: boolean;
  onClose: () => void;
  pipeline: CardPipeline;
  deals: Deal[];
  onSaveCard: (cardData: Partial<CardItem>) => void;
  initialCard?: CardItem | null;
  defaultStageId?: string;
  staffUsers?: Array<{ id: string; fullName: string }>;
}

interface PresetContact {
  id: string;
  name: string;
  company: string;
  mobile: string;
  phone?: string;
  email?: string;
  owner: string;
}

const PRESET_CONTACTS_FOR_CARDS: PresetContact[] = [];

export default function AddCardModal({
  isOpen,
  onClose,
  pipeline,
  deals,
  onSaveCard,
  initialCard,
  defaultStageId,
  staffUsers = [],
}: AddCardModalProps) {
  const defaultOwnerName = staffUsers[0]?.fullName || 'مدیر سیستم';

  // Modal active tab: 'customer' (مشتری محور) | 'simple' (فرم ساده)
  const [activeTab, setActiveTab] = useState<'customer' | 'simple'>('customer');

  // Contact Selection & Autocomplete
  const [personInput, setPersonInput] = useState('');
  const [selectedContact, setSelectedContact] = useState<PresetContact | null>(null);
  const [isNewPerson, setIsNewPerson] = useState(false);
  const [isContactDropdownOpen, setIsContactDropdownOpen] = useState(false);
  const contactInputRef = useRef<HTMLInputElement>(null);
  const contactDropdownRef = useRef<HTMLDivElement>(null);

  // Form Fields
  const [companyName, setCompanyName] = useState('');
  const [cardTitle, setCardTitle] = useState('کارت جدید');
  const [cardType, setCardType] = useState('فعالیت محور');
  const [notes, setNotes] = useState('');
  const [tag, setTag] = useState('');
  const [priority, setPriority] = useState('بدون اولویت');
  const [owner, setOwner] = useState(defaultOwnerName);
  const [relatedUsers, setRelatedUsers] = useState('انتخاب کاربران');
  const [dueDate, setDueDate] = useState('نامشخص');
  const [stageId, setStageId] = useState(defaultStageId || pipeline.stages[0]?.id || 'planned');
  const [dealId, setDealId] = useState('');
  const [visibility, setVisibility] = useState('مسئول و هم گروهی ها');

  // Left Column fields (New Contact Info)
  const [newPersonMobile, setNewPersonMobile] = useState('');
  const [newPersonEmail, setNewPersonEmail] = useState('');
  const [groupings, setGroupings] = useState([
    { id: '1', type: 'نوع مخاطب', category: 'پخش' },
  ]);

  // Expand other fields in simple form
  const [showOtherFieldsInSimple, setShowOtherFieldsInSimple] = useState(false);

  // Initialize or reset state when modal opens
  useEffect(() => {
    if (isOpen) {
      if (initialCard) {
        setCardTitle(initialCard.title);
        setPersonInput(initialCard.personName || '');
        setCompanyName(initialCard.companyName || '');
        setStageId(initialCard.stageId || 'planned');
        setOwner(initialCard.owner || defaultOwnerName);
        setDueDate(initialCard.dueDate || 'نامشخص');
        setDealId(initialCard.dealId || '');
        setNotes(initialCard.description || '');

        const matched = PRESET_CONTACTS_FOR_CARDS.find(
          (c) => c.name === initialCard.personName
        );
        if (matched) {
          setSelectedContact(matched);
          setIsNewPerson(false);
        } else if (initialCard.personName) {
          setIsNewPerson(true);
        }
      } else {
        // New card defaults
        setCardTitle('کارت جدید');
        setPersonInput('');
        setSelectedContact(null);
        setIsNewPerson(false);
        setCompanyName('');
        setCardType('فعالیت محور');
        setNotes('');
        setTag('');
        setPriority('بدون اولویت');
        setOwner(defaultOwnerName);
        setDueDate('نامشخص');
        setStageId(defaultStageId || pipeline.stages[0]?.id || 'planned');
        setDealId('');
        setVisibility('مسئول و هم گروهی ها');
        setNewPersonMobile('');
        setNewPersonEmail('');
        setShowOtherFieldsInSimple(false);
      }
    }
  }, [isOpen, initialCard, defaultStageId, pipeline, defaultOwnerName]);

  // Close contact dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        contactDropdownRef.current &&
        !contactDropdownRef.current.contains(event.target as Node) &&
        contactInputRef.current &&
        !contactInputRef.current.contains(event.target as Node)
      ) {
        setIsContactDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  if (!isOpen) return null;

  // Autocomplete matching contacts
  const matchingContacts = PRESET_CONTACTS_FOR_CARDS.filter((c) =>
    c.name.toLowerCase().includes(personInput.toLowerCase().trim())
  );

  // Handle selecting an existing contact (Image 10)
  const handleSelectExistingContact = (contact: PresetContact) => {
    setSelectedContact(contact);
    setIsNewPerson(false);
    setPersonInput(contact.name);
    setCompanyName(contact.company);
    setCardTitle(`کارت ${contact.name}`);
    setIsContactDropdownOpen(false);
  };

  // Handle typing a new custom person name (Image 8)
  const handleSelectNewPerson = (customName: string) => {
    setSelectedContact(null);
    setIsNewPerson(true);
    setPersonInput(customName);
    setCardTitle(`کارت ${customName}`);
    setIsContactDropdownOpen(false);
  };

  // Clear contact selection
  const handleClearContact = () => {
    setSelectedContact(null);
    setIsNewPerson(false);
    setPersonInput('');
    setCompanyName('');
    setCardTitle('کارت جدید');
    setNewPersonMobile('');
    setNewPersonEmail('');
  };

  // Add grouping row
  const handleAddGrouping = () => {
    setGroupings((prev) => [
      ...prev,
      { id: `${Date.now()}`, type: 'نوع مخاطب', category: 'همکار' },
    ]);
  };

  // Remove grouping row
  const handleRemoveGrouping = (id: string) => {
    setGroupings((prev) => prev.filter((g) => g.id !== id));
  };

  // Submit
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cardTitle.trim()) return;

    const matchedDeal = deals.find((d) => d.id === dealId);

    onSaveCard({
      title: cardTitle.trim(),
      pipelineId: pipeline.id,
      stageId: stageId,
      personName: selectedContact ? selectedContact.name : personInput.trim(),
      companyName: companyName.trim(),
      dealId: dealId || undefined,
      dealTitle: matchedDeal?.title || undefined,
      owner: owner,
      dueDate: dueDate !== 'نامشخص' ? dueDate : undefined,
      description: notes.trim(),
      isClosed: stageId === 'completed',
    });

    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-crm-g900/60 backdrop-blur-2xs p-3 md:p-6 overflow-y-auto"
      dir="rtl"
    >
      <div className="bg-white rounded-xl shadow-2xl border border-crm-g200 w-full max-w-4xl overflow-hidden flex flex-col max-h-[92vh] animate-in fade-in zoom-in-98 duration-150 text-right text-xs">
        {/* ================= MODAL HEADER (Images 6, 8, 9, 10) ================= */}
        <div className="px-6 py-3 border-b border-crm-g200 flex items-center justify-between bg-white shrink-0">
          {/* Close button on right in standard modal or left in RTL */}
          <button
            onClick={onClose}
            className="text-crm-g400 hover:text-crm-g700 p-1.5 rounded-lg hover:bg-crm-g100 transition-colors"
            title="بستن"
          >
            <X className="w-5 h-5" />
          </button>

          {/* Right Header: Tabs & Title */}
          <div className="flex items-center gap-4">
            {/* Mode Switcher Tabs: [فرم ساده] [مشتری محور] */}
            <div className="flex items-center bg-crm-g100 p-0.5 rounded-md border border-crm-g200 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setActiveTab('simple')}
                className={`px-3 py-1 rounded transition-all cursor-pointer ${
                  activeTab === 'simple'
                    ? 'bg-white text-crm-g900 shadow-2xs font-bold'
                    : 'text-crm-g600 hover:text-crm-g900'
                }`}
              >
                فرم ساده
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('customer')}
                className={`px-3 py-1 rounded transition-all cursor-pointer ${
                  activeTab === 'customer'
                    ? 'bg-white text-crm-g900 shadow-2xs font-bold'
                    : 'text-crm-g600 hover:text-crm-g900'
                }`}
              >
                مشتری محور
              </button>
            </div>

            {/* Title: افزودن کارت */}
            <h2 className="text-sm font-bold text-crm-g900">
              {initialCard ? 'ویرایش کارت' : 'افزودن کارت'}
            </h2>
          </div>
        </div>

        {/* ================= MODAL BODY ================= */}
        <div className="flex-1 overflow-y-auto">
          {activeTab === 'customer' ? (
            /* ================= VIEW: مشتری محور (Customer-centric - Images 6, 7, 8, 10) ================= */
            <div className="grid grid-cols-1 md:grid-cols-2 min-h-[480px]">
              {/* LEFT COLUMN: Customer Details (Images 6, 8, 10) */}
              <div className="p-6 border-b md:border-b-0 md:border-l border-crm-g200 bg-[#fafafa]/60 flex flex-col justify-start">
                {!personInput && !selectedContact && !isNewPerson ? (
                  /* Initial State (Image 6): Completely blank and clean */
                  <div className="flex flex-col items-center justify-center h-full text-crm-g400 py-16 space-y-2">
                    <User className="w-10 h-10 stroke-1 text-crm-g300" />
                    <p className="text-xs text-crm-g400">
                      با انتخاب یا وارد کردن نام شخص، اطلاعات او در این بخش نمایش داده می‌شود.
                    </p>
                  </div>
                ) : isNewPerson ? (
                  /* New Customer State (Image 8): Green banner + editable mobile & email + groupings */
                  <div className="space-y-4 animate-in fade-in duration-200">
                    {/* Green Banner (Image 8) */}
                    <div className="bg-[#2F7D57] text-white p-3 rounded text-xs font-semibold text-center shadow-2xs">
                      شما می‌توانید اطلاعات خریدار جدید را در این قسمت کامل کنید
                    </div>

                    {/* شماره موبایل شخص */}
                    <div>
                      <label className="block text-crm-g700 font-medium mb-1">
                        شماره موبایل شخص
                      </label>
                      <input
                        type="tel"
                        value={newPersonMobile}
                        onChange={(e) => setNewPersonMobile(e.target.value)}
                        placeholder="۰۹۱۲۰۰۰۰۰۰۰"
                        className="w-full text-xs border border-crm-g300 rounded p-2 focus:border-crm-brand-hover focus:outline-none bg-white text-left font-mono"
                        dir="ltr"
                      />
                    </div>

                    {/* ایمیل شخص */}
                    <div>
                      <label className="block text-crm-g700 font-medium mb-1">
                        ایمیل شخص
                      </label>
                      <input
                        type="email"
                        value={newPersonEmail}
                        onChange={(e) => setNewPersonEmail(e.target.value)}
                        placeholder="example@mail.com"
                        className="w-full text-xs border border-crm-g300 rounded p-2 focus:border-crm-brand-hover focus:outline-none bg-white text-left font-sans"
                        dir="ltr"
                      />
                    </div>

                    {/* گروه بندی شخص (Image 8) */}
                    <div>
                      <label className="block text-crm-g700 font-medium mb-1">
                        گروه بندی شخص
                      </label>
                      <div className="space-y-2">
                        {groupings.map((g) => (
                          <div key={g.id} className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleRemoveGrouping(g.id)}
                              className="text-crm-danger hover:text-crm-danger p-1"
                              title="حذف گروه"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                            <select
                              value={g.category}
                              onChange={(e) => {
                                setGroupings(
                                  groupings.map((it) =>
                                    it.id === g.id ? { ...it, category: e.target.value } : it
                                  )
                                );
                              }}
                              className="flex-1 text-xs border border-crm-g300 rounded p-1.5 bg-white focus:outline-none"
                            >
                              <option value="پخش">پخش</option>
                              <option value="عمده‌فروش">عمده‌فروش</option>
                              <option value="خرده‌فروش">خرده‌فروش</option>
                              <option value="پزشک">پزشک</option>
                              <option value="کلینیک">کلینیک</option>
                            </select>
                            <select
                              value={g.type}
                              onChange={(e) => {
                                setGroupings(
                                  groupings.map((it) =>
                                    it.id === g.id ? { ...it, type: e.target.value } : it
                                  )
                                );
                              }}
                              className="flex-1 text-xs border border-crm-g300 rounded p-1.5 bg-white focus:outline-none"
                            >
                              <option value="نوع مخاطب">نوع مخاطب</option>
                              <option value="منطقه جغرافیایی">منطقه جغرافیایی</option>
                              <option value="صنعت">صنعت</option>
                            </select>
                          </div>
                        ))}
                      </div>

                      {/* + افزودن گروه بندی جدید (Image 8) */}
                      <button
                        type="button"
                        onClick={handleAddGrouping}
                        className="mt-2.5 flex items-center gap-1 text-crm-brand-hover hover:text-crm-brand-hover text-xs font-bold cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>افزودن گروه بندی جدید</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  /* Existing Customer State (Image 10): Gray banner + read-only fields */
                  <div className="space-y-4 animate-in fade-in duration-200">
                    {/* Gray Banner (Image 10) */}
                    <div className="bg-[#f1f5f9] border border-crm-g200 text-crm-g800 p-3 rounded text-xs leading-relaxed text-center font-medium shadow-2xs">
                      این خریدار قبلا در دیدار شما ثبت شده است، جهت ویرایش اطلاعات به پرونده ایشان مراجعه کنید
                    </div>

                    {/* شماره موبایل شخص (Image 10) */}
                    <div>
                      <label className="block text-crm-g700 font-medium mb-1">
                        شماره موبایل شخص
                      </label>
                      <input
                        type="text"
                        disabled
                        value={selectedContact?.mobile || '۰۹۱۶۹۳۴۲۳۴۳'}
                        className="w-full text-xs border border-crm-g200 rounded p-2 bg-crm-g100 text-crm-g600 cursor-not-allowed text-left font-mono"
                        dir="ltr"
                      />
                    </div>

                    {/* تلفن شخص (Image 10) */}
                    <div>
                      <label className="block text-crm-g700 font-medium mb-1">
                        تلفن شخص
                      </label>
                      <input
                        type="text"
                        disabled
                        value={selectedContact?.phone || ''}
                        placeholder="تلفن ثابت ثبت نشده"
                        className="w-full text-xs border border-crm-g200 rounded p-2 bg-crm-g100 text-crm-g600 cursor-not-allowed text-left font-mono"
                        dir="ltr"
                      />
                    </div>

                    {/* ایمیل شخص (Image 10) */}
                    <div>
                      <label className="block text-crm-g700 font-medium mb-1">
                        ایمیل شخص
                      </label>
                      <input
                        type="text"
                        disabled
                        value={selectedContact?.email || ''}
                        placeholder="ایمیل ثبت نشده"
                        className="w-full text-xs border border-crm-g200 rounded p-2 bg-crm-g100 text-crm-g600 cursor-not-allowed text-left font-sans"
                        dir="ltr"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* RIGHT COLUMN: Form Inputs (Images 6, 7, 8, 10) */}
              <div className="p-6 space-y-4 overflow-y-auto">
                {/* 1. نام شخص with search / autocomplete */}
                <div className="relative">
                  <label className="block text-crm-g700 font-bold mb-1">نام شخص</label>
                  <div className="relative flex items-center border border-crm-g300 rounded focus-within:border-crm-brand-hover bg-white">
                    {/* If contact or new person is selected, show tag/name + X button */}
                    {selectedContact ? (
                      <div className="flex items-center justify-between w-full p-2">
                        <span className="text-crm-g900 font-medium text-xs truncate">
                          {selectedContact.name} [مسئول: {selectedContact.owner}]
                        </span>
                        <button
                          type="button"
                          onClick={handleClearContact}
                          className="text-crm-danger hover:text-crm-danger p-0.5 ml-1"
                          title="حذف شخص"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : isNewPerson ? (
                      <div className="flex items-center justify-between w-full p-2">
                        <div className="flex items-center gap-1.5">
                          <span className="bg-crm-info text-white text-[10px] font-bold px-1.5 py-0.5 rounded">
                            جدید
                          </span>
                          <span className="text-crm-g900 font-medium text-xs">{personInput}</span>
                        </div>
                        <button
                          type="button"
                          onClick={handleClearContact}
                          className="text-crm-danger hover:text-crm-danger p-0.5 ml-1"
                          title="حذف شخص"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      /* Free typing autocomplete input */
                      <input
                        ref={contactInputRef}
                        type="text"
                        value={personInput}
                        onChange={(e) => {
                          setPersonInput(e.target.value);
                          setIsContactDropdownOpen(true);
                        }}
                        onFocus={() => setIsContactDropdownOpen(true)}
                        placeholder="نام شخص را جستجو کنید یا تایپ نمایید..."
                        className="w-full text-xs p-2 focus:outline-none"
                      />
                    )}
                  </div>

                  {/* Autocomplete Dropdown List */}
                  {isContactDropdownOpen && !selectedContact && !isNewPerson && (
                    <div
                      ref={contactDropdownRef}
                      className="absolute right-0 left-0 top-full mt-1 bg-white rounded-lg shadow-xl border border-crm-g200 z-50 max-h-56 overflow-y-auto py-1 animate-in fade-in duration-100"
                    >
                      {matchingContacts.map((c) => (
                        <div
                          key={c.id}
                          onClick={() => handleSelectExistingContact(c)}
                          className="px-3 py-2 hover:bg-crm-brand-soft cursor-pointer flex items-center justify-between border-b border-crm-g100 last:border-0"
                        >
                          <div>
                            <span className="font-bold text-crm-g800 text-xs block">{c.name}</span>
                            <span className="text-[11px] text-crm-g500">
                              {c.company} • {c.mobile}
                            </span>
                          </div>
                          <span className="text-[10px] bg-crm-g100 text-crm-g600 px-2 py-0.5 rounded">
                            {c.owner}
                          </span>
                        </div>
                      ))}

                      {personInput.trim() && (
                        <div
                          onClick={() => handleSelectNewPerson(personInput.trim())}
                          className="px-3 py-2.5 bg-crm-brand-soft/60 hover:bg-crm-brand-soft text-crm-brand-hover font-bold text-xs cursor-pointer flex items-center gap-1.5 border-t border-crm-brand-soft"
                        >
                          <Plus className="w-3.5 h-3.5 text-crm-brand-hover" />
                          <span>ایجاد شخص جدید «{personInput.trim()}»</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 2. نام شرکت */}
                <div>
                  <label className="block text-crm-g700 font-bold mb-1">نام شرکت</label>
                  <input
                    type="text"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="نام شرکت..."
                    className="w-full text-xs border border-crm-g300 rounded p-2 focus:border-crm-brand-hover focus:outline-none"
                  />
                </div>

                {/* 3. عنوان کارت */}
                <div>
                  <label className="block text-crm-g700 font-bold mb-1">
                    عنوان کارت <span className="text-crm-danger">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={cardTitle}
                    onChange={(e) => setCardTitle(e.target.value)}
                    placeholder="کارت جدید"
                    className="w-full text-xs border border-crm-g300 rounded p-2 focus:border-crm-brand-hover focus:outline-none"
                  />
                </div>

                {/* 4. نوع کارت (i) */}
                <div>
                  <label className="flex items-center gap-1 text-crm-g700 font-bold mb-1">
                    <span>نوع کارت</span>
                    <Info className="w-3.5 h-3.5 text-crm-g400 cursor-pointer" />
                  </label>
                  <select
                    value={cardType}
                    onChange={(e) => setCardType(e.target.value)}
                    className="w-full text-xs border border-crm-g300 rounded p-2 focus:border-crm-brand-hover focus:outline-none bg-white"
                  >
                    <option value="فعالیت محور">فعالیت محور</option>
                    <option value="فرآیند محور">فرآیند محور</option>
                    <option value="پروژه محور">پروژه محور</option>
                  </select>
                </div>

                {/* 5. یادداشت / توضیحات with Rich Toolbar (Images 6, 8, 9, 10) */}
                <div>
                  <label className="block text-crm-g700 font-bold mb-1">یادداشت / توضیحات</label>
                  <div className="border border-crm-g300 rounded overflow-hidden focus-within:border-crm-brand-hover">
                    {/* Toolbar Icons Header (Images 6, 8, 9, 10) */}
                    <div className="bg-crm-g50 border-b border-crm-g200 px-2 py-1.5 flex items-center justify-between text-crm-g600">
                      {/* Left actions in toolbar */}
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          className="hover:text-crm-g900 p-0.5 rounded hover:bg-crm-g200 transition-colors"
                          title="چسباندن"
                        >
                          <Clipboard className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          className="hover:text-crm-g900 p-0.5 rounded hover:bg-crm-g200 transition-colors"
                          title="تمام صفحه"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Right actions in toolbar */}
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          className="hover:text-crm-g900 p-0.5 rounded hover:bg-crm-g200 transition-colors"
                          title="شکلک"
                        >
                          <Smile className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          className="hover:text-crm-g900 p-0.5 rounded hover:bg-crm-g200 transition-colors"
                          title="لیست عددی"
                        >
                          <ListOrdered className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          className="hover:text-crm-g900 p-0.5 rounded hover:bg-crm-g200 transition-colors"
                          title="لیست بالت"
                        >
                          <List className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          className="hover:text-crm-g900 p-0.5 rounded hover:bg-crm-g200 transition-colors"
                          title="تراز راست"
                        >
                          <AlignRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <textarea
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="متن خود را بنویسید"
                      className="w-full text-xs p-2.5 focus:outline-none resize-none"
                    />
                  </div>
                </div>

                {/* 6. برچسب (Image 7) */}
                <div>
                  <label className="block text-crm-g700 font-bold mb-1">برچسب</label>
                  <select
                    value={tag}
                    onChange={(e) => setTag(e.target.value)}
                    className="w-full text-xs border border-crm-g300 rounded p-2 focus:border-crm-brand-hover focus:outline-none bg-white"
                  >
                    <option value="">انتخاب یا ایجاد برچسب...</option>
                    <option value="مشتری طلایی">مشتری طلایی</option>
                    <option value="پیگیری حضوری">پیگیری حضوری</option>
                    <option value="ارسال نمونه">ارسال نمونه</option>
                  </select>
                </div>

                {/* 7. اولویت (Image 7) */}
                <div>
                  <label className="block text-crm-g700 font-bold mb-1">اولویت</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                    className="w-full text-xs border border-crm-g300 rounded p-2 focus:border-crm-brand-hover focus:outline-none bg-white"
                  >
                    <option value="بدون اولویت">بدون اولویت</option>
                    <option value="کم">کم</option>
                    <option value="متوسط">متوسط</option>
                    <option value="زیاد">زیاد</option>
                    <option value="فوری">فوری</option>
                  </select>
                </div>

                {/* 8. مسئول کارت (Image 7) */}
                <div>
                  <label className="block text-crm-g700 font-bold mb-1">مسئول کارت</label>
                  <select
                    value={owner}
                    onChange={(e) => setOwner(e.target.value)}
                    className="w-full text-xs border border-crm-g300 rounded p-2 focus:border-crm-brand-hover focus:outline-none bg-white"
                  >
                    {staffUsers.length > 0 ? (
                      staffUsers.map((u) => (
                        <option key={u.id} value={u.fullName}>
                          {u.fullName}
                        </option>
                      ))
                    ) : (
                      <option value={owner}>{owner}</option>
                    )}
                  </select>
                </div>

                {/* 9. کاربران مرتبط (Image 7) */}
                <div>
                  <label className="block text-crm-g700 font-bold mb-1">
                    کاربران مرتبط (کسانی که جز مسئول این کارت را در کاریز می بینند)
                  </label>
                  <select
                    value={relatedUsers}
                    onChange={(e) => setRelatedUsers(e.target.value)}
                    className="w-full text-xs border border-crm-g300 rounded p-2 focus:border-crm-brand-hover focus:outline-none bg-white"
                  >
                    <option value="انتخاب کاربران">انتخاب کاربران</option>
                    <option value="همه هم‌گروهی‌ها">همه هم‌گروهی‌ها</option>
                  </select>
                </div>

                {/* 10. تاریخی که باید بسته شود (Image 7) */}
                <div>
                  <label className="block text-crm-g700 font-bold mb-1">
                    تاریخی که باید بسته شود
                  </label>
                  <div className="flex items-center border border-crm-g300 rounded p-2 bg-white">
                    <Calendar className="w-4 h-4 text-crm-g400 ml-2" />
                    <input
                      type="text"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      placeholder="نامشخص"
                      className="w-full text-xs focus:outline-none"
                    />
                  </div>
                </div>

                {/* 11. کاریز (Image 7) */}
                <div>
                  <label className="block text-crm-g700 font-bold mb-1">کاریز</label>
                  <select
                    disabled
                    value={pipeline.name}
                    className="w-full text-xs border border-crm-g200 rounded p-2 bg-crm-g50 text-crm-g500 cursor-not-allowed"
                  >
                    <option>{pipeline.name}</option>
                  </select>
                </div>

                {/* 12. مراحل کاریز (Chevron Pipeline Indicator - Image 7) */}
                <div>
                  <label className="block text-crm-g700 font-bold mb-1.5">مراحل کاریز</label>
                  <div className="flex items-center gap-1 w-full overflow-hidden rounded border border-crm-g200 p-0.5 bg-crm-g100">
                    {pipeline.stages.map((stg) => {
                      const isActive = stageId === stg.id;
                      return (
                        <button
                          key={stg.id}
                          type="button"
                          onClick={() => setStageId(stg.id)}
                          className={`flex-1 py-1.5 px-2 text-center text-xs font-bold transition-all rounded cursor-pointer ${
                            isActive
                              ? 'bg-crm-brand-hover text-white shadow-xs'
                              : 'text-crm-g600 hover:bg-crm-g200/80'
                          }`}
                        >
                          {stg.title}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 13. معامله مرتبط (Image 7) */}
                <div>
                  <label className="block text-crm-g700 font-bold mb-1">معامله مرتبط</label>
                  <select
                    value={dealId}
                    onChange={(e) => setDealId(e.target.value)}
                    className="w-full text-xs border border-crm-g300 rounded p-2 focus:border-crm-brand-hover focus:outline-none bg-white"
                  >
                    <option value="">بدون معامله مرتبط</option>
                    {deals.map((dl) => (
                      <option key={dl.id} value={dl.id}>
                        {dl.title} ({dl.customerName})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          ) : (
            /* ================= VIEW: فرم ساده (Simple Form - Image 9) ================= */
            <div className="max-w-2xl mx-auto py-6 px-6 space-y-4">
              {/* عنوان کارت */}
              <div>
                <label className="block text-crm-g700 font-bold mb-1">
                  عنوان کارت <span className="text-crm-danger">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={cardTitle}
                  onChange={(e) => setCardTitle(e.target.value)}
                  placeholder="کارت جدید"
                  className="w-full text-xs border border-crm-g300 rounded p-2.5 focus:border-crm-brand-hover focus:outline-none"
                />
              </div>

              {/* مسئول کارت */}
              <div>
                <label className="block text-crm-g700 font-bold mb-1">مسئول کارت</label>
                <select
                  value={owner}
                  onChange={(e) => setOwner(e.target.value)}
                  className="w-full text-xs border border-crm-g300 rounded p-2.5 focus:border-crm-brand-hover focus:outline-none bg-white"
                >
                  {staffUsers.length > 0 ? (
                    staffUsers.map((u) => (
                      <option key={u.id} value={u.fullName}>
                        {u.fullName}
                      </option>
                    ))
                  ) : (
                    <option value={owner}>{owner}</option>
                  )}
                </select>
              </div>

              {/* یادداشت / توضیحات with toolbar */}
              <div>
                <label className="block text-crm-g700 font-bold mb-1">یادداشت / توضیحات</label>
                <div className="border border-crm-g300 rounded overflow-hidden focus-within:border-crm-brand-hover">
                  <div className="bg-crm-g50 border-b border-crm-g200 px-2 py-1.5 flex items-center justify-between text-crm-g600">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className="hover:text-crm-g900 p-0.5 rounded hover:bg-crm-g200"
                        title="چسباندن"
                      >
                        <Clipboard className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        className="hover:text-crm-g900 p-0.5 rounded hover:bg-crm-g200"
                        title="تمام صفحه"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className="hover:text-crm-g900 p-0.5 rounded hover:bg-crm-g200"
                        title="شکلک"
                      >
                        <Smile className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        className="hover:text-crm-g900 p-0.5 rounded hover:bg-crm-g200"
                        title="لیست عددی"
                      >
                        <ListOrdered className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        className="hover:text-crm-g900 p-0.5 rounded hover:bg-crm-g200"
                        title="لیست بالت"
                      >
                        <List className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        className="hover:text-crm-g900 p-0.5 rounded hover:bg-crm-g200"
                        title="تراز راست"
                      >
                        <AlignRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <textarea
                    rows={4}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="متن خود را بنویسید"
                    className="w-full text-xs p-3 focus:outline-none resize-none"
                  />
                </div>
              </div>

              {/* سایر فیلدها ∨ (Image 9) */}
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setShowOtherFieldsInSimple(!showOtherFieldsInSimple)}
                  className="text-xs text-crm-g600 hover:text-crm-g900 font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <span>سایر فیلدها</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transform transition-transform ${
                      showOtherFieldsInSimple ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {showOtherFieldsInSimple && (
                  <div className="mt-3 p-4 bg-crm-g50 border border-crm-g200 rounded-lg space-y-3 animate-in fade-in">
                    <div>
                      <label className="block text-crm-g700 font-bold mb-1">مرحله کاریز</label>
                      <select
                        value={stageId}
                        onChange={(e) => setStageId(e.target.value)}
                        className="w-full text-xs border border-crm-g300 rounded p-2 bg-white"
                      >
                        {pipeline.stages.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.title}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-crm-g700 font-bold mb-1">اولویت</label>
                      <select
                        value={priority}
                        onChange={(e) => setPriority(e.target.value)}
                        className="w-full text-xs border border-crm-g300 rounded p-2 bg-white"
                      >
                        <option value="بدون اولویت">بدون اولویت</option>
                        <option value="کم">کم</option>
                        <option value="متوسط">متوسط</option>
                        <option value="زیاد">زیاد</option>
                        <option value="فوری">فوری</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-crm-g700 font-bold mb-1">
                        تاریخی که باید بسته شود
                      </label>
                      <input
                        type="text"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        placeholder="نامشخص"
                        className="w-full text-xs border border-crm-g300 rounded p-2 bg-white"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* ================= MODAL BOTTOM FOOTER BAR (Images 6, 8, 9, 10) ================= */}
        <div className="px-6 py-3 border-t border-crm-g200 bg-white flex items-center justify-between shrink-0">
          {/* Right: مجوز مشاهده (Image 6, 8, 9, 10) */}
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-crm-g500" />
            <span className="text-crm-g600 font-medium">مجوز مشاهده</span>
            <select
              value={visibility}
              onChange={(e) => setVisibility(e.target.value)}
              className="text-xs border border-crm-g300 rounded px-2.5 py-1.5 bg-white text-crm-g700 focus:outline-none cursor-pointer"
            >
              <option value="مسئول و هم گروهی ها">مسئول و هم گروهی ها</option>
              <option value="فقط مسئول">فقط مسئول</option>
              <option value="همه کاربران">همه کاربران</option>
            </select>
          </div>

          {/* Left: [انصراف] [ذخیره کارت] (Images 6, 8, 9, 10) */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 bg-crm-g500 hover:bg-crm-g600 text-white rounded text-xs font-semibold transition-colors cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              className="px-6 py-2 bg-[#2F7D57] hover:bg-[#00925d] text-white rounded text-xs font-bold transition-colors cursor-pointer shadow-2xs"
            >
              ذخیره کارت
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
