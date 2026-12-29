import { useState, useEffect, FormEvent } from 'react';
import {
  Plus,
  Trash2,
  Workflow,
  Users,
  Ticket,
  CalendarClock,
  Sliders,
  FileCode2,
  SmilePlus,
  Package,
  StickyNote,
  Server,
  CreditCard,
  History,
  Play,
  RefreshCw,
  ShieldCheck,
  Building2,
  Copy,
  Check,
  Search,
} from 'lucide-react';
import { SettingsTabId } from './types';
import { CrmBootstrapData, CrmSettingsLists } from '../../types';
import { toPersianDigits, formatIRR, getTodayJalaliString } from '../../utils/persian';
import { crmApi } from '../../services/crmApi';

interface SettingsGeneralPanelsProps {
  activeTab: SettingsTabId;
  bootstrap?: CrmBootstrapData | null;
  settingsLists?: CrmSettingsLists;
  onRefreshBootstrap?: () => Promise<void>;
  onShowToast?: (msg: string, type?: 'success' | 'error') => void;
  session?: any;
}

export default function SettingsGeneralPanels({
  activeTab,
  bootstrap,
  settingsLists,
  onRefreshBootstrap,
  onShowToast,
  session,
}: SettingsGeneralPanelsProps) {
  const effectiveLists = settingsLists || bootstrap?.settingsLists;

  // --- Lost Reasons & Lead Sources ---
  const [lostReasons, setLostReasons] = useState(effectiveLists?.lostReasons || []);
  const [newReasonTitle, setNewReasonTitle] = useState('');
  const [leadSources, setLeadSources] = useState(effectiveLists?.leadSources || []);
  const [newSourceTitle, setNewSourceTitle] = useState('');

  // --- Users & Security ---
  const [salesReps, setSalesReps] = useState<string[]>(effectiveLists?.salesReps || []);
  const [newRepName, setNewRepName] = useState('');
  const [showAddStaffForm, setShowAddStaffForm] = useState(false);
  const [staffFullName, setStaffFullName] = useState('');
  const [staffUsername, setStaffUsername] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffMobile, setStaffMobile] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffRoleId, setStaffRoleId] = useState('role-sales-rep');
  const [staffJobTitle, setStaffJobTitle] = useState('کارشناس فروش');

  // --- 1. Ticketing ---
  const [ticketingConfig, setTicketingConfig] = useState<NonNullable<CrmSettingsLists['ticketingConfig']>>(
    effectiveLists?.ticketingConfig || {
      departments: ['فروش و پیش‌فاکتور', 'فنی و مهندسی سرامیک', 'مالی و حسابداری', 'ارسال و باربری'],
      slaHoursUrgent: 4,
      slaHoursNormal: 24,
      autoAssignToOwner: true,
    }
  );
  const [newTicketDept, setNewTicketDept] = useState('');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketContactName, setTicketContactName] = useState('');
  const [ticketPriority, setTicketPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');
  const [ticketMessage, setTicketMessage] = useState('');

  // --- 2. Automation ---
  const [autoRuleName, setAutoRuleName] = useState('');
  const [autoTriggerType, setAutoTriggerType] = useState<
    'proforma_expired' | 'inquiry_unanswered' | 'cheque_due_soon' | 'order_stalled'
  >('inquiry_unanswered');
  const [autoActionType, setAutoActionType] = useState<'create_activity' | 'send_notification' | 'send_sms'>('create_activity');
  const [autoRunning, setAutoRunning] = useState(false);

  // --- 3. Reservation ---
  const [reservationSlots, setReservationSlots] = useState<NonNullable<CrmSettingsLists['reservationSlots']>>(
    effectiveLists?.reservationSlots || [
      {
        id: 'slot-1',
        title: 'مشاوره فنی و انتخاب قطعات ضدسایش',
        durationMinutes: 60,
        capacityPerSlot: 3,
        daysOfWeek: 'شنبه تا چهارشنبه',
        timeWindow: '09:00 تا 12:00',
        assignedExpert: 'واحد مهندسی فروش',
        isActive: true,
      },
      {
        id: 'slot-2',
        title: 'جلسه حضوری بازرگانی و قرارداد تامین',
        durationMinutes: 90,
        capacityPerSlot: 2,
        daysOfWeek: 'دوشنبه و چهارشنبه',
        timeWindow: '14:00 تا 16:30',
        assignedExpert: 'مدیریت بازرگانی',
        isActive: true,
      },
    ]
  );
  const [reservations, setReservations] = useState<NonNullable<CrmSettingsLists['reservations']>>(
    effectiveLists?.reservations || []
  );
  const [newSlotTitle, setNewSlotTitle] = useState('');
  const [newSlotDay, setNewSlotDay] = useState('شنبه تا چهارشنبه');
  const [newSlotTimeWindow, setNewSlotTimeWindow] = useState('10:00 تا 12:00');
  const [bookCustomerName, setBookCustomerName] = useState('');
  const [bookCustomerPhone, setBookCustomerPhone] = useState('');
  const [bookSlotId, setBookSlotId] = useState('slot-1');
  const [bookDateJalali, setBookDateJalali] = useState(getTodayJalaliString());

  // --- 4. Custom Fields ---
  const [fieldEntityType, setFieldEntityType] = useState<'contact' | 'deal' | 'order'>('contact');
  const [fieldLabel, setFieldLabel] = useState('');
  const [fieldType, setFieldType] = useState<'text' | 'number' | 'date' | 'select' | 'checkbox'>('text');
  const [fieldOptionsRaw, setFieldOptionsRaw] = useState('');

  // --- 5. Form Builder ---
  const [webForms, setWebForms] = useState<NonNullable<CrmSettingsLists['webForms']>>(
    effectiveLists?.webForms || [
      {
        id: 'wf-1',
        title: 'فرم استعلام قیمت قطعات سرامیکی و فورزا (وب‌سایت)',
        targetPipelineId: 'p1',
        defaultLeadSource: 'وب‌سایت sanatpish.com',
        assignedExpert: 'واحد فروش',
        fields: [
          { key: 'name', label: 'نام و نام خانوادگی', required: true, type: 'text' },
          { key: 'company', label: 'نام کارخانه / شرکت', required: false, type: 'text' },
          { key: 'phone', label: 'شماره موبایل', required: true, type: 'tel' },
          { key: 'notes', label: 'کد فنی قطعه یا شرح نیاز', required: true, type: 'textarea' },
        ],
        submitButtonLabel: 'ثبت درخواست استعلام',
        isActive: true,
        submissionsCount: 14,
        createdAt: getTodayJalaliString(),
      },
    ]
  );
  const [newFormTitle, setNewFormTitle] = useState('');
  const [newFormSource, setNewFormSource] = useState('وب‌سایت sanatpish.com');
  const [newFormFields, setNewFormFields] = useState('نام و نام خانوادگی, نام شرکت, شماره موبایل, شرح استعلام');
  const [testSubmitName, setTestSubmitName] = useState('');
  const [testSubmitPhone, setTestSubmitPhone] = useState('');
  const [testSubmitNote, setTestSubmitNote] = useState('');
  const [copiedFormId, setCopiedFormId] = useState<string | null>(null);

  // --- 6. Surveys ---
  const [surveys, setSurveys] = useState<NonNullable<CrmSettingsLists['surveys']>>(
    effectiveLists?.surveys || [
      {
        id: 'srv-1',
        title: 'نظرسنجی رضایت مشتری پس از تحویل سفارش (CSAT)',
        triggerEvent: 'after_order_delivery',
        questionText: 'میزان رضایت شما از کیفیت قطعات، بسته‌بندی و سرعت ارسال چقدر است؟',
        scaleType: 'csat_5',
        isActive: true,
        responsesCount: 19,
        averageScore: 4.7,
      },
    ]
  );
  const [surveyResponses, setSurveyResponses] = useState<NonNullable<CrmSettingsLists['surveyResponses']>>(
    effectiveLists?.surveyResponses || []
  );
  const [newSurveyTitle, setNewSurveyTitle] = useState('');
  const [newSurveyQuestion, setNewSurveyQuestion] = useState('میزان رضایت شما از کیفیت خدمات و قطعات چقدر است؟');
  const [respCustomerName, setRespCustomerName] = useState('');
  const [respScore, setRespScore] = useState(5);
  const [respComment, setRespComment] = useState('');

  // --- 7. Products & Services ---
  const [productUnits, setProductUnits] = useState<string[]>(
    effectiveLists?.productUnits || ['عدد', 'متر', 'کیلوگرم', 'ست', 'کارتن', 'شاخه']
  );
  const [productCategories, setProductCategories] = useState<string[]>(
    effectiveLists?.productCategories || ['قطعات سرامیکی', 'غلتک و رولر کوره', 'چسب و مواد مصرفی فورزا', 'قطعات ضدسایش آلومینا']
  );
  const [newUnitName, setNewUnitName] = useState('');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [quickSku, setQuickSku] = useState('');
  const [quickName, setQuickName] = useState('');
  const [quickCategory, setQuickCategory] = useState('قطعات سرامیکی');
  const [quickUnit, setQuickUnit] = useState('عدد');
  const [quickPrice, setQuickPrice] = useState('');

  // --- 8. Notes ---
  const [noteTemplates, setNoteTemplates] = useState<NonNullable<CrmSettingsLists['noteTemplates']>>(
    effectiveLists?.noteTemplates || [
      { id: 'nt-1', title: 'نتیجه مذاکره تلفنی', content: 'تماس تلفنی برقرار شد؛ مشتری درخواست ارسال پیش‌فاکتور رسمی با گرید توافقی را دارد.', category: 'فروش' },
      { id: 'nt-2', title: 'پیگیری چک صیادی', content: 'مشتری تصویر چک صیادی را ارسال نمود؛ در انتظار ثبت در سامانه صیاد و تایید واحد مالی.', category: 'مالی' },
    ]
  );
  const [newNoteTplTitle, setNewNoteTplTitle] = useState('');
  const [newNoteTplCategory, setNewNoteTplCategory] = useState('فروش');
  const [newNoteTplContent, setNewNoteTplContent] = useState('');
  const [noteSearch, setNoteSearch] = useState('');

  // --- 9. Payment Settings ---
  const [paymentSettings, setPaymentSettings] = useState<NonNullable<CrmSettingsLists['paymentSettings']>>(
    effectiveLists?.paymentSettings || {
      bankAccounts: [
        {
          id: 'ba-1',
          bankName: 'بانک ملت',
          accountOwner: 'شرکت صنعت‌پیش / قطعه سرام',
          shebaNumber: 'IR450120000000009876543210',
          cardNumber: '6104-3378-9012-3456',
          isDefault: true,
        },
      ],
      onlineGatewayProvider: 'mellat',
      merchantIdMasked: 'SANATPISH-BPM-98241',
      enableOnlinePaymentLink: true,
      requireSayadVerificationForCheques: true,
      defaultCreditDays: 30,
    }
  );
  const [newBankName, setNewBankName] = useState('');
  const [newAccountOwner, setNewAccountOwner] = useState('شرکت صنعت‌پیش / قطعه سرام');
  const [newSheba, setNewSheba] = useState('');
  const [newCardNumber, setNewCardNumber] = useState('');

  // --- 10. Audit Logs ---
  const [auditSearch, setAuditSearch] = useState('');
  const [auditSubTab, setAuditSubTab] = useState<'system' | 'api'>('system');

  // --- 11. Server Integrations ---
  const [siteBaseUrl, setSiteBaseUrl] = useState(bootstrap?.sanatpishConfig?.baseUrl || 'https://sanatpish.com');
  const [siteClientId, setSiteClientId] = useState(bootstrap?.sanatpishConfig?.clientId || '');
  const [siteClientSecret, setSiteClientSecret] = useState('');
  const [accProvider, setAccProvider] = useState(bootstrap?.accountingConfig?.providerName || 'سپیدار / هلو');
  const [accBaseUrl, setAccBaseUrl] = useState(bootstrap?.accountingConfig?.baseUrl || '');
  const [newApiKeyName, setNewApiKeyName] = useState('');
  const [generatedKeyPlain, setGeneratedKeyPlain] = useState<string | null>(null);

  useEffect(() => {
    if (!effectiveLists) return;
    setLostReasons(effectiveLists.lostReasons || []);
    setLeadSources(effectiveLists.leadSources || []);
    setSalesReps(effectiveLists.salesReps || []);
    if (effectiveLists.ticketingConfig) setTicketingConfig(effectiveLists.ticketingConfig);
    if (effectiveLists.reservationSlots) setReservationSlots(effectiveLists.reservationSlots);
    if (effectiveLists.reservations) setReservations(effectiveLists.reservations);
    if (effectiveLists.webForms) setWebForms(effectiveLists.webForms);
    if (effectiveLists.surveys) setSurveys(effectiveLists.surveys);
    if (effectiveLists.surveyResponses) setSurveyResponses(effectiveLists.surveyResponses);
    if (effectiveLists.productUnits) setProductUnits(effectiveLists.productUnits);
    if (effectiveLists.productCategories) setProductCategories(effectiveLists.productCategories);
    if (effectiveLists.noteTemplates) setNoteTemplates(effectiveLists.noteTemplates);
    if (effectiveLists.paymentSettings) setPaymentSettings(effectiveLists.paymentSettings);
  }, [effectiveLists]);

  const persistLists = async (patch: Partial<CrmSettingsLists>, successMsg: string) => {
    try {
      await crmApi.saveSettingsLists(patch);
      await onRefreshBootstrap?.();
      onShowToast?.(successMsg);
    } catch (err: any) {
      onShowToast?.(err?.message || 'خطا در ذخیره تنظیمات', 'error');
    }
  };

  // --- Handlers: Lost Reasons & Lead Sources ---
  const handleAddReason = async (e: FormEvent) => {
    e.preventDefault();
    if (!newReasonTitle.trim()) return;
    const next = [
      ...lostReasons,
      { id: `lr-${Date.now()}`, title: newReasonTitle.trim(), count: 0, isDefault: false },
    ];
    setLostReasons(next);
    setNewReasonTitle('');
    await persistLists({ lostReasons: next }, 'دلیل شکست جدید ذخیره شد.');
  };

  const handleDeleteReason = async (id: string) => {
    const next = lostReasons.filter((x) => x.id !== id);
    setLostReasons(next);
    await persistLists({ lostReasons: next }, 'دلیل شکست حذف شد.');
  };

  const handleAddSource = async (e: FormEvent) => {
    e.preventDefault();
    if (!newSourceTitle.trim()) return;
    const next = [
      ...leadSources,
      { id: `ls-${Date.now()}`, title: newSourceTitle.trim(), deals: 0, revenue: 0 },
    ];
    setLeadSources(next);
    setNewSourceTitle('');
    await persistLists({ leadSources: next }, 'شیوه آشنایی جدید ذخیره شد.');
  };

  const handleDeleteSource = async (id: string) => {
    const next = leadSources.filter((x) => x.id !== id);
    setLeadSources(next);
    await persistLists({ leadSources: next }, 'شیوه آشنایی حذف شد.');
  };

  // --- Handlers: Users & Security ---
  const handleCreateRealStaffUser = async (e: FormEvent) => {
    e.preventDefault();
    if (!staffFullName.trim() || !staffUsername.trim() || !staffPassword.trim()) {
      onShowToast?.('نام، نام کاربری و رمز عبور الزامی است.', 'error');
      return;
    }
    try {
      await crmApi.createStaffUser({
        fullName: staffFullName.trim(),
        username: staffUsername.trim(),
        email: staffEmail.trim() || `${staffUsername.trim()}@sanatpish.com`,
        mobile: staffMobile.trim(),
        password: staffPassword,
        roleIds: [staffRoleId],
        jobTitle: staffJobTitle.trim() || 'کارشناس فروش',
        isActive: true,
      });
      setStaffFullName('');
      setStaffUsername('');
      setStaffEmail('');
      setStaffMobile('');
      setStaffPassword('');
      setShowAddStaffForm(false);
      await onRefreshBootstrap?.();
      onShowToast?.('کارمند جدید با رمز عبور و نقش سازمانی در سیستم ثبت شد.');
    } catch (err: any) {
      onShowToast?.(err?.message || 'خطا در ایجاد کاربر جدید', 'error');
    }
  };

  const handleToggleStaffStatus = async (id: string, isActive: boolean) => {
    try {
      await crmApi.updateStaffUser(id, { isActive: !isActive });
      await onRefreshBootstrap?.();
      onShowToast?.('وضعیت حساب کاربر بروزرسانی شد.');
    } catch (err: any) {
      onShowToast?.(err?.message || 'خطا در تغییر وضعیت کاربر', 'error');
    }
  };

  const handleAddSalesRep = async (e: FormEvent) => {
    e.preventDefault();
    const name = newRepName.trim();
    if (!name || salesReps.includes(name)) return;
    const next = [...salesReps, name];
    setSalesReps(next);
    setNewRepName('');
    await persistLists({ salesReps: next }, 'کارشناس فروش جدید ذخیره شد.');
  };

  const handleRemoveSalesRep = async (repName: string) => {
    const next = salesReps.filter((r) => r !== repName);
    setSalesReps(next);
    await persistLists({ salesReps: next }, 'کارشناس از لیست حذف شد.');
  };

  // --- Handlers: Ticketing ---
  const handleAddTicketDept = async (e: FormEvent) => {
    e.preventDefault();
    if (!newTicketDept.trim()) return;
    const next = {
      ...ticketingConfig,
      departments: [...ticketingConfig.departments, newTicketDept.trim()],
    };
    setTicketingConfig(next);
    setNewTicketDept('');
    await persistLists({ ticketingConfig: next }, 'دپارتمان تیکتینگ اضافه شد.');
  };

  const handleRemoveTicketDept = async (dept: string) => {
    const next = {
      ...ticketingConfig,
      departments: ticketingConfig.departments.filter((d) => d !== dept),
    };
    setTicketingConfig(next);
    await persistLists({ ticketingConfig: next }, 'دپارتمان حذف شد.');
  };

  const handleCreateSupportTicket = async (e: FormEvent) => {
    e.preventDefault();
    if (!ticketSubject.trim() || !ticketContactName.trim()) {
      onShowToast?.('موضوع تیکت و نام مشتری الزامی است.', 'error');
      return;
    }
    try {
      await crmApi.createSupportTicket({
        subject: ticketSubject.trim(),
        contactName: ticketContactName.trim(),
        priority: ticketPriority,
        message: ticketMessage.trim() || ticketSubject.trim(),
      });
      setTicketSubject('');
      setTicketContactName('');
      setTicketMessage('');
      await onRefreshBootstrap?.();
      onShowToast?.('تیکت پشتیبانی جدید در دیتابیس ثبت شد.');
    } catch (err: any) {
      onShowToast?.(err?.message || 'خطا در ثبت تیکت', 'error');
    }
  };

  // --- Handlers: Automation ---
  const handleCreateAutomation = async (e: FormEvent) => {
    e.preventDefault();
    if (!autoRuleName.trim()) return;
    try {
      await crmApi.createAutomationRule({
        name: autoRuleName.trim(),
        triggerType: autoTriggerType,
        actionType: autoActionType,
        isActive: true,
      });
      setAutoRuleName('');
      await onRefreshBootstrap?.();
      onShowToast?.('قانون اتومیشن جدید در سرور ذخیره شد.');
    } catch (err: any) {
      onShowToast?.(err?.message || 'خطا در ثبت قانون اتومیشن', 'error');
    }
  };

  const handleToggleAutomation = async (id: string, isActive: boolean) => {
    try {
      await crmApi.updateAutomationRule(id, { isActive: !isActive });
      await onRefreshBootstrap?.();
      onShowToast?.('وضعیت قانون اتومیشن تغییر کرد.');
    } catch (err: any) {
      onShowToast?.(err?.message || 'خطا در بروزرسانی اتومیشن', 'error');
    }
  };

  const handleRunAutomationsNow = async () => {
    setAutoRunning(true);
    try {
      const res = await crmApi.runAutomationsNow();
      await onRefreshBootstrap?.();
      onShowToast?.(
        `موتور اتومیشن اجرا شد: ${toPersianDigits(res.executedCount)} اقدام جدید ثبت شد.`
      );
    } catch (err: any) {
      onShowToast?.(err?.message || 'خطا در اجرای موتور اتومیشن', 'error');
    } finally {
      setAutoRunning(false);
    }
  };

  // --- Handlers: Reservation ---
  const handleAddSlot = async (e: FormEvent) => {
    e.preventDefault();
    if (!newSlotTitle.trim()) return;
    const next = [
      ...reservationSlots,
      {
        id: `slot-${Date.now()}`,
        title: newSlotTitle.trim(),
        durationMinutes: 60,
        capacityPerSlot: 3,
        daysOfWeek: newSlotDay.trim(),
        timeWindow: newSlotTimeWindow.trim() || '10:00 تا 12:00',
        assignedExpert: 'کارشناس فروش',
        isActive: true,
      },
    ];
    setReservationSlots(next);
    setNewSlotTitle('');
    await persistLists({ reservationSlots: next }, 'بازه زمانی رزرواسیون ذخیره شد.');
  };

  const handleBookReservation = async (e: FormEvent) => {
    e.preventDefault();
    if (!bookCustomerName.trim() || !bookCustomerPhone.trim()) {
      onShowToast?.('نام و شماره تماس مشتری الزامی است.', 'error');
      return;
    }
    const slot = reservationSlots.find((s) => s.id === bookSlotId) || reservationSlots[0];
    const newBooking = {
      id: `resv-${Date.now()}`,
      slotId: slot?.id || 'slot-1',
      slotTitle: slot?.title || 'جلسه مشاوره',
      customerName: bookCustomerName.trim(),
      customerMobile: bookCustomerPhone.trim(),
      dateJalali: bookDateJalali.trim() || getTodayJalaliString(),
      time: slot?.timeWindow || '10:00',
      expertName: slot?.assignedExpert || 'واحد فروش',
      status: 'confirmed' as const,
      createdAt: getTodayJalaliString(),
    };
    const next = [newBooking, ...reservations];
    setReservations(next);
    setBookCustomerName('');
    setBookCustomerPhone('');
    try {
      await crmApi.saveSettingsLists({ reservations: next });
      await crmApi.createActivity({
        title: `رزرو جلسه: ${newBooking.slotTitle} (${newBooking.customerName})`,
        type: 'meeting',
        contactName: newBooking.customerName,
        dueDateJalali: newBooking.dateJalali,
        timeStr: '10:00',
        notes: `تلفن هماهنگی: ${newBooking.customerMobile}`,
      });
      await onRefreshBootstrap?.();
      onShowToast?.('نوبت رزرو ثبت شد و در تقویم فعالیت‌های CRM قرار گرفت.');
    } catch (err: any) {
      onShowToast?.(err?.message || 'خطا در ثبت رزرو', 'error');
    }
  };

  // --- Handlers: Custom Fields ---
  const handleCreateCustomField = async (e: FormEvent) => {
    e.preventDefault();
    if (!fieldLabel.trim()) return;
    try {
      const options =
        fieldType === 'select'
          ? fieldOptionsRaw
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined;
      await crmApi.createCustomField({
        entityType: fieldEntityType,
        label: fieldLabel.trim(),
        fieldType,
        options,
      });
      setFieldLabel('');
      setFieldOptionsRaw('');
      await onRefreshBootstrap?.();
      onShowToast?.('فیلد سفارشی جدید در پرونده‌ها ایجاد شد.');
    } catch (err: any) {
      onShowToast?.(err?.message || 'خطا در ایجاد فیلد سفارشی', 'error');
    }
  };

  const handleDeleteCustomField = async (id: string) => {
    try {
      await crmApi.deleteCustomField(id);
      await onRefreshBootstrap?.();
      onShowToast?.('فیلد سفارشی حذف شد.');
    } catch (err: any) {
      onShowToast?.(err?.message || 'خطا در حذف فیلد', 'error');
    }
  };

  // --- Handlers: Form Builder ---
  const handleCreateWebForm = async (e: FormEvent) => {
    e.preventDefault();
    if (!newFormTitle.trim()) return;
    const parsedFields = newFormFields
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((label, idx) => ({
        key: `field_${idx + 1}`,
        label,
        required: idx < 2,
        type: 'text' as const,
      }));
    const next = [
      ...webForms,
      {
        id: `wf-${Date.now()}`,
        title: newFormTitle.trim(),
        targetPipelineId: 'p1',
        defaultLeadSource: newFormSource.trim() || 'فرم وب‌سایت',
        assignedExpert: 'واحد فروش',
        fields: parsedFields.length
          ? parsedFields
          : [
              { key: 'name', label: 'نام و نام خانوادگی', required: true, type: 'text' as const },
              { key: 'phone', label: 'شماره موبایل', required: true, type: 'tel' as const },
            ],
        submitButtonLabel: 'ثبت درخواست',
        isActive: true,
        submissionsCount: 0,
        createdAt: getTodayJalaliString(),
      },
    ];
    setWebForms(next);
    setNewFormTitle('');
    await persistLists({ webForms: next }, 'فرم وب جدید ساخته و ذخیره شد.');
  };

  const handleTestWebFormSubmit = async (formId: string) => {
    if (!testSubmitName.trim() || !testSubmitPhone.trim()) {
      onShowToast?.('برای تست فرم، نام و شماره موبایل را وارد کنید.', 'error');
      return;
    }
    const targetForm = webForms.find((f) => f.id === formId) || webForms[0];
    try {
      await crmApi.createInquiry({
        contactName: testSubmitName.trim(),
        contactPhone: testSubmitPhone.trim(),
        channel: 'website',
        title: `ورودی فرم: ${targetForm?.title || 'فرم سایت'}`,
        notes: testSubmitNote.trim() || 'ارسال شده از طریق فرم‌ساز CRM',
      });
      const next = webForms.map((f) =>
        f.id === formId ? { ...f, submissionsCount: (f.submissionsCount || 0) + 1 } : f
      );
      setWebForms(next);
      setTestSubmitName('');
      setTestSubmitPhone('');
      setTestSubmitNote('');
      await persistLists({ webForms: next }, 'فرم با موفقیت تست شد و استعلام واقعی در CRM ثبت گردید.');
    } catch (err: any) {
      onShowToast?.(err?.message || 'خطا در ارسال فرم', 'error');
    }
  };

  // --- Handlers: Surveys ---
  const handleCreateSurvey = async (e: FormEvent) => {
    e.preventDefault();
    if (!newSurveyTitle.trim()) return;
    const next: NonNullable<CrmSettingsLists['surveys']> = [
      ...surveys,
      {
        id: `srv-${Date.now()}`,
        title: newSurveyTitle.trim(),
        triggerEvent: 'after_order_delivery',
        questionText: newSurveyQuestion.trim() || 'میزان رضایت شما از خدمات چقدر است؟',
        scaleType: 'csat_5',
        isActive: true,
        responsesCount: 0,
        averageScore: 5,
      },
    ];
    setSurveys(next);
    setNewSurveyTitle('');
    await persistLists({ surveys: next }, 'فرم نظرسنجی جدید ذخیره شد.');
  };

  const handleRecordSurveyResponse = async (e: FormEvent) => {
    e.preventDefault();
    if (!respCustomerName.trim()) return;
    const targetSurvey = surveys[0];
    const newResp = {
      id: `sr-${Date.now()}`,
      surveyId: targetSurvey?.id || 'srv-1',
      surveyTitle: targetSurvey?.title || 'نظرسنجی رضایت مشتری',
      customerName: respCustomerName.trim(),
      score: Number(respScore) || 5,
      maxScore: 5,
      comment: respComment.trim() || 'بدون توضیح اضافه',
      createdAt: getTodayJalaliString(),
    };
    const nextResps = [newResp, ...surveyResponses];
    const nextSurveys = surveys.map((s, idx) => {
      if (idx !== 0) return s;
      const totalScore = s.averageScore * s.responsesCount + newResp.score;
      const nextCount = s.responsesCount + 1;
      return {
        ...s,
        responsesCount: nextCount,
        averageScore: Number((totalScore / nextCount).toFixed(2)),
      };
    });
    setSurveyResponses(nextResps);
    setSurveys(nextSurveys);
    setRespCustomerName('');
    setRespComment('');
    await persistLists(
      { surveys: nextSurveys, surveyResponses: nextResps },
      'پاسخ نظرسنجی مشتری ثبت و شاخص رضایت بروزرسانی شد.'
    );
  };

  // --- Handlers: Products & Services ---
  const handleQuickAddCatalogItem = async (e: FormEvent) => {
    e.preventDefault();
    if (!quickSku.trim() || !quickName.trim()) {
      onShowToast?.('کد کالا (SKU) و نام محصول الزامی است.', 'error');
      return;
    }
    try {
      const priceVal = Number(quickPrice) || 0;
      await crmApi.createPriceListItem({
        sku: quickSku.trim(),
        title: quickName.trim(),
        category: quickCategory,
        unit: quickUnit,
        basePrice: priceVal,
        prices: {
          'pl-a': priceVal,
        },
        stockQuantity: 100,
        isActive: true,
      });
      setQuickSku('');
      setQuickName('');
      setQuickPrice('');
      await onRefreshBootstrap?.();
      onShowToast?.('محصول جدید به کاتالوگ و لیست قیمت اضافه شد.');
    } catch (err: any) {
      onShowToast?.(err?.message || 'خطا در افزودن محصول', 'error');
    }
  };

  // --- Handlers: Notes ---
  const handleAddNoteTemplate = async (e: FormEvent) => {
    e.preventDefault();
    if (!newNoteTplTitle.trim() || !newNoteTplContent.trim()) return;
    const next = [
      ...noteTemplates,
      {
        id: `nt-${Date.now()}`,
        title: newNoteTplTitle.trim(),
        category: newNoteTplCategory.trim() || 'عمومی',
        content: newNoteTplContent.trim(),
      },
    ];
    setNoteTemplates(next);
    setNewNoteTplTitle('');
    setNewNoteTplContent('');
    await persistLists({ noteTemplates: next }, 'قالب آماده یادداشت ذخیره شد.');
  };

  // --- Handlers: Payment Settings ---
  const handleAddBankAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (!newBankName.trim() || !newSheba.trim()) {
      onShowToast?.('نام بانک و شماره شبا الزامی است.', 'error');
      return;
    }
    const next = {
      ...paymentSettings,
      bankAccounts: [
        ...paymentSettings.bankAccounts,
        {
          id: `ba-${Date.now()}`,
          bankName: newBankName.trim(),
          accountOwner: newAccountOwner.trim() || 'شرکت صنعت‌پیش / قطعه سرام',
          shebaNumber: newSheba.trim(),
          cardNumber: newCardNumber.trim(),
          isDefault: paymentSettings.bankAccounts.length === 0,
        },
      ],
    };
    setPaymentSettings(next);
    setNewBankName('');
    setNewSheba('');
    setNewCardNumber('');
    await persistLists({ paymentSettings: next }, 'حساب بانکی رسمی به پیش‌فاکتورها اضافه شد.');
  };

  return (
    <div className="flex-1 bg-[#f8fafc] p-6 text-right font-sans text-xs select-none" dir="rtl">
      {/* 1. تیکتینگ (Ticketing) */}
      {activeTab === 'ticketing' && (
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
                <Ticket className="w-5 h-5 text-[#009688]" />
                <span>تنظیمات تیکتینگ، دپارتمان‌ها و SLA پشتیبانی</span>
              </h2>
              <p className="text-slate-500 text-xs mt-0.5">
                مدیریت دپارتمان‌های پاسخگویی، زمان تعهد پاسخ (SLA) و ثبت مستقیم تیکت‌های پشتیبانی مشتریان
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
              <h3 className="font-bold text-slate-800">دپارتمان‌های تیکتینگ و پشتیبانی</h3>
              <form onSubmit={handleAddTicketDept} className="flex gap-2">
                <input
                  type="text"
                  value={newTicketDept}
                  onChange={(e) => setNewTicketDept(e.target.value)}
                  placeholder="نام دپارتمان جدید (مثلاً: واحد کنترل کیفیت)..."
                  className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[#009688] hover:bg-[#00796b] text-white font-bold rounded-lg cursor-pointer"
                >
                  افزودن
                </button>
              </form>
              <div className="flex flex-wrap gap-2">
                {ticketingConfig.departments.map((dept) => (
                  <span
                    key={dept}
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 font-semibold"
                  >
                    <span>{dept}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveTicketDept(dept)}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">سقف SLA تیکت فوری (ساعت)</label>
                  <input
                    type="number"
                    value={ticketingConfig.slaHoursUrgent}
                    onChange={(e) =>
                      setTicketingConfig({ ...ticketingConfig, slaHoursUrgent: Number(e.target.value) || 4 })
                    }
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">سقف SLA تیکت عادی (ساعت)</label>
                  <input
                    type="number"
                    value={ticketingConfig.slaHoursNormal}
                    onChange={(e) =>
                      setTicketingConfig({ ...ticketingConfig, slaHoursNormal: Number(e.target.value) || 24 })
                    }
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => persistLists({ ticketingConfig }, 'تنظیمات SLA تیکتینگ ذخیره شد.')}
                className="w-full py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-lg cursor-pointer"
              >
                ذخیره تنظیمات SLA
              </button>
            </div>

            <form
              onSubmit={handleCreateSupportTicket}
              className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
            >
              <h3 className="font-bold text-slate-800">ثبت تیکت پشتیبانی جدید برای مشتری</h3>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">نام مشتری / شرکت</label>
                  <input
                    type="text"
                    value={ticketContactName}
                    onChange={(e) => setTicketContactName(e.target.value)}
                    placeholder="مثلاً: کاشی مرجان"
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">اولویت رسیدگی</label>
                  <select
                    value={ticketPriority}
                    onChange={(e) => setTicketPriority(e.target.value as any)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="low">کم</option>
                    <option value="medium">متوسط</option>
                    <option value="high">بالا</option>
                    <option value="urgent">فوری (SLA ۴ ساعته)</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">موضوع تیکت</label>
                <input
                  type="text"
                  value={ticketSubject}
                  onChange={(e) => setTicketSubject(e.target.value)}
                  placeholder="مثلاً: استعلام مشخصات فنی غلتک آلومینایی..."
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">شرح پیام مشتری</label>
                <textarea
                  rows={2}
                  value={ticketMessage}
                  onChange={(e) => setTicketMessage(e.target.value)}
                  placeholder="توضیحات تکمیلی..."
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2 bg-[#009688] hover:bg-[#00796b] text-white font-bold rounded-lg cursor-pointer"
              >
                ثبت تیکت در سیستم
              </button>
            </form>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-slate-700 flex justify-between">
              <span>تیکت‌های ثبت‌شده در سیستم ({toPersianDigits(bootstrap?.supportTickets?.length || 0)})</span>
            </div>
            <table className="w-full text-right">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600 bg-slate-50/50">
                  <th className="p-3">کد تیکت</th>
                  <th className="p-3">موضوع</th>
                  <th className="p-3">مشتری</th>
                  <th className="p-3">اولویت</th>
                  <th className="p-3">وضعیت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(bootstrap?.supportTickets || []).map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50">
                    <td className="p-3 font-mono font-bold text-slate-700">{t.ticketNo}</td>
                    <td className="p-3 font-bold text-slate-800">{t.subject}</td>
                    <td className="p-3 text-slate-600">{t.contactName}</td>
                    <td className="p-3">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                        {t.priority}
                      </span>
                    </td>
                    <td className="p-3">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {t.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 2. اتومیشن (Automation) */}
      {activeTab === 'automation' && (
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
                <Workflow className="w-5 h-5 text-[#009688]" />
                <span>موتور اتومیشن و گردش‌کار هوشمند CRM</span>
              </h2>
              <p className="text-slate-500 text-xs mt-0.5">
                تعریف قوانین خودکار برای پیگیری پیش‌فاکتورهای منقضی، سررسید چک‌ها و استعلام‌های بی‌پاسخ
              </p>
            </div>
            <button
              type="button"
              disabled={autoRunning}
              onClick={handleRunAutomationsNow}
              className="px-4 py-2 bg-[#1c2841] hover:bg-[#27385a] text-white font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{autoRunning ? 'در حال اجرا...' : 'اجرای فوری قوانین اتومیشن'}</span>
            </button>
          </div>

          <form
            onSubmit={handleCreateAutomation}
            className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">عنوان قانون اتومیشن</label>
              <input
                type="text"
                value={autoRuleName}
                onChange={(e) => setAutoRuleName(e.target.value)}
                placeholder="مثلاً: هشدار پیگیری پیش‌فاکتور..."
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">رویداد آغازگر (Trigger)</label>
              <select
                value={autoTriggerType}
                onChange={(e) => setAutoTriggerType(e.target.value as any)}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                <option value="inquiry_unanswered">استعلام بی‌پاسخ بیش از ۲۴ ساعت</option>
                <option value="proforma_expired">انقضای اعتبار پیش‌فاکتور</option>
                <option value="cheque_due_soon">نزدیک شدن به سررسید چک صیادی</option>
                <option value="order_stalled">توقف سفارش در مرحله تامین</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">اقدام خودکار (Action)</label>
              <select
                value={autoActionType}
                onChange={(e) => setAutoActionType(e.target.value as any)}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                <option value="create_activity">ایجاد فعالیت پیگیری برای کارشناس</option>
                <option value="send_notification">ارسال اعلان فوری در میز کار</option>
                <option value="send_sms">ارسال پیامک خودکار به مشتری</option>
              </select>
            </div>
            <button
              type="submit"
              className="py-2 bg-[#009688] hover:bg-[#00796b] text-white font-bold rounded-lg cursor-pointer"
            >
              افزودن قانون جدید
            </button>
          </form>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full text-right">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
                  <th className="p-3">عنوان قانون</th>
                  <th className="p-3">شرط اجرا</th>
                  <th className="p-3">عملیات خودکار</th>
                  <th className="p-3">دفعات اجرا</th>
                  <th className="p-3 text-center">وضعیت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(bootstrap?.automationRules || []).map((rule) => (
                  <tr key={rule.id} className="hover:bg-slate-50">
                    <td className="p-3 font-bold text-slate-800">{rule.name}</td>
                    <td className="p-3 font-mono text-slate-600">{rule.triggerType}</td>
                    <td className="p-3 font-mono text-slate-600">{rule.actionType}</td>
                    <td className="p-3 font-bold text-teal-700">{toPersianDigits(rule.executionCount || 0)} بار</td>
                    <td className="p-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleToggleAutomation(rule.id, rule.isActive)}
                        className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                          rule.isActive
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-slate-100 text-slate-500 border border-slate-200'
                        }`}
                      >
                        {rule.isActive ? 'فعال' : 'غیرفعال'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. رزرواسیون (Reservation) */}
      {activeTab === 'reservation' && (
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="border-b border-slate-200 pb-3">
            <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
              <CalendarClock className="w-5 h-5 text-[#009688]" />
              <span>سیستم رزرواسیون جلسات مشاوره فنی و بازدید کارخانه</span>
            </h2>
            <p className="text-slate-500 text-xs mt-0.5">
              تعریف بازه‌های زمانی مشاوره و ثبت نوبت برای مشتریان (همراه با ثبت خودکار در تقویم فعالیت‌های CRM)
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <form onSubmit={handleAddSlot} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <h3 className="font-bold text-slate-800">تعریف بازه زمانی جدید</h3>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">عنوان جلسه / خدمت</label>
                <input
                  type="text"
                  value={newSlotTitle}
                  onChange={(e) => setNewSlotTitle(e.target.value)}
                  placeholder="مثلاً: مشاوره خط لعاب و بدنه سرامیک"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">روزهای هفته</label>
                  <input
                    type="text"
                    value={newSlotDay}
                    onChange={(e) => setNewSlotDay(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">بازه ساعت</label>
                  <input
                    type="text"
                    value={newSlotTimeWindow}
                    onChange={(e) => setNewSlotTimeWindow(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full py-2 bg-[#009688] hover:bg-[#00796b] text-white font-bold rounded-lg cursor-pointer"
              >
                افزودن بازه رزرواسیون
              </button>
            </form>

            <form
              onSubmit={handleBookReservation}
              className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
            >
              <h3 className="font-bold text-slate-800">ثبت نوبت رزرو برای مشتری</h3>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">نام مشتری / کارخانه</label>
                  <input
                    type="text"
                    value={bookCustomerName}
                    onChange={(e) => setBookCustomerName(e.target.value)}
                    placeholder="مثلاً: مهندس کریمی - کاشی الوند"
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">شماره تماس</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={bookCustomerPhone}
                    onChange={(e) => setBookCustomerPhone(e.target.value)}
                    placeholder="0912..."
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono text-left"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">انتخاب بازه مشاوره</label>
                  <select
                    value={bookSlotId}
                    onChange={(e) => setBookSlotId(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
                  >
                    {reservationSlots.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title} ({s.timeWindow})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">تاریخ شمسی</label>
                  <input
                    type="text"
                    value={bookDateJalali}
                    onChange={(e) => setBookDateJalali(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-lg cursor-pointer"
              >
                ثبت نوبت و افزودن به تقویم فعالیت‌ها
              </button>
            </form>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
              نوبت‌های رزرو شده ({toPersianDigits(reservations.length)})
            </div>
            <table className="w-full text-right">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600 bg-slate-50/50">
                  <th className="p-3">مشتری</th>
                  <th className="p-3">شماره تماس</th>
                  <th className="p-3">بازه انتخابی</th>
                  <th className="p-3">تاریخ رزرو</th>
                  <th className="p-3">وضعیت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reservations.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-6 text-center text-slate-400">
                      هنوز نوبتی ثبت نشده است. از فرم بالا اولین رزرو را ثبت کنید.
                    </td>
                  </tr>
                ) : (
                  reservations.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="p-3 font-bold text-slate-800">{r.customerName}</td>
                      <td className="p-3 font-mono text-slate-600" dir="ltr">
                        {toPersianDigits(r.customerMobile)}
                      </td>
                      <td className="p-3 text-slate-700">{r.slotTitle}</td>
                      <td className="p-3 font-mono text-slate-600">{toPersianDigits(r.dateJalali)}</td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          قطعی شده
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. فیلدها (Custom Fields) */}
      {activeTab === 'fields' && (
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="border-b border-slate-200 pb-3">
            <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
              <Sliders className="w-5 h-5 text-[#009688]" />
              <span>مدیریت فیلدهای سفارشی پرونده‌ها (اشخاص، معاملات، سفارش‌ها)</span>
            </h2>
            <p className="text-slate-500 text-xs mt-0.5">
              هر فیلدی که در این بخش تعریف کنید، بلافاصله در نمای تمام‌صفحه پرونده مشتریان، معاملات و سفارش‌ها قابل مقداردهی است.
            </p>
          </div>

          <form
            onSubmit={handleCreateCustomField}
            className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">بخش هدف</label>
              <select
                value={fieldEntityType}
                onChange={(e) => setFieldEntityType(e.target.value as any)}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                <option value="contact">اشخاص و شرکت‌ها (مشتریان)</option>
                <option value="deal">معاملات (کاریز فروش)</option>
                <option value="order">سفارش‌ها و حواله‌ها</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">عنوان فیلد</label>
              <input
                type="text"
                value={fieldLabel}
                onChange={(e) => setFieldLabel(e.target.value)}
                placeholder="مثلاً: ظرفیت کوره / تناژ مصرفی ماهانه"
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">نوع داده فیلد</label>
              <select
                value={fieldType}
                onChange={(e) => setFieldType(e.target.value as any)}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                <option value="text">متن آزاد</option>
                <option value="number">عدد / مقدار</option>
                <option value="date">تاریخ شمسی</option>
                <option value="select">لیست کشویی (چندگزینه‌ای)</option>
                <option value="checkbox">بله / خیر (تیک‌دار)</option>
              </select>
            </div>
            <button
              type="submit"
              className="py-2 bg-[#009688] hover:bg-[#00796b] text-white font-bold rounded-lg cursor-pointer"
            >
              ایجاد فیلد سفارشی
            </button>
            {fieldType === 'select' && (
              <div className="md:col-span-4">
                <label className="block text-[11px] text-slate-600 mb-1">
                  گزینه‌های لیست کشویی (با کاما جدا کنید)
                </label>
                <input
                  type="text"
                  value={fieldOptionsRaw}
                  onChange={(e) => setFieldOptionsRaw(e.target.value)}
                  placeholder="مثلاً: کوره رولری, کوره تونلی, پرس هیدرولیک"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
            )}
          </form>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full text-right">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
                  <th className="p-3">عنوان فیلد</th>
                  <th className="p-3">بخش مربوطه</th>
                  <th className="p-3">نوع فیلد</th>
                  <th className="p-3 w-20 text-center">حذف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(bootstrap?.customFieldDefinitions || []).map((f) => (
                  <tr key={f.id} className="hover:bg-slate-50">
                    <td className="p-3 font-bold text-slate-800">{f.label}</td>
                    <td className="p-3 text-slate-600">
                      {f.entityType === 'contact'
                        ? 'اشخاص و شرکت‌ها'
                        : f.entityType === 'deal'
                        ? 'معاملات'
                        : 'سفارش‌ها'}
                    </td>
                    <td className="p-3 font-mono text-slate-600">{f.fieldType}</td>
                    <td className="p-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomField(f.id)}
                        className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 5. فرم ساز (Form Builder) */}
      {activeTab === 'formBuilder' && (
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="border-b border-slate-200 pb-3">
            <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
              <FileCode2 className="w-5 h-5 text-[#009688]" />
              <span>فرم‌ساز وب (Web-to-Lead) و دریافت خودکار استعلام</span>
            </h2>
            <p className="text-slate-500 text-xs mt-0.5">
              ساخت فرم‌های استعلام آنلاین برای قرارگیری در سایت و لندینگ‌پیج‌ها با ثبت مستقیم سرنخ در کاریز CRM
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <form onSubmit={handleCreateWebForm} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <h3 className="font-bold text-slate-800">ساخت فرم ورودی جدید</h3>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">عنوان فرم</label>
                <input
                  type="text"
                  value={newFormTitle}
                  onChange={(e) => setNewFormTitle(e.target.value)}
                  placeholder="مثلاً: فرم درخواست کاتالوگ و لیست قیمت نمایشگاه"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">شیوه آشنایی اختصاص‌یافته</label>
                <input
                  type="text"
                  value={newFormSource}
                  onChange={(e) => setNewFormSource(e.target.value)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">فیلدهای فرم (با کاما جدا کنید)</label>
                <input
                  type="text"
                  value={newFormFields}
                  onChange={(e) => setNewFormFields(e.target.value)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2 bg-[#009688] hover:bg-[#00796b] text-white font-bold rounded-lg cursor-pointer"
              >
                ذخیره و تولید کد فرم
              </button>
            </form>

            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <h3 className="font-bold text-slate-800">تست زنده ارسال فرم (ثبت واقعی در استعلام‌های CRM)</h3>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">نام متقاضی</label>
                  <input
                    type="text"
                    value={testSubmitName}
                    onChange={(e) => setTestSubmitName(e.target.value)}
                    placeholder="مثلاً: مهندس نادری"
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">شماره موبایل</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={testSubmitPhone}
                    onChange={(e) => setTestSubmitPhone(e.target.value)}
                    placeholder="0912..."
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono text-left"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">شرح نیاز / کد قطعه</label>
                <input
                  type="text"
                  value={testSubmitNote}
                  onChange={(e) => setTestSubmitNote(e.target.value)}
                  placeholder="مثلاً: استعلام ۲۰۰ عدد غلتک سرامیکی..."
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="button"
                onClick={() => handleTestWebFormSubmit(webForms[0]?.id || 'wf-1')}
                className="w-full py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-lg cursor-pointer"
              >
                ارسال تستی فرم و ایجاد استعلام در CRM
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {webForms.map((form) => (
              <div
                key={form.id}
                className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="font-bold text-slate-800 text-sm">{form.title}</div>
                  <div className="text-slate-500 text-[11px]">
                    کانال ورودی: <span className="font-semibold text-slate-700">{form.defaultLeadSource}</span> | فیلدها:{' '}
                    {form.fields.map((f) => f.label).join('، ')}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="px-3 py-1 rounded-full bg-teal-50 text-teal-800 border border-teal-200 font-bold">
                    {toPersianDigits(form.submissionsCount)} ورودی ثبت‌شده
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(
                        `<iframe src="${window.location.origin}/?form=${form.id}" width="100%" height="480" frameborder="0"></iframe>`
                      );
                      setCopiedFormId(form.id);
                      onShowToast?.('کد Embed فرم کپی شد.');
                      setTimeout(() => setCopiedFormId(null), 2000);
                    }}
                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-bold flex items-center gap-1 cursor-pointer"
                  >
                    {copiedFormId === form.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>کپی کد Embed</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 6. نظرسنجی (Surveys) */}
      {activeTab === 'surveys' && (
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="border-b border-slate-200 pb-3">
            <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
              <SmilePlus className="w-5 h-5 text-[#009688]" />
              <span>نظرسنجی رضایت مشتریان (CSAT & NPS)</span>
            </h2>
            <p className="text-slate-500 text-xs mt-0.5">
              سنجش امتیاز رضایت مشتریان پس از صدور فاکتور و تحویل سفارش همراه با محاسبه زنده میانگین امتیاز
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <form onSubmit={handleCreateSurvey} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <h3 className="font-bold text-slate-800">تعریف فرم نظرسنجی جدید</h3>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">عنوان نظرسنجی</label>
                <input
                  type="text"
                  value={newSurveyTitle}
                  onChange={(e) => setNewSurveyTitle(e.target.value)}
                  placeholder="مثلاً: ارزیابی کیفیت خدمات پس از فروش"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">متن سوال نظرسنجی</label>
                <input
                  type="text"
                  value={newSurveyQuestion}
                  onChange={(e) => setNewSurveyQuestion(e.target.value)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2 bg-[#009688] hover:bg-[#00796b] text-white font-bold rounded-lg cursor-pointer"
              >
                ایجاد فرم نظرسنجی
              </button>
            </form>

            <form
              onSubmit={handleRecordSurveyResponse}
              className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
            >
              <h3 className="font-bold text-slate-800">ثبت امتیاز و نظر مشتری</h3>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">نام مشتری / شرکت</label>
                  <input
                    type="text"
                    value={respCustomerName}
                    onChange={(e) => setRespCustomerName(e.target.value)}
                    placeholder="مثلاً: کاشی سعدی"
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">امتیاز رضایت (۱ تا ۵)</label>
                  <select
                    value={respScore}
                    onChange={(e) => setRespScore(Number(e.target.value))}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value={5}>۵ - بسیار عالی</option>
                    <option value={4}>۴ - خوب</option>
                    <option value={3}>۳ - متوسط</option>
                    <option value={2}>۲ - ضعیف</option>
                    <option value={1}>۱ - ناراضی</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">نظر تکمیلی مشتری</label>
                <input
                  type="text"
                  value={respComment}
                  onChange={(e) => setRespComment(e.target.value)}
                  placeholder="مثلاً: بسته‌بندی عالی و ارسال به موقع بود..."
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-lg cursor-pointer"
              >
                ثبت پاسخ در دیتابیس
              </button>
            </form>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {surveys.map((s) => (
              <div key={s.id} className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between">
                <div>
                  <div className="font-bold text-slate-800 text-sm">{s.title}</div>
                  <div className="text-[11px] text-slate-500 mt-1">{s.questionText}</div>
                </div>
                <div className="text-left">
                  <div className="text-base font-extrabold text-emerald-700">
                    {toPersianDigits(s.averageScore)} / ۵
                  </div>
                  <div className="text-[11px] text-slate-500">از {toPersianDigits(s.responsesCount)} پاسخ</div>
                </div>
              </div>
            ))}
          </div>

          {surveyResponses.length > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
                آخرین نظرات ثبت‌شده مشتریان
              </div>
              <div className="divide-y divide-slate-100">
                {surveyResponses.map((r) => (
                  <div key={r.id} className="p-3 flex items-center justify-between">
                    <div>
                      <span className="font-bold text-slate-800">{r.customerName}</span>
                      <span className="mx-2 text-slate-300">|</span>
                      <span className="text-slate-600">{r.comment}</span>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold">
                      امتیاز {toPersianDigits(r.score)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 7. محصولات و خدمات (Products & Services) */}
      {activeTab === 'products' && (
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="border-b border-slate-200 pb-3">
            <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
              <Package className="w-5 h-5 text-[#009688]" />
              <span>تنظیمات محصولات، واحدهای شمارش و دسته‌بندی کالاها</span>
            </h2>
            <p className="text-slate-500 text-xs mt-0.5">
              مدیریت واحدهای اندازه‌گیری، گروه کالاها و افزودن سریع محصول جدید به کاتالوگ اصلی CRM
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <h3 className="font-bold text-slate-800">واحدهای شمارش کالا</h3>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newUnitName.trim() || productUnits.includes(newUnitName.trim())) return;
                  const next = [...productUnits, newUnitName.trim()];
                  setProductUnits(next);
                  setNewUnitName('');
                  await persistLists({ productUnits: next }, 'واحد شمارش جدید ذخیره شد.');
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={newUnitName}
                  onChange={(e) => setNewUnitName(e.target.value)}
                  placeholder="واحد جدید (مثلاً: پالت، بشکه)..."
                  className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[#009688] text-white font-bold rounded-lg cursor-pointer"
                >
                  افزودن
                </button>
              </form>
              <div className="flex flex-wrap gap-1.5">
                {productUnits.map((u) => (
                  <span
                    key={u}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-100 border border-slate-200 font-semibold"
                  >
                    <span>{u}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        const next = productUnits.filter((x) => x !== u);
                        setProductUnits(next);
                        await persistLists({ productUnits: next }, 'واحد شمارش حذف شد.');
                      }}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <h3 className="font-bold text-slate-800">دسته‌بندی‌های فنی محصولات</h3>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newCategoryName.trim() || productCategories.includes(newCategoryName.trim())) return;
                  const next = [...productCategories, newCategoryName.trim()];
                  setProductCategories(next);
                  setNewCategoryName('');
                  await persistLists({ productCategories: next }, 'دسته‌بندی جدید ذخیره شد.');
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="دسته‌بندی جدید..."
                  className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[#009688] text-white font-bold rounded-lg cursor-pointer"
                >
                  افزودن
                </button>
              </form>
              <div className="flex flex-wrap gap-1.5">
                {productCategories.map((c) => (
                  <span
                    key={c}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-100 border border-slate-200 font-semibold"
                  >
                    <span>{c}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        const next = productCategories.filter((x) => x !== c);
                        setProductCategories(next);
                        await persistLists({ productCategories: next }, 'دسته‌بندی حذف شد.');
                      }}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          </div>

          <form
            onSubmit={handleQuickAddCatalogItem}
            className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-6 gap-2.5 items-end"
          >
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">کد فنی کالا (SKU)</label>
              <input
                type="text"
                dir="ltr"
                value={quickSku}
                onChange={(e) => setQuickSku(e.target.value)}
                placeholder="SP-901"
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono text-left"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-[11px] text-slate-600 mb-1">نام رسمی محصول</label>
              <input
                type="text"
                value={quickName}
                onChange={(e) => setQuickName(e.target.value)}
                placeholder="مثلاً: غلتک سرامیکی آلومینا قطر ۵۰"
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">واحد</label>
              <select
                value={quickUnit}
                onChange={(e) => setQuickUnit(e.target.value)}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                {productUnits.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">قیمت پایه (ریال)</label>
              <input
                type="number"
                dir="ltr"
                value={quickPrice}
                onChange={(e) => setQuickPrice(e.target.value)}
                placeholder="12500000"
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono text-left"
              />
            </div>
            <button
              type="submit"
              className="py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-lg cursor-pointer"
            >
              ثبت سریع کالا
            </button>
          </form>
        </div>
      )}

      {/* 8. یادداشت ها (Notes & Templates) */}
      {activeTab === 'notes' && (
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="border-b border-slate-200 pb-3">
            <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
              <StickyNote className="w-5 h-5 text-[#009688]" />
              <span>قالب‌های آماده یادداشت و آرشیو سراسری یادداشت‌های پرونده‌ها</span>
            </h2>
            <p className="text-slate-500 text-xs mt-0.5">
              تعریف متن‌های استاندارد مذاکرات و مشاهده تمام یادداشت‌های ثبت‌شده روی پرونده مشتریان و معاملات
            </p>
          </div>

          <form
            onSubmit={handleAddNoteTemplate}
            className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">عنوان قالب یادداشت</label>
              <input
                type="text"
                value={newNoteTplTitle}
                onChange={(e) => setNewNoteTplTitle(e.target.value)}
                placeholder="مثلاً: تایید نمونه آزمایشگاهی"
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">دسته‌بندی</label>
              <input
                type="text"
                value={newNoteTplCategory}
                onChange={(e) => setNewNoteTplCategory(e.target.value)}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">متن پیش‌فرض یادداشت</label>
              <input
                type="text"
                value={newNoteTplContent}
                onChange={(e) => setNewNoteTplContent(e.target.value)}
                placeholder="متن کامل..."
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              className="py-2 bg-[#009688] hover:bg-[#00796b] text-white font-bold rounded-lg cursor-pointer"
            >
              ذخیره قالب یادداشت
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {noteTemplates.map((tpl) => (
              <div key={tpl.id} className="bg-white rounded-xl border border-slate-200 p-3.5 flex justify-between gap-2">
                <div>
                  <div className="font-bold text-slate-800">
                    {tpl.title}{' '}
                    <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-600">{tpl.category}</span>
                  </div>
                  <p className="text-slate-600 mt-1 leading-relaxed">{tpl.content}</p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const next = noteTemplates.filter((x) => x.id !== tpl.id);
                    setNoteTemplates(next);
                    await persistLists({ noteTemplates: next }, 'قالب یادداشت حذف شد.');
                  }}
                  className="text-slate-400 hover:text-rose-600 self-start p-1 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="font-bold text-slate-700">
                یادداشت‌های ثبت‌شده در پرونده‌ها ({toPersianDigits(bootstrap?.dossierNotes?.length || 0)})
              </span>
              <input
                type="text"
                value={noteSearch}
                onChange={(e) => setNoteSearch(e.target.value)}
                placeholder="جستجو در متن یادداشت‌ها..."
                className="px-3 py-1 border border-slate-300 rounded-lg bg-white text-xs"
              />
            </div>
            <div className="divide-y divide-slate-100">
              {(bootstrap?.dossierNotes || [])
                .filter((n) => !noteSearch.trim() || n.content.includes(noteSearch.trim()))
                .map((note) => (
                  <div key={note.id} className="p-3.5 flex items-center justify-between">
                    <div>
                      <div className="text-slate-800 font-medium">{note.content}</div>
                      <div className="text-[11px] text-slate-400 mt-1">
                        نویسنده: {note.authorName} | بخش: {note.entityType}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await crmApi.deleteDossierNote(note.id);
                        await onRefreshBootstrap?.();
                        onShowToast?.('یادداشت از پرونده حذف شد.');
                      }}
                      className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* 9. اتصال به سرورهای دیگر (Integrations) */}
      {activeTab === 'integrations' && (
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="border-b border-slate-200 pb-3">
            <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
              <Server className="w-5 h-5 text-[#009688]" />
              <span>اتصال زنده به سرورهای خارجی (وب‌سایت، حسابداری و وب‌هوک‌ها)</span>
            </h2>
            <p className="text-slate-500 text-xs mt-0.5">
              پیکربندی ارتباط دوطرفه با سرور sanatpish.com، نرم‌افزار حسابداری و کلیدهای API
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-slate-800">سرور سایت sanatpish.com (OAuth2 / REST)</h3>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  {bootstrap?.sanatpishConfig?.lastSyncStatus === 'success' ? 'متصل' : 'آماده اتصال'}
                </span>
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">آدرس سرور سایت</label>
                <input
                  type="text"
                  dir="ltr"
                  value={siteBaseUrl}
                  onChange={(e) => setSiteBaseUrl(e.target.value)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono text-left"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Client ID</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={siteClientId}
                    onChange={(e) => setSiteClientId(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono text-left"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Client Secret</label>
                  <input
                    type="password"
                    dir="ltr"
                    value={siteClientSecret}
                    onChange={(e) => setSiteClientSecret(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono text-left"
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await crmApi.saveSanatpishConfig({
                        baseUrl: siteBaseUrl,
                        clientId: siteClientId,
                        ...(siteClientSecret ? { clientSecret: siteClientSecret } : {}),
                      });
                      await onRefreshBootstrap?.();
                      onShowToast?.('تنظیمات سرور سایت ذخیره شد.');
                    } catch (err: any) {
                      onShowToast?.(err?.message || 'خطا در ذخیره تنظیمات سایت', 'error');
                    }
                  }}
                  className="flex-1 py-2 bg-[#009688] hover:bg-[#00796b] text-white font-bold rounded-lg cursor-pointer"
                >
                  ذخیره تنظیمات سایت
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await crmApi.testSanatpishConnection();
                      await onRefreshBootstrap?.();
                      onShowToast?.(res?.data?.message || 'اتصال به سرور sanatpish.com برقرار است.');
                    } catch (err: any) {
                      onShowToast?.(err?.message || 'خطا در تست اتصال سایت', 'error');
                    }
                  }}
                  className="px-3 py-2 bg-slate-900 text-white font-bold rounded-lg cursor-pointer flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>تست اتصال</span>
                </button>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-slate-800">سرور نرم‌افزار حسابداری و انبار</h3>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                  {bootstrap?.accountingConfig?.lastSyncStatus || 'آماده'}
                </span>
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">نام نرم‌افزار حسابداری</label>
                <input
                  type="text"
                  value={accProvider}
                  onChange={(e) => setAccProvider(e.target.value)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">Endpoint وب‌سرویس حسابداری</label>
                <input
                  type="text"
                  dir="ltr"
                  value={accBaseUrl}
                  onChange={(e) => setAccBaseUrl(e.target.value)}
                  placeholder="https://erp.company.local/api"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono text-left"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await crmApi.saveAccountingConfig({
                        providerName: accProvider,
                        baseUrl: accBaseUrl,
                      });
                      await onRefreshBootstrap?.();
                      onShowToast?.('تنظیمات وب‌سرویس حسابداری ذخیره شد.');
                    } catch (err: any) {
                      onShowToast?.(err?.message || 'خطا در ذخیره تنظیمات حسابداری', 'error');
                    }
                  }}
                  className="flex-1 py-2 bg-[#009688] hover:bg-[#00796b] text-white font-bold rounded-lg cursor-pointer"
                >
                  ذخیره تنظیمات حسابداری
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await crmApi.testAccountingConnection();
                      onShowToast?.(res.message || 'اتصال حسابداری بررسی شد.');
                    } catch (err: any) {
                      onShowToast?.(err?.message || 'خطا در تست حسابداری', 'error');
                    }
                  }}
                  className="px-3 py-2 bg-slate-900 text-white font-bold rounded-lg cursor-pointer"
                >
                  تست حسابداری
                </button>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <h3 className="font-bold text-slate-800">کلیدهای دسترسی وب‌سرویس CRM (API Keys)</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newApiKeyName.trim()) return;
                try {
                  const res = await crmApi.createApiKey(newApiKeyName.trim());
                  setGeneratedKeyPlain(res.plaintextKey);
                  setNewApiKeyName('');
                  await onRefreshBootstrap?.();
                  onShowToast?.('کلید API جدید تولید شد.');
                } catch (err: any) {
                  onShowToast?.(err?.message || 'خطا در تولید کلید API', 'error');
                }
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newApiKeyName}
                onChange={(e) => setNewApiKeyName(e.target.value)}
                placeholder="عنوان کلید (مثلاً: اتصال ووکامرس سایت)..."
                className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="px-4 py-1.5 bg-[#009688] text-white font-bold rounded-lg cursor-pointer"
              >
                تولید کلید جدید
              </button>
            </form>
            {generatedKeyPlain && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 font-mono text-left" dir="ltr">
                API Key: <strong>{generatedKeyPlain}</strong>
              </div>
            )}
            <div className="divide-y divide-slate-100">
              {(bootstrap?.websiteIntegration?.apiKeys || []).map((k) => (
                <div key={k.id} className="py-2 flex items-center justify-between">
                  <div>
                    <span className="font-bold text-slate-800">{k.name}</span>
                    <span className="mx-2 font-mono text-slate-500" dir="ltr">
                      {k.preview}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await crmApi.deleteApiKey(k.id);
                      await onRefreshBootstrap?.();
                      onShowToast?.('کلید API ابطال شد.');
                    }}
                    className="text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 10. تنظیمات پرداخت (Payment Settings) */}
      {activeTab === 'payment' && (
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="border-b border-slate-200 pb-3">
            <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-[#009688]" />
              <span>تنظیمات پرداخت، حساب‌های بانکی رسمی و سیاست‌های اعتباری</span>
            </h2>
            <p className="text-slate-500 text-xs mt-0.5">
              مدیریت شماره‌های شبا و کارت درج‌شده در پیش‌فاکتورها، درگاه پرداخت آنلاین و قوانین چک صیادی
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <form onSubmit={handleAddBankAccount} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <h3 className="font-bold text-slate-800">افزودن حساب بانکی رسمی (جهت درج در پیش‌فاکتور)</h3>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">نام بانک</label>
                  <input
                    type="text"
                    value={newBankName}
                    onChange={(e) => setNewBankName(e.target.value)}
                    placeholder="مثلاً: بانک ملت / سامان"
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">نام صاحب حساب</label>
                  <input
                    type="text"
                    value={newAccountOwner}
                    onChange={(e) => setNewAccountOwner(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">شماره شبا (IR)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={newSheba}
                  onChange={(e) => setNewSheba(e.target.value)}
                  placeholder="IR..."
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono text-left"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">شماره کارت</label>
                <input
                  type="text"
                  dir="ltr"
                  value={newCardNumber}
                  onChange={(e) => setNewCardNumber(e.target.value)}
                  placeholder="6104-3378-...."
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono text-left"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2 bg-[#009688] hover:bg-[#00796b] text-white font-bold rounded-lg cursor-pointer"
              >
                افزودن حساب بانکی
              </button>
            </form>

            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <h3 className="font-bold text-slate-800">درگاه پرداخت آنلاین و سیاست چک صیادی</h3>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">سرویس‌دهنده درگاه پرداخت اینترنتی</label>
                <select
                  value={paymentSettings.onlineGatewayProvider}
                  onChange={(e) =>
                    setPaymentSettings({ ...paymentSettings, onlineGatewayProvider: e.target.value as any })
                  }
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="mellat">بهپرداخت ملت (شاپرک)</option>
                  <option value="saman">پرداخت الکترونیک سامان (سپ)</option>
                  <option value="parsian">تجارت الکترونیک پارسیان</option>
                  <option value="zarinpal">زرین‌پال</option>
                  <option value="none">غیرفعال</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">کد پذیرنده (Merchant ID)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={paymentSettings.merchantIdMasked}
                    onChange={(e) => setPaymentSettings({ ...paymentSettings, merchantIdMasked: e.target.value })}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono text-left"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">مهلت تسویه اعتباری پیش‌فرض (روز)</label>
                  <input
                    type="number"
                    value={paymentSettings.defaultCreditDays}
                    onChange={(e) =>
                      setPaymentSettings({ ...paymentSettings, defaultCreditDays: Number(e.target.value) || 30 })
                    }
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={paymentSettings.requireSayadVerificationForCheques}
                  onChange={(e) =>
                    setPaymentSettings({
                      ...paymentSettings,
                      requireSayadVerificationForCheques: e.target.checked,
                    })
                  }
                  className="accent-[#009688]"
                />
                <span className="font-semibold text-slate-700">
                  الزام ثبت شناسه ۱۶ رقمی صیادی برای تمامی پرداخت‌های چکی
                </span>
              </label>
              <button
                type="button"
                onClick={() => persistLists({ paymentSettings }, 'تنظیمات پرداخت و سیاست مالی ذخیره شد.')}
                className="w-full py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-lg cursor-pointer"
              >
                ذخیره سیاست‌های پرداخت
              </button>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
              حساب‌های بانکی فعال سازمان ({toPersianDigits(paymentSettings.bankAccounts.length)})
            </div>
            <div className="divide-y divide-slate-100">
              {paymentSettings.bankAccounts.map((ba) => (
                <div key={ba.id} className="p-3.5 flex items-center justify-between">
                  <div>
                    <div className="font-bold text-slate-800">
                      {ba.bankName} — <span className="text-slate-600">{ba.accountOwner}</span>
                    </div>
                    <div className="font-mono text-slate-500 mt-0.5" dir="ltr">
                      SHEBA: {ba.shebaNumber} | CARD: {ba.cardNumber}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const next = {
                        ...paymentSettings,
                        bankAccounts: paymentSettings.bankAccounts.filter((x) => x.id !== ba.id),
                      };
                      setPaymentSettings(next);
                      await persistLists({ paymentSettings: next }, 'حساب بانکی حذف شد.');
                    }}
                    className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 11. سوابق (Audit Logs) */}
      {activeTab === 'auditLogs' && (
        <div className="max-w-5xl mx-auto space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-200 pb-3 gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
                <History className="w-5 h-5 text-[#009688]" />
                <span>سوابق امنیتی، عملیاتی و لاگ‌های وب‌سرویس (Audit Logs)</span>
              </h2>
              <p className="text-slate-500 text-xs mt-0.5">
                ثبت لحظه‌ای تمامی تغییرات کاربران، ورود و خروج، صدور اسناد مالی و فراخوانی‌های API
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAuditSubTab('system')}
                className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                  auditSubTab === 'system' ? 'bg-[#009688] text-white' : 'bg-white border border-slate-200 text-slate-700'
                }`}
              >
                سوابق عملیات کاربران ({toPersianDigits(bootstrap?.auditLogs?.length || 0)})
              </button>
              <button
                type="button"
                onClick={() => setAuditSubTab('api')}
                className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                  auditSubTab === 'api' ? 'bg-[#009688] text-white' : 'bg-white border border-slate-200 text-slate-700'
                }`}
              >
                لاگ تبادل سرور و API ({toPersianDigits(bootstrap?.apiAuditLogs?.length || 0)})
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2">
            <Search className="w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="جستجو در نام کاربر، نوع عملیات، خلاصه رویداد یا آدرس API..."
              className="flex-1 bg-transparent focus:outline-none"
            />
          </div>

          {auditSubTab === 'system' ? (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <table className="w-full text-right">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
                    <th className="p-3">زمان</th>
                    <th className="p-3">کاربر اقدام‌کننده</th>
                    <th className="p-3">بخش / عملیات</th>
                    <th className="p-3">شرح کامل رویداد</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(bootstrap?.auditLogs || [])
                    .filter(
                      (l) =>
                        !auditSearch.trim() ||
                        l.summary?.includes(auditSearch.trim()) ||
                        l.actorName?.includes(auditSearch.trim()) ||
                        l.action?.includes(auditSearch.trim())
                    )
                    .slice(0, 60)
                    .map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="p-3 font-mono text-slate-500 text-[11px]">
                          {toPersianDigits(new Date(log.createdAt).toLocaleString('fa-IR'))}
                        </td>
                        <td className="p-3 font-bold text-slate-800">{log.actorName}</td>
                        <td className="p-3 font-mono text-teal-700">
                          {log.entityType} / {log.action}
                        </td>
                        <td className="p-3 text-slate-700">{log.summary}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <table className="w-full text-right">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
                    <th className="p-3">زمان</th>
                    <th className="p-3">جهت</th>
                    <th className="p-3">مسیر (Endpoint)</th>
                    <th className="p-3">کد وضعیت</th>
                    <th className="p-3">خلاصه پاسخ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(bootstrap?.apiAuditLogs || [])
                    .filter(
                      (l) =>
                        !auditSearch.trim() ||
                        l.path?.includes(auditSearch.trim()) ||
                        l.summary?.includes(auditSearch.trim())
                    )
                    .slice(0, 60)
                    .map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="p-3 font-mono text-slate-500">{toPersianDigits(log.timestamp)}</td>
                        <td className="p-3 font-bold text-slate-700">{log.direction}</td>
                        <td className="p-3 font-mono text-left text-slate-700" dir="ltr">
                          {log.method} {log.path}
                        </td>
                        <td className="p-3 font-mono font-bold text-emerald-700">{log.statusCode}</td>
                        <td className="p-3 text-slate-600">{log.summary}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 12. دلایل شکست (Fallback if rendered here) */}
      {activeTab === 'lostReasons' && (
        <div className="max-w-4xl mx-auto space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-800">دلایل شکست (ناموفق شدن معاملات)</h2>
            </div>
          </div>
          <form onSubmit={handleAddReason} className="flex gap-2">
            <input
              type="text"
              value={newReasonTitle}
              onChange={(e) => setNewReasonTitle(e.target.value)}
              placeholder="عنوان دلیل شکست جدید..."
              className="flex-1 px-3 py-2 border border-slate-300 rounded-md bg-white"
            />
            <button type="submit" className="bg-[#009688] text-white px-4 py-2 rounded-md font-bold cursor-pointer">
              افزودن دلیل
            </button>
          </form>
          <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
            <table className="w-full text-right">
              <tbody className="divide-y divide-slate-100">
                {lostReasons.map((r) => (
                  <tr key={r.id}>
                    <td className="p-3 font-bold">{r.title}</td>
                    <td className="p-3 text-left">
                      <button type="button" onClick={() => handleDeleteReason(r.id)} className="text-rose-600 cursor-pointer">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 13. شیوه آشنایی (Fallback if rendered here) */}
      {activeTab === 'leadSources' && (
        <div className="max-w-4xl mx-auto space-y-4">
          <form onSubmit={handleAddSource} className="flex gap-2">
            <input
              type="text"
              value={newSourceTitle}
              onChange={(e) => setNewSourceTitle(e.target.value)}
              placeholder="عنوان کانال ورودی جدید..."
              className="flex-1 px-3 py-2 border border-slate-300 rounded-md bg-white"
            />
            <button type="submit" className="bg-[#009688] text-white px-4 py-2 rounded-md font-bold cursor-pointer">
              افزودن شیوه
            </button>
          </form>
          <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
            <table className="w-full text-right">
              <tbody className="divide-y divide-slate-100">
                {leadSources.map((s) => (
                  <tr key={s.id}>
                    <td className="p-3 font-bold">{s.title}</td>
                    <td className="p-3 font-mono text-emerald-700">{toPersianDigits(formatIRR(s.revenue))}</td>
                    <td className="p-3 text-left">
                      <button type="button" onClick={() => handleDeleteSource(s.id)} className="text-rose-600 cursor-pointer">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 14. کاربران و امنیت (Users & Security connected to real staffUsers & roles) */}
      {activeTab === 'users' && (
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-[#009688]" />
                  <span>کاربران، پرسنل سازمانی و امنیت دسترسی CRM</span>
                </h2>
                <p className="text-slate-500 text-xs mt-0.5">
                  ثبت رسمی کارکنان با نام کاربری، رمز عبور و نقش سازمانی (متصل به دیتابیس احراز هویت سرور)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddStaffForm((v) => !v)}
                className="bg-[#009688] hover:bg-[#00796b] text-white px-3.5 py-1.5 rounded-md font-bold text-xs transition-colors cursor-pointer flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>تعریف کارمند جدید</span>
              </button>
            </div>

            {showAddStaffForm && (
              <form
                onSubmit={handleCreateRealStaffUser}
                className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
              >
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">نام و نام خانوادگی *</label>
                  <input
                    type="text"
                    value={staffFullName}
                    onChange={(e) => setStaffFullName(e.target.value)}
                    placeholder="مثلاً: مهندس علی رضایی"
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">نام کاربری ورود *</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={staffUsername}
                    onChange={(e) => setStaffUsername(e.target.value)}
                    placeholder="rezaei"
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono text-left"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">رمز عبور اولیه *</label>
                  <input
                    type="password"
                    dir="ltr"
                    value={staffPassword}
                    onChange={(e) => setStaffPassword(e.target.value)}
                    placeholder="حداقل ۶ کاراکتر"
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono text-left"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">نقش سازمانی</label>
                  <select
                    value={staffRoleId}
                    onChange={(e) => setStaffRoleId(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
                  >
                    {(bootstrap?.roles || []).map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">سمت سازمانی</label>
                  <input
                    type="text"
                    value={staffJobTitle}
                    onChange={(e) => setStaffJobTitle(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  className="bg-slate-900 hover:bg-slate-800 text-white px-4 py-2 rounded-lg font-bold cursor-pointer"
                >
                  ثبت رسمی کارمند در سیستم
                </button>
              </form>
            )}

            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <table className="w-full text-right">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
                    <th className="p-3">نام و نام خانوادگی</th>
                    <th className="p-3">نام کاربری / ایمیل</th>
                    <th className="p-3">سمت و نقش</th>
                    <th className="p-3 text-center">وضعیت دسترسی</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(bootstrap?.staffUsers || []).map((u) => {
                    const primaryRoleId = u.roleIds?.[0] || '';
                    const roleName = bootstrap?.roles?.find((r) => r.id === primaryRoleId)?.name || primaryRoleId;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50">
                        <td className="p-3 font-bold text-slate-800">{u.fullName}</td>
                        <td className="p-3 font-mono text-slate-600" dir="ltr">
                          {u.username} ({u.email})
                        </td>
                        <td className="p-3 text-slate-700">
                          {u.jobTitle} — <span className="text-teal-700 font-semibold">{roleName}</span>
                        </td>
                        <td className="p-3 text-center">
                          <button
                            type="button"
                            onClick={() => handleToggleStaffStatus(u.id, u.isActive)}
                            className={`px-3 py-0.5 rounded-full text-[10px] font-bold cursor-pointer ${
                              u.isActive
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-rose-50 text-rose-700 border border-rose-200'
                            }`}
                          >
                            {u.isActive ? 'فعال (کلیک برای تعلیق)' : 'معلق (کلیک برای فعال‌سازی)'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="font-bold text-slate-800 flex items-center gap-2">
              <Users className="w-4 h-4 text-[#009688]" />
              <span>فهرست کارشناسان فروش در لیست‌های انتخابی سریع</span>
            </div>
            <form onSubmit={handleAddSalesRep} className="flex gap-2">
              <input
                type="text"
                value={newRepName}
                onChange={(e) => setNewRepName(e.target.value)}
                placeholder="نام کارشناس جدید..."
                className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="px-4 py-1.5 bg-[#009688] hover:bg-[#00796b] text-white rounded-lg font-bold cursor-pointer"
              >
                افزودن کارشناس
              </button>
            </form>
            <div className="flex flex-wrap gap-2">
              {salesReps.map((rep) => (
                <span
                  key={rep}
                  className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 font-medium"
                >
                  <span>{rep}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveSalesRep(rep)}
                    className="text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 15. تنظیمات پایه (Base Settings + Seller Profile + Atomic Backup/Restore) */}
      {activeTab === 'baseSettings' && (
        <SystemBackupPanel
          bootstrap={bootstrap}
          onRefreshBootstrap={onRefreshBootstrap}
          onShowToast={onShowToast}
        />
      )}
    </div>
  );
}

function SystemBackupPanel({
  bootstrap,
  onRefreshBootstrap,
  onShowToast,
}: {
  bootstrap?: CrmBootstrapData | null;
  onRefreshBootstrap?: () => Promise<void>;
  onShowToast?: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [backups, setBackups] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [companyName, setCompanyName] = useState(
    bootstrap?.systemSettings?.companyName || 'صنعت‌پیش / قطعه سرام'
  );
  const [defaultCurrency, setDefaultCurrency] = useState<'TOMAN' | 'IRR'>(
    bootstrap?.systemSettings?.defaultCurrency || 'TOMAN'
  );
  const [sellerName, setSellerName] = useState(bootstrap?.sellerProfile?.name || 'قطعه سرام (صنعت‌پیش)');
  const [sellerPhone, setSellerPhone] = useState(bootstrap?.sellerProfile?.phone || '021-88990011');
  const [sellerFax, setSellerFax] = useState(bootstrap?.sellerProfile?.fax || '');
  const [sellerNationalId, setSellerNationalId] = useState(bootstrap?.sellerProfile?.nationalId || '');
  const [sellerRegistrationNo, setSellerRegistrationNo] = useState(
    bootstrap?.sellerProfile?.registrationOrNationalNo || ''
  );
  const [sellerPostalCode, setSellerPostalCode] = useState(bootstrap?.sellerProfile?.postalCode || '');
  const [sellerEconomicCode, setSellerEconomicCode] = useState(
    bootstrap?.sellerProfile?.economicCode || '411-5689-2314'
  );
  const [sellerAddress, setSellerAddress] = useState(
    bootstrap?.sellerProfile?.address || 'تهران، شهرک صنعتی، بلوار صنعت‌پیش'
  );
  const [nextProformaSerial, setNextProformaSerial] = useState(
    bootstrap?.sellerProfile?.nextProformaSerial || 1001
  );
  const [nextInvoiceSerial, setNextInvoiceSerial] = useState(
    bootstrap?.sellerProfile?.nextInvoiceSerial || 1001
  );
  const [logoImageDataUrl, setLogoImageDataUrl] = useState(
    bootstrap?.sellerProfile?.logoImageDataUrl || ''
  );
  const [stampImageDataUrl, setStampImageDataUrl] = useState(
    bootstrap?.sellerProfile?.stampImageDataUrl || ''
  );

  // Factory Reset Wizard State
  const [keepCatalogOnReset, setKeepCatalogOnReset] = useState(true);
  const [resetStartSerial, setResetStartSerial] = useState(1001);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [isResetting, setIsResetting] = useState(false);

  const loadBackups = async () => {
    setLoading(true);
    try {
      const res = await crmApi.listBackups();
      setBackups(res.data || []);
    } catch {
      // ignore if user lacks permission
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadBackups();
  }, []);

  const handleImageFileSelect = (
    file: File | undefined,
    setter: (dataUrl: string) => void,
    label: string
  ) => {
    if (!file) return;
    if (file.size > 1_500_000) {
      onShowToast?.(`حجم تصویر ${label} نباید بیشتر از ۱.۵ مگابایت باشد.`, 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setter(reader.result);
        onShowToast?.(`تصویر ${label} بارگذاری شد. برای ثبت نهایی دکمه ذخیره را بزنید.`);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCreateBackup = async () => {
    try {
      await crmApi.createBackup('manual_from_settings');
      onShowToast?.('نسخه پشتیبان JSON با موفقیت ایجاد شد.');
      await loadBackups();
    } catch (err: any) {
      onShowToast?.(err?.message || 'خطا در ایجاد بکاپ', 'error');
    }
  };

  const handleRestore = async (fileName: string) => {
    try {
      const res = await crmApi.restoreBackup(fileName);
      onShowToast?.(res.message || 'دیتابیس با موفقیت بازیابی شد.');
      await onRefreshBootstrap?.();
    } catch (err: any) {
      onShowToast?.(err?.message || 'خطا در بازیابی بکاپ', 'error');
    }
  };

  const handleSaveSystem = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await crmApi.saveSystemSettings({ companyName, defaultCurrency });
      await crmApi.saveSellerProfile({
        name: sellerName,
        phone: sellerPhone,
        fax: sellerFax,
        nationalId: sellerNationalId,
        registrationOrNationalNo: sellerRegistrationNo,
        postalCode: sellerPostalCode,
        economicCode: sellerEconomicCode,
        address: sellerAddress,
        nextProformaSerial: Number(nextProformaSerial) || 1001,
        nextInvoiceSerial: Number(nextInvoiceSerial) || 1001,
        logoImageDataUrl,
        stampImageDataUrl,
      });
      onShowToast?.('تنظیمات پایه، لوگو و مهر رسمی شرکت با موفقیت ذخیره شد.');
      await onRefreshBootstrap?.();
    } catch (err: any) {
      onShowToast?.(err?.message || 'خطا در ذخیره تنظیمات پایه', 'error');
    }
  };

  const handleExecuteFactoryReset = async () => {
    if (resetConfirmText.trim() !== 'شروع از صفر') {
      onShowToast?.('لطفاً عبارت «شروع از صفر» را دقیقاً در کادر تایید وارد کنید.', 'error');
      return;
    }
    setIsResetting(true);
    try {
      const res = await crmApi.factoryReset({
        keepCatalog: keepCatalogOnReset,
        nextSerial: Number(resetStartSerial) || 1001,
      });
      setResetConfirmText('');
      onShowToast?.(res.message || 'داده‌های آزمایشی پاکسازی شدند و سیستم آماده ورود اطلاعات واقعی است.');
      await loadBackups();
      await onRefreshBootstrap?.();
    } catch (err: any) {
      onShowToast?.(err?.message || 'خطا در پاکسازی داده‌های آزمایشی', 'error');
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <form
        onSubmit={handleSaveSystem}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-5"
      >
        <div className="border-b border-slate-200 pb-3 flex items-center gap-2">
          <Building2 className="w-5 h-5 text-[#009688]" />
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              تنظیمات پایه سامانه، مشخصات فروشنده، لوگو و مهر رسمی فاکتور
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              تنظیم عنوان مجموعه، مشخصات حقوقی فروشنده، لوگوی سربرگ و تصویر مهر و امضای دیجیتال فاکتور نهایی
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">نام مجموعه در CRM</label>
            <input
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">نام رسمی فروشنده در فاکتور</label>
            <input
              type="text"
              value={sellerName}
              onChange={(e) => setSellerName(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">واحد پول پیش‌فرض</label>
            <select
              value={defaultCurrency}
              onChange={(e) => setDefaultCurrency(e.target.value as any)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              <option value="TOMAN">تومان</option>
              <option value="IRR">ریال</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">شماره اقتصادی فروشنده</label>
            <input
              type="text"
              dir="ltr"
              value={sellerEconomicCode}
              onChange={(e) => setSellerEconomicCode(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-left"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">شناسه ملی شرکت</label>
            <input
              type="text"
              dir="ltr"
              value={sellerNationalId}
              onChange={(e) => setSellerNationalId(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-left"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">شماره ثبت / شماره ملی</label>
            <input
              type="text"
              dir="ltr"
              value={sellerRegistrationNo}
              onChange={(e) => setSellerRegistrationNo(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-left"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">تلفن رسمی سازمان</label>
            <input
              type="text"
              dir="ltr"
              value={sellerPhone}
              onChange={(e) => setSellerPhone(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-left"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">فکس و کد پستی</label>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                dir="ltr"
                placeholder="فکس"
                value={sellerFax}
                onChange={(e) => setSellerFax(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-mono text-left"
              />
              <input
                type="text"
                dir="ltr"
                placeholder="کد پستی"
                value={sellerPostalCode}
                onChange={(e) => setSellerPostalCode(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-mono text-left"
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">شماره سریال بعدی پیش‌فاکتور / فاکتور</label>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                dir="ltr"
                value={nextProformaSerial}
                onChange={(e) => setNextProformaSerial(Number(e.target.value) || 1001)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-mono text-left"
                title="سریال پیش‌فاکتور بعدی"
              />
              <input
                type="number"
                dir="ltr"
                value={nextInvoiceSerial}
                onChange={(e) => setNextInvoiceSerial(Number(e.target.value) || 1001)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-mono text-left"
                title="سریال فاکتور نهایی بعدی"
              />
            </div>
          </div>
          <div className="sm:col-span-2 md:col-span-3">
            <label className="block font-semibold text-slate-700 mb-1">نشانی رسمی فروشنده</label>
            <input
              type="text"
              value={sellerAddress}
              onChange={(e) => setSellerAddress(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        {/* Company Logo & Official Stamp/Signature Uploaders */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-200">
          <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/60 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-bold text-slate-800">لوگوی رسمی شرکت (سربرگ اسناد چاپی)</div>
                <div className="text-[11px] text-slate-500">
                  در بالای پیش‌فاکتور، فاکتور نهایی، برگ خروج انبار و صورت‌حساب معین چاپ می‌شود
                </div>
              </div>
              {logoImageDataUrl && (
                <button
                  type="button"
                  onClick={() => setLogoImageDataUrl('')}
                  className="text-rose-600 hover:text-rose-700 text-[11px] font-bold cursor-pointer"
                >
                  حذف لوگو
                </button>
              )}
            </div>
            <div className="flex items-center gap-3">
              <div className="w-20 h-16 rounded-lg border border-dashed border-slate-300 bg-white flex items-center justify-center overflow-hidden shrink-0">
                {logoImageDataUrl ? (
                  <img
                    src={logoImageDataUrl}
                    alt="لوگوی شرکت"
                    className="max-h-14 max-w-18 object-contain"
                  />
                ) : (
                  <span className="text-[10px] text-slate-400">بدون لوگو</span>
                )}
              </div>
              <label className="flex-1 px-3 py-2 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg text-center font-bold text-slate-700 cursor-pointer transition-colors">
                <span>انتخاب تصویر لوگو (PNG / JPG)</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) =>
                    handleImageFileSelect(e.target.files?.[0], setLogoImageDataUrl, 'لوگوی شرکت')
                  }
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/60 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-bold text-slate-800">تصویر مهر و امضای رسمی فروشنده</div>
                <div className="text-[11px] text-slate-500">
                  فقط روی «فاکتور فروش نهایی» (در صورت فعال بودن تیک مهر) نمایش داده می‌شود
                </div>
              </div>
              {stampImageDataUrl && (
                <button
                  type="button"
                  onClick={() => setStampImageDataUrl('')}
                  className="text-rose-600 hover:text-rose-700 text-[11px] font-bold cursor-pointer"
                >
                  حذف مهر
                </button>
              )}
            </div>
            <div className="flex items-center gap-3">
              <div className="w-20 h-16 rounded-lg border border-dashed border-slate-300 bg-white flex items-center justify-center overflow-hidden shrink-0">
                {stampImageDataUrl ? (
                  <img
                    src={stampImageDataUrl}
                    alt="مهر رسمی فروشنده"
                    className="max-h-14 max-w-18 object-contain"
                  />
                ) : (
                  <span className="text-[10px] text-slate-400">بدون مهر</span>
                )}
              </div>
              <label className="flex-1 px-3 py-2 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg text-center font-bold text-slate-700 cursor-pointer transition-colors">
                <span>انتخاب تصویر مهر و امضا (PNG شفاف)</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) =>
                    handleImageFileSelect(e.target.files?.[0], setStampImageDataUrl, 'مهر و امضای رسمی')
                  }
                  className="hidden"
                />
              </label>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="px-5 py-2.5 bg-[#009688] hover:bg-[#007f73] text-white font-bold rounded-lg cursor-pointer"
          >
            ذخیره تنظیمات پایه، لوگو و مهر رسمی
          </button>
        </div>
      </form>

      {/* Safe Factory Reset Wizard for Launching CRM from Zero */}
      <div className="bg-white border-2 border-amber-200 rounded-xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-amber-100 pb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-amber-600" />
              <span>پاکسازی امن داده‌های آزمایشی و راه‌اندازی از صفر (Factory Reset)</span>
            </h3>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
              با اجرای این بخش، یک بکاپ خودکار از وضعیت فعلی ذخیره شده و تمام رکوردهای آزمایشی (مشتریان نمونه، معاملات، پیش‌فاکتورها، سفارش‌ها، پرداخت‌ها، چک‌ها و پیامک‌ها) پاک می‌شوند تا دیتای واقعی مجموعه را از صفر وارد کنید.{' '}
              <strong className="text-slate-900">
                کاربران، نقش‌ها، ساختار ۵ لیست قیمت (A تا E) و تنظیمات سامانه حفظ می‌شوند.
              </strong>
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end bg-amber-50/50 p-3.5 rounded-lg border border-amber-200/70">
          <div>
            <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-800 mb-2">
              <input
                type="checkbox"
                checked={keepCatalogOnReset}
                onChange={(e) => setKeepCatalogOnReset(e.target.checked)}
                className="accent-[#009688]"
              />
              <span>حفظ کاتالوگ کالاهای فعلی</span>
            </label>
            <div className="text-[11px] text-slate-500">
              اگر تیک را بردارید، کالاهای نمونه هم پاک می‌شوند تا فایل اکسل کالاهای خودتان را ایمپورت کنید.
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              شماره سریال شروع پیش‌فاکتور و فاکتور:
            </label>
            <input
              type="number"
              dir="ltr"
              value={resetStartSerial}
              onChange={(e) => setResetStartSerial(Number(e.target.value) || 1001)}
              className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg font-mono text-left"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              برای تایید عبارت <span className="text-rose-700 font-bold">شروع از صفر</span> را بنویسید:
            </label>
            <input
              type="text"
              value={resetConfirmText}
              onChange={(e) => setResetConfirmText(e.target.value)}
              placeholder="شروع از صفر"
              className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={isResetting || resetConfirmText.trim() !== 'شروع از صفر'}
            onClick={handleExecuteFactoryReset}
            className="px-4 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white font-bold rounded-lg cursor-pointer transition-colors"
          >
            {isResetting ? 'در حال پاکسازی و تهیه بکاپ...' : 'پاکسازی داده‌های آزمایشی و شروع از صفر'}
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">پشتیبان‌گیری و بازیابی دیتابیس (JSON)</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              نسخه‌های پشتیبان به صورت اتمیک ذخیره شده و پیش از هر بازیابی، یک بکاپ خودکار جدید تهیه می‌شود.
            </p>
          </div>
          <button
            type="button"
            onClick={handleCreateBackup}
            className="px-3.5 py-2 bg-[#1c2841] hover:bg-[#27385a] text-white font-bold rounded-lg cursor-pointer"
          >
            ایجاد بکاپ اکنون
          </button>
        </div>

        {loading ? (
          <div className="py-6 text-center text-slate-400">در حال بارگذاری لیست نسخه‌های پشتیبان...</div>
        ) : backups.length === 0 ? (
          <div className="py-6 text-center text-slate-400">هنوز نسخه پشتیبانی ثبت نشده است.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {backups.map((b) => (
              <div key={b.fileName} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-mono font-bold text-slate-800">{b.fileName}</div>
                  <div className="text-[11px] text-slate-500">
                    حجم: {toPersianDigits(Math.round((b.sizeBytes || 0) / 1024))} کیلوبایت
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRestore(b.fileName)}
                  className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg font-semibold cursor-pointer"
                >
                  بازیابی این نسخه
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
