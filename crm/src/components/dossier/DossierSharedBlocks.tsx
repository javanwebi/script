import React, { useState, useRef, useEffect } from 'react';
import {
  ArrowRight,
  Pin,
  Phone,
  Copy,
  Check,
  MessageSquare,
  Send,
  Calendar,
  FileText,
  Receipt,
  Paperclip,
  Plus,
  CheckCircle2,
  Circle,
  Download,
  Trash2,
  Search,
  ArrowUpDown,
  Clock,
  Loader2,
  SlidersHorizontal,
  X,
  Briefcase,
  Package,
  CreditCard,
  Globe,
  Sparkles,
} from 'lucide-react';
import {
  CustomFieldDefinition,
  DossierAttachment,
  DossierEntityType,
  DossierNote,
} from '../../types';
import { crmApi } from '../../services/crmApi';
import { toPersianDigits } from '../../utils/persian';

export function normalizeIranMobile(raw?: string): { local: string; intl: string } | null {
  if (!raw) return null;
  const persian = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  const arabic = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  let s = String(raw);
  for (let i = 0; i < 10; i++) {
    s = s.replace(new RegExp(persian[i], 'g'), String(i)).replace(new RegExp(arabic[i], 'g'), String(i));
  }
  const digits = s.replace(/\D/g, '');
  if (digits.length < 10) return null;
  if (digits.startsWith('0098')) {
    const rest = digits.slice(4);
    return { local: `0${rest}`, intl: `98${rest}` };
  }
  if (digits.startsWith('98') && digits.length >= 12) {
    const rest = digits.slice(2);
    return { local: `0${rest}`, intl: `98${rest}` };
  }
  if (digits.startsWith('0')) {
    return { local: digits, intl: `98${digits.slice(1)}` };
  }
  return { local: `0${digits}`, intl: `98${digits}` };
}

export function formatFileSizeFa(bytes: number): string {
  if (bytes < 1024) return `${toPersianDigits(bytes)} بایت`;
  if (bytes < 1024 * 1024) return `${toPersianDigits((bytes / 1024).toFixed(1))} کیلوبایت`;
  return `${toPersianDigits((bytes / (1024 * 1024)).toFixed(2))} مگابایت`;
}

// ==================== 1. FULL-PAGE DOSSIER TOP BAR ====================
interface DossierTopBarProps {
  sectionLabel: string;
  title: string;
  subtitle?: string;
  isPinned: boolean;
  onTogglePin: () => void;
  onBack: () => void;
  actions?: React.ReactNode;
}

export function DossierTopBar({
  sectionLabel,
  title,
  subtitle,
  isPinned,
  onTogglePin,
  onBack,
  actions,
}: DossierTopBarProps) {
  return (
    <div className="bg-white border-b border-slate-200 px-4 md:px-6 py-3 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-20">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <ArrowRight className="w-3.5 h-3.5" />
          <span>بازگشت</span>
        </button>

        <div className="h-4 w-px bg-slate-200 hidden sm:block" />

        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <button
              type="button"
              onClick={onBack}
              className="hover:text-[#009688] transition-colors cursor-pointer whitespace-nowrap"
            >
              {sectionLabel}
            </button>
            <span aria-hidden="true">/</span>
            <span className="font-bold text-slate-900 truncate">{title}</span>
          </div>
          {subtitle && (
            <div className="text-[11px] text-slate-500 truncate mt-0.5 tabular-nums">{subtitle}</div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={onTogglePin}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
            isPinned
              ? 'bg-[#1c2841] text-white border-[#1c2841]'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
          }`}
          title={isPinned ? 'برداشتن از پین‌شده‌های بالا' : 'پین کردن در نوار بالای سامانه'}
        >
          <Pin className={`w-3.5 h-3.5 ${isPinned ? 'text-teal-300' : 'text-slate-400'}`} />
          <span>{isPinned ? 'پین‌شده' : 'پین کردن'}</span>
        </button>
        {actions}
      </div>
    </div>
  );
}

// ==================== 2. QUICK COMMUNICATION ROW ====================
interface QuickCommRowProps {
  mobile?: string;
  recipientName: string;
  contactId?: string;
  onQuickSmsSent?: () => Promise<void>;
  onShowToast: (msg: string, type?: 'success' | 'error') => void;
}

export function QuickCommRow({
  mobile,
  recipientName,
  contactId,
  onQuickSmsSent,
  onShowToast,
}: QuickCommRowProps) {
  const [copied, setCopied] = useState(false);
  const [showSmsBox, setShowSmsBox] = useState(false);
  const [smsText, setSmsText] = useState('');
  const [sendingSms, setSendingSms] = useState(false);

  const normalized = normalizeIranMobile(mobile);

  const handleCopy = async () => {
    if (!mobile) return;
    try {
      await navigator.clipboard.writeText(mobile);
      setCopied(true);
      onShowToast('شماره تماس کپی شد.');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onShowToast('کپی شماره در مرورگر ممکن نشد.', 'error');
    }
  };

  const handleLogChannelTouch = async (channelName: string) => {
    if (!contactId) return;
    try {
      await crmApi.addCustomerEvent(contactId, {
        eventType: 'correspondence',
        title: `شروع ارتباط سریع از طریق ${channelName}`,
        details: `مخاطب: ${recipientName} (${mobile || ''})`,
      });
      await onQuickSmsSent?.();
    } catch {
      // non-fatal touch log
    }
  };

  const handleSendQuickSms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!smsText.trim() || !mobile) return;
    setSendingSms(true);
    try {
      await crmApi.sendSmsPersisted({
        recipientName,
        recipientMobile: mobile,
        recipientId: contactId,
        message: smsText.trim(),
      });
      setSmsText('');
      setShowSmsBox(false);
      await onQuickSmsSent?.();
      onShowToast('پیامک با وضعیت در صف ارسال (queued) ثبت شد.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ثبت پیامک', 'error');
    } finally {
      setSendingSms(false);
    }
  };

  if (!mobile) {
    return (
      <div className="text-xs text-slate-400 py-1">شماره موبایلی برای ارتباط سریع ثبت نشده است.</div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 py-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <Phone className="w-4 h-4 text-slate-400 shrink-0" />
          <span className="text-sm font-semibold text-slate-800 tabular-nums" dir="ltr">
            {toPersianDigits(mobile)}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
            title="کپی شماره"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => setShowSmsBox((v) => !v)}
            className={`p-1.5 rounded-md transition-colors cursor-pointer ${
              showSmsBox
                ? 'bg-teal-50 text-[#009688]'
                : 'text-slate-500 hover:text-[#009688] hover:bg-teal-50'
            }`}
            title="ثبت پیامک در صف ارسال"
          >
            <MessageSquare className="w-3.5 h-3.5" />
          </button>

          {normalized && (
            <>
              <a
                href={`https://wa.me/${normalized.intl}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void handleLogChannelTouch('واتساپ')}
                className="px-2 py-1 rounded-md text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 transition-colors whitespace-nowrap"
                title="شروع گفتگو در واتساپ"
              >
                واتساپ
              </a>
              <a
                href={`https://t.me/+${normalized.intl}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void handleLogChannelTouch('تلگرام')}
                className="px-2 py-1 rounded-md text-[11px] font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 transition-colors whitespace-nowrap"
                title="شروع گفتگو در تلگرام"
              >
                تلگرام
              </a>
              <a
                href={`tel:+${normalized.intl}`}
                onClick={() => void handleLogChannelTouch('تماس تلفنی')}
                className="p-1.5 rounded-md text-slate-600 bg-slate-100 hover:bg-[#1c2841] hover:text-white transition-colors"
                title="تماس تلفنی مستقیم"
              >
                <Phone className="w-3.5 h-3.5" />
              </a>
            </>
          )}
        </div>
      </div>

      {showSmsBox && (
        <form onSubmit={handleSendQuickSms} className="bg-slate-50 border border-slate-200 rounded-md p-2.5 space-y-2">
          <div className="flex items-center justify-between text-[11px] text-slate-600">
            <span className="font-semibold">ارسال پیامک سریع به {recipientName}</span>
            <span className="text-slate-400">وضعیت: صف ارسال (پنل پیامک متصل نیست)</span>
          </div>
          <textarea
            value={smsText}
            onChange={(e) => setSmsText(e.target.value)}
            rows={2}
            placeholder="متن پیامک را بنویسید..."
            className="w-full text-xs bg-white border border-slate-200 rounded px-2.5 py-2 focus:outline-none focus:border-[#009688]"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowSmsBox(false)}
              className="px-2.5 py-1 text-xs text-slate-500 hover:text-slate-700 cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={sendingSms || !smsText.trim()}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-[#009688] text-white text-xs font-semibold hover:bg-[#007f73] disabled:opacity-50 cursor-pointer"
            >
              {sendingSms ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>ثبت در صف پیامک</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

// ==================== 3. INLINE COMPOSER BAR (ACTIVITY / NOTE / ATTACHMENT) ====================
interface DossierInlineComposerProps {
  entityType: DossierEntityType;
  entityId: string;
  contactId?: string;
  personName?: string;
  personMobile?: string;
  companyName?: string;
  dealId?: string;
  dealTitle?: string;
  orderId?: string;
  proformaId?: string;
  defaultOpenTab?: 'activity' | 'note' | 'attachment' | null;
  openSignal?: number;
  onChanged: () => Promise<void>;
  onShowToast: (msg: string, type?: 'success' | 'error') => void;
}

export function DossierInlineComposer({
  entityType,
  entityId,
  contactId,
  personName,
  personMobile,
  companyName,
  dealId,
  dealTitle,
  orderId,
  proformaId,
  defaultOpenTab = null,
  openSignal,
  onChanged,
  onShowToast,
}: DossierInlineComposerProps) {
  const [activeTab, setActiveTab] = useState<'activity' | 'note' | 'attachment' | 'accounting_documents' | null>(defaultOpenTab);
  const [accountingDocs,setAccountingDocs]=useState<Record<string,any>[]>([]);
  const [accountingDocsTotal,setAccountingDocsTotal]=useState(0);
  const [accountingDocsPage,setAccountingDocsPage]=useState(1);
  const [accountingDocsReadAt,setAccountingDocsReadAt]=useState<string|null>(null);
  const [accountingDocsHasMore,setAccountingDocsHasMore]=useState(false);
  const [accountingDocsStatus,setAccountingDocsStatus]=useState<'idle'|'loading'|'ok'|'not_configured'|'not_selected'|'not_linked'|'error'>('idle');
  const [accountingDocsFilter,setAccountingDocsFilter]=useState<'all'|'quotations'|'invoices'|'returnedInvoices'>('all');
  const [expandedAccountingDoc,setExpandedAccountingDoc]=useState<string|null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (openSignal && defaultOpenTab) {
      setActiveTab(defaultOpenTab);
    }
  }, [openSignal, defaultOpenTab]);

  useEffect(()=>{
    if(activeTab!=='accounting_documents'||!contactId)return;
    const controller=new AbortController();
    setAccountingDocsStatus('loading');
    crmApi.sepidyarV1CustomerDocuments(contactId,accountingDocsPage,50,controller.signal)
      .then(response=>{
        if(controller.signal.aborted)return;
        const records=response.data.records||[];
        const filtered=accountingDocsFilter==='all'?records:records.filter(x=>x.resource===accountingDocsFilter);
        setAccountingDocs(filtered);
        setAccountingDocsTotal(accountingDocsFilter==='all'?response.data.total:filtered.length);
        setAccountingDocsReadAt(response.data.readAt||null);
        setAccountingDocsHasMore(Boolean(response.data.hasMore));
        setAccountingDocsStatus(response.data.status as any);
      }).catch(()=>{if(!controller.signal.aborted)setAccountingDocsStatus('error');});
    return ()=>controller.abort();
  },[activeTab,contactId,accountingDocsPage,accountingDocsFilter]);

  // Activity state
  const [actTitle, setActTitle] = useState('');
  const [actType, setActType] = useState('call');
  const [actDate, setActDate] = useState('');
  const [actTime, setActTime] = useState('10:00');
  const [actDesc, setActDesc] = useState('');

  // Note state
  const [noteContent, setNoteContent] = useState('');
  const [notePinned, setNotePinned] = useState(false);

  // Attachment state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<{ name: string; type: string; size: number; base64: string } | null>(null);
  const [attCategory, setAttCategory] = useState<'receipt' | 'catalog' | 'photo' | 'contract' | 'waybill' | 'other'>('other');
  const [attNote, setAttNote] = useState('');

  const handleCreateActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actTitle.trim()) return;
    setSubmitting(true);
    try {
      await crmApi.createActivity({
        title: actTitle.trim(),
        type: actType,
        date: actDate.trim() || undefined,
        time: actTime,
        description: actDesc.trim(),
        contactId,
        personName,
        personMobile,
        companyName,
        dealId,
        dealTitle,
        orderId,
        proformaId,
        hasReminder: true,
      });
      setActTitle('');
      setActDesc('');
      setActiveTab(null);
      await onChanged();
      onShowToast('فعالیت برنامه‌ریزی‌شده با موفقیت ثبت شد.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ثبت فعالیت', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteContent.trim()) return;
    setSubmitting(true);
    try {
      await crmApi.createDossierNote({
        entityType,
        entityId,
        content: noteContent.trim(),
        isPinned: notePinned,
        contactId,
      });
      setNoteContent('');
      setNotePinned(false);
      setActiveTab(null);
      await onChanged();
      onShowToast('یادداشت جدید در پرونده ثبت شد.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ثبت یادداشت', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      onShowToast('حداکثر حجم مجاز فایل ۵ مگابایت است.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setSelectedFile({
        name: file.name,
        type: file.type || 'application/octet-stream',
        size: file.size,
        base64: String(reader.result || ''),
      });
    };
    reader.readAsDataURL(file);
  };

  const handleUploadAttachment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;
    setSubmitting(true);
    try {
      await crmApi.uploadAttachment({
        entityType,
        entityId,
        fileName: selectedFile.name,
        mimeType: selectedFile.type,
        base64Content: selectedFile.base64,
        category: attCategory,
        note: attNote.trim() || undefined,
        contactId,
      });
      setSelectedFile(null);
      setAttNote('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      setActiveTab(null);
      await onChanged();
      onShowToast('فایل پیوست با موفقیت ذخیره شد.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در آپلود پیوست', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      <div className="flex items-center gap-1 px-3 py-2 border-b border-slate-100 bg-slate-50/70 flex-wrap">
        <button
          type="button"
          onClick={() => setActiveTab(activeTab === 'activity' ? null : 'activity')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'activity'
              ? 'bg-[#009688] text-white'
              : 'text-slate-700 hover:bg-white hover:text-[#009688]'
          }`}
        >
          <Calendar className="w-3.5 h-3.5" />
          <span>افزودن فعالیت جدید</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab(activeTab === 'note' ? null : 'note')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'note'
              ? 'bg-[#1c2841] text-white'
              : 'text-slate-700 hover:bg-white hover:text-[#1c2841]'
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          <span>افزودن یادداشت</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab(activeTab === 'attachment' ? null : 'attachment')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'attachment'
              ? 'bg-slate-800 text-white'
              : 'text-slate-700 hover:bg-white hover:text-slate-900'
          }`}
        >
          <Paperclip className="w-3.5 h-3.5" />
          <span>پیوست فایل / رسید</span>
        </button>
        {contactId&&(
          <button type="button" onClick={()=>{setActiveTab(activeTab==='accounting_documents'?null:'accounting_documents');setAccountingDocsPage(1);}}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${activeTab==='accounting_documents'?'bg-[#E56B1E] text-white':'text-slate-700 hover:bg-white hover:text-slate-900'}`}>
            <Receipt className="w-3.5 h-3.5"/><span>فاکتور و پیش‌فاکتور</span>
          </button>
        )}
      </div>

      {activeTab === 'accounting_documents' && (
        <section className="p-4 space-y-3 border-t border-slate-100 bg-slate-50/70">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><h3 className="text-sm font-bold text-slate-800">اسناد رسمی حسابداری سپیدار</h3>
              <p className="text-[11px] text-slate-500 mt-1">اطلاعات فقط‌خواندنی از اسناد حسابداری متصل به همین مشتری</p></div>
            <select value={accountingDocsFilter} onChange={e=>{setAccountingDocsFilter(e.target.value as any);setAccountingDocsPage(1);}}
              className="border border-slate-200 bg-white rounded-md px-2.5 py-2 text-xs">
              <option value="all">همه اسناد</option><option value="quotations">پیش‌فاکتورها</option>
              <option value="invoices">فاکتورها</option><option value="returnedInvoices">برگشت از فروش</option>
            </select>
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>{toPersianDigits(accountingDocsTotal)} سند دریافت‌شده</span>
            <span>آخرین همگام‌سازی: {accountingDocsReadAt?new Date(accountingDocsReadAt).toLocaleString('fa-IR'):'—'}</span>
          </div>
          {accountingDocsStatus==='loading'&&<div className="rounded-lg border bg-white p-7 text-center text-xs text-slate-500"><Loader2 className="w-4 h-4 animate-spin inline ml-2"/>در حال دریافت اسناد از آرشیو سپیدار…</div>}
          {accountingDocsStatus==='not_configured'&&<div className="rounded-lg border bg-white p-6 text-center text-xs text-amber-700">اتصال سپیدار پیکربندی نشده است.</div>}
          {accountingDocsStatus==='not_selected'&&<div className="rounded-lg border bg-white p-6 text-center text-xs text-amber-700">منابع پیش‌فاکتور و فاکتور در همگام‌سازی انتخاب نشده‌اند.</div>}
          {accountingDocsStatus==='not_linked'&&<div className="rounded-lg border bg-white p-6 text-center text-xs text-amber-700">این پرونده هنوز به شناسه مشتری سپیدار متصل نشده است.</div>}
          {accountingDocsStatus==='error'&&<div className="rounded-lg border bg-white p-6 text-center text-xs text-rose-700">دریافت اسناد ناموفق بود؛ اتصال یا سطح دسترسی را بررسی کنید.</div>}
          {accountingDocsStatus==='ok'&&!accountingDocs.length&&<div className="rounded-lg border bg-white p-6 text-center text-xs text-slate-500">سندی برای این مشتری در آرشیو دریافت‌شده پیدا نشد.</div>}
          {accountingDocs.map(doc=>{
            const key=doc.resource+':'+doc.external_id;
            const label=doc.resource==='quotations'?'پیش‌فاکتور':doc.resource==='invoices'?'فاکتور فروش':'برگشت از فروش';
            const amount=doc.net_price??doc.price??doc.net_price_in_base_currency;
            return <article key={key} className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              <button type="button" onClick={()=>setExpandedAccountingDoc(expandedAccountingDoc===key?null:key)}
                className="w-full p-3 flex flex-wrap items-center justify-between gap-2 text-right hover:bg-slate-50">
                <div><div className="text-xs font-bold text-slate-800">{label} · {doc.document_number||doc.external_id}</div>
                  <div className="text-[11px] text-slate-500 mt-1">{doc.document_date||'بدون تاریخ'} · {doc.closed?'بسته':'باز'} · {toPersianDigits((doc.items||[]).length)} ردیف کالا</div></div>
                <div className="text-left"><div className="text-xs font-bold text-slate-800">{amount==null?'مبلغ ثبت نشده':toPersianDigits(Number(amount).toLocaleString('en-US'))}</div>
                  <div className="text-[10px] text-slate-400">شناسه سپیدار: {doc.external_id}</div></div>
              </button>
              {expandedAccountingDoc===key&&<div className="border-t p-3 space-y-3">
                <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                  {Object.entries(doc).filter(([k,v])=>!['items','source_payload','resource','external_id','contact'].includes(k)&&v!==null&&v!==undefined&&typeof v!=='object').map(([k,v])=>
                    <div key={k} className="rounded bg-slate-50 p-2 min-w-0"><div className="text-[10px] text-slate-500 break-all">{k}</div><div className="text-[11px] font-medium text-slate-800 break-all">{String(v)}</div></div>)}
                </div>
                <div className="overflow-x-auto"><table className="min-w-full text-[11px] text-right"><thead><tr className="bg-slate-100"><th className="p-2">کد کالا</th><th className="p-2">شرح کالا</th><th className="p-2">تعداد</th><th className="p-2">واحد</th><th className="p-2">فی</th><th className="p-2">تخفیف</th><th className="p-2">مالیات</th><th className="p-2">خالص</th></tr></thead>
                  <tbody>{(doc.items||[]).map((item:any)=><tr key={item.external_id} className="border-t border-slate-100"><td className="p-2">{item.item_code||item.item_ref||'—'}</td><td className="p-2">{item.item_title||item.description||'—'}</td><td className="p-2">{item.quantity??'—'}</td><td className="p-2">{item.unit_title||'—'}</td><td className="p-2">{item.fee??item.price??'—'}</td><td className="p-2">{item.discount??'—'}</td><td className="p-2">{item.tax??'—'}</td><td className="p-2">{item.net_price??'—'}</td></tr>)}</tbody></table></div>
                <details className="text-[11px]"><summary className="cursor-pointer text-slate-600">نمایش داده خام سند دریافتی</summary><pre className="mt-2 p-3 rounded bg-slate-950 text-slate-100 overflow-auto max-h-64 text-[10px]">{JSON.stringify(doc.source_payload||{},null,2)}</pre></details>
                <div className="rounded-md border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-800">دریافت PDF اصلی هنوز در مستندات API سپیدیار تأیید نشده است؛ تا شناسایی endpoint رسمی، PDF جایگزین یا ساختگی تولید نمی‌شود.</div>
              </div>}
            </article>;
          })}
          <div className="flex justify-between items-center text-xs"><button type="button" disabled={accountingDocsPage<=1||accountingDocsStatus==='loading'} onClick={()=>setAccountingDocsPage(p=>Math.max(1,p-1))} className="border rounded px-3 py-1.5 disabled:opacity-40">قبلی</button>
            <span>صفحه {toPersianDigits(accountingDocsPage)}</span><button type="button" disabled={!accountingDocsHasMore||accountingDocsStatus==='loading'} onClick={()=>setAccountingDocsPage(p=>p+1)} className="border rounded px-3 py-1.5 disabled:opacity-40">بعدی</button></div>
        </section>
      )}

      {activeTab === 'activity' && (
        <form onSubmit={handleCreateActivity} className="p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <input
              type="text"
              value={actTitle}
              onChange={(e) => setActTitle(e.target.value)}
              placeholder="عنوان فعالیت (مثلاً تماس پیگیری پیش‌فاکتور یا جلسه کارخانه)..."
              className="md:col-span-6 text-xs border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:border-[#009688]"
              required
            />
            <select
              value={actType}
              onChange={(e) => setActType(e.target.value)}
              className="md:col-span-2 text-xs border border-slate-200 rounded-md px-2.5 py-2 bg-white focus:outline-none focus:border-[#009688]"
            >
              <option value="call">تماس تلفنی</option>
              <option value="meeting">جلسه حضوری</option>
              <option value="task">وظیفه پیگیری</option>
              <option value="invoice">امور فاکتور</option>
              <option value="shipping">هماهنگی ارسال</option>
              <option value="financial">پیگیری مالی</option>
            </select>
            <input
              type="text"
              value={actDate}
              onChange={(e) => setActDate(e.target.value)}
              placeholder="تاریخ (مثلاً 1405/09/20)"
              className="md:col-span-2 text-xs border border-slate-200 rounded-md px-2.5 py-2 focus:outline-none focus:border-[#009688] tabular-nums"
            />
            <input
              type="time"
              value={actTime}
              onChange={(e) => setActTime(e.target.value)}
              className="md:col-span-2 text-xs border border-slate-200 rounded-md px-2.5 py-2 focus:outline-none focus:border-[#009688] tabular-nums"
            />
          </div>
          <textarea
            value={actDesc}
            onChange={(e) => setActDesc(e.target.value)}
            rows={2}
            placeholder="توضیحات تکمیلی فعالیت یا دستور جلسه..."
            className="w-full text-xs border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:border-[#009688]"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setActiveTab(null)}
              className="px-3 py-1.5 text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              بستن
            </button>
            <button
              type="submit"
              disabled={submitting || !actTitle.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-[#009688] text-white text-xs font-semibold hover:bg-[#007f73] disabled:opacity-50 cursor-pointer"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              <span>ثبت فعالیت</span>
            </button>
          </div>
        </form>
      )}

      {activeTab === 'note' && (
        <form onSubmit={handleCreateNote} className="p-4 space-y-3">
          <textarea
            value={noteContent}
            onChange={(e) => setNoteContent(e.target.value)}
            rows={3}
            placeholder="یادداشت مذاکره، شرایط خاص مشتری یا نکات فنی قطعه را بنویسید..."
            className="w-full text-xs border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:border-[#1c2841]"
            required
          />
          <div className="flex items-center justify-between flex-wrap gap-2">
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={notePinned}
                onChange={(e) => setNotePinned(e.target.checked)}
                className="rounded border-slate-300 text-[#009688] focus:ring-[#009688]"
              />
              <span>پین کردن این یادداشت در بالای پرونده</span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab(null)}
                className="px-3 py-1.5 text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                بستن
              </button>
              <button
                type="submit"
                disabled={submitting || !noteContent.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-[#1c2841] text-white text-xs font-semibold hover:bg-[#263659] disabled:opacity-50 cursor-pointer"
              >
                {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
                <span>ذخیره یادداشت</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {activeTab === 'attachment' && (
        <form onSubmit={handleUploadAttachment} className="p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
            <div className="md:col-span-5">
              <input
                ref={fileInputRef}
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.pdf,.xlsx,.xls,.csv,.txt"
                onChange={handleFilePick}
                className="w-full text-xs text-slate-600 file:ml-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200 cursor-pointer"
              />
            </div>
            <select
              value={attCategory}
              onChange={(e) => setAttCategory(e.target.value as any)}
              className="md:col-span-3 text-xs border border-slate-200 rounded-md px-2.5 py-2 bg-white focus:outline-none focus:border-[#009688]"
            >
              <option value="receipt">رسید واریز / چک</option>
              <option value="photo">عکس قطعه صنعتی</option>
              <option value="catalog">کاتالوگ / نقشه فنی</option>
              <option value="waybill">بارنامه / رسید ارسال</option>
              <option value="contract">قرارداد / نامه رسمی</option>
              <option value="other">سایر اسناد</option>
            </select>
            <input
              type="text"
              value={attNote}
              onChange={(e) => setAttNote(e.target.value)}
              placeholder="توضیح کوتاه پیوست (اختیاری)..."
              className="md:col-span-4 text-xs border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:border-[#009688]"
            />
          </div>
          {selectedFile && (
            <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded px-3 py-2 flex items-center justify-between">
              <span className="truncate font-medium">{selectedFile.name}</span>
              <span className="text-slate-400 tabular-nums shrink-0">{formatFileSizeFa(selectedFile.size)}</span>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-400">
              فرمت‌های مجاز: تصویر، PDF، اکسل، TXT · حداکثر ۵ مگابایت
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab(null)}
                className="px-3 py-1.5 text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                بستن
              </button>
              <button
                type="submit"
                disabled={submitting || !selectedFile}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-[#009688] text-white text-xs font-semibold hover:bg-[#007f73] disabled:opacity-50 cursor-pointer"
              >
                {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Paperclip className="w-3.5 h-3.5" />}
                <span>آپلود و ذخیره پیوست</span>
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}

// ==================== 4. SCHEDULED ACTIVITIES SECTION (DIDAR-INSPIRED) ====================
interface ScheduledActivitiesPanelProps {
  activities: any[];
  onToggleDone: (activity: any) => Promise<void>;
  onQuickAddClick?: () => void;
}

export function ScheduledActivitiesPanel({
  activities,
  onToggleDone,
  onQuickAddClick,
}: ScheduledActivitiesPanelProps) {
  const openActivities = activities.filter((a) => !a.isDone);

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-center">
        <span className="px-4 py-1 rounded bg-slate-700 text-white text-xs font-semibold">
          فعالیت‌های برنامه‌ریزی‌شده {openActivities.length > 0 ? `(${toPersianDigits(openActivities.length)})` : ''}
        </span>
      </div>

      {openActivities.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg py-8 px-6 flex flex-col sm:flex-row items-center justify-center gap-6 text-center sm:text-right">
          {/* Calm inline vector illustration (no broken image, zero slop) */}
          <svg
            width="84"
            height="72"
            viewBox="0 0 84 72"
            fill="none"
            className="shrink-0 text-slate-300"
            aria-hidden="true"
          >
            <rect x="12" y="14" width="60" height="48" rx="8" stroke="currentColor" strokeWidth="2" fill="#f8fafc" />
            <path d="M12 28H72" stroke="currentColor" strokeWidth="2" />
            <circle cx="26" cy="21" r="2.5" fill="#94a3b8" />
            <circle cx="35" cy="21" r="2.5" fill="#cbd5e1" />
            <path d="M31 44L38 51L54 36" stroke="#009688" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M64 8L68 8M68 8L64 12M64 12L68 12" stroke="#009688" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <div className="space-y-1.5">
            <p className="text-sm font-semibold text-slate-700">
              همه چیز در این پرونده مرتب است و فعالیت باز یا عقب‌افتاده‌ای وجود ندارد.
            </p>
            <p className="text-xs text-slate-500">
              اگر تماس، جلسه یا پیگیری بعدی مد نظر دارید، همین حالا ثبت کنید تا سر موعد یادآوری شود.
            </p>
            {onQuickAddClick && (
              <button
                type="button"
                onClick={onQuickAddClick}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#009688] hover:underline pt-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>افزودن فعالیت جدید</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
          {openActivities.map((act) => (
            <div
              key={act.id}
              className="px-4 py-3 flex items-start justify-between gap-3 hover:bg-slate-50/70 transition-colors"
            >
              <div className="flex items-start gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => void onToggleDone(act)}
                  className="mt-0.5 text-slate-400 hover:text-[#009688] transition-colors cursor-pointer shrink-0"
                  title="علامت‌گذاری به عنوان انجام‌شده"
                >
                  <Circle className="w-4 h-4" />
                </button>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-800">{act.title}</div>
                  {act.description && (
                    <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{act.description}</p>
                  )}
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-1 tabular-nums flex-wrap">
                    <span>{toPersianDigits(act.date || 'امروز')}</span>
                    {act.time && (
                      <>
                        <span>·</span>
                        <span>ساعت {toPersianDigits(act.time)}</span>
                      </>
                    )}
                    {act.owner && (
                      <>
                        <span>·</span>
                        <span>مسئول: {act.owner}</span>
                      </>
                    )}
                    {act.isRecurring && (
                      <>
                        <span>·</span>
                        <span className="text-[#009688] font-medium">پیگیری دوره‌ای</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void onToggleDone(act)}
                className="px-2.5 py-1 rounded border border-slate-200 text-[11px] font-medium text-slate-600 hover:border-[#009688] hover:text-[#009688] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                انجام شد
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// ==================== 5. DYNAMIC CUSTOM FIELDS CARD ====================
interface CustomFieldsCardProps {
  entityType: 'contact' | 'deal' | 'order';
  entityId: string;
  definitions: CustomFieldDefinition[];
  values: Record<string, any>;
  onChanged: () => Promise<void>;
  onShowToast: (msg: string, type?: 'success' | 'error') => void;
}

export function CustomFieldsCard({
  entityType,
  entityId,
  definitions,
  values,
  onChanged,
  onShowToast,
}: CustomFieldsCardProps) {
  const scopedDefs = definitions.filter((d) => d.entityType === entityType);
  const [showCreate, setShowCreate] = useState(false);
  const [editingValues, setEditingValues] = useState(false);
  const [draftValues, setDraftValues] = useState<Record<string, any>>(values || {});
  const [newLabel, setNewLabel] = useState('');
  const [newType, setNewType] = useState<'text' | 'number' | 'date' | 'select' | 'checkbox'>('text');
  const [newOptions, setNewOptions] = useState('');
  const [saving, setSaving] = useState(false);

  const handleCreateField = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLabel.trim()) return;
    setSaving(true);
    try {
      await crmApi.createCustomField({
        entityType,
        label: newLabel.trim(),
        fieldType: newType,
        options:
          newType === 'select'
            ? newOptions
                .split(/[,،\n]/)
                .map((s) => s.trim())
                .filter(Boolean)
            : undefined,
      });
      setNewLabel('');
      setNewOptions('');
      setShowCreate(false);
      await onChanged();
      onShowToast('فیلد سفارشی جدید با موفقیت اضافه شد.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ایجاد فیلد سفارشی', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveValues = async () => {
    setSaving(true);
    try {
      await crmApi.saveCustomFieldValues(entityType, entityId, draftValues);
      setEditingValues(false);
      await onChanged();
      onShowToast('مقادیر فیلدهای سفارشی ذخیره شد.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ذخیره مقادیر', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <SlidersHorizontal className="w-4 h-4 text-slate-400" />
          <h3 className="text-xs font-bold text-slate-800">فیلدهای اضافه پرونده</h3>
        </div>
        <div className="flex items-center gap-1.5">
          {scopedDefs.length > 0 && !editingValues && (
            <button
              type="button"
              onClick={() => {
                setDraftValues(values || {});
                setEditingValues(true);
              }}
              className="text-[11px] font-medium text-[#009688] hover:underline cursor-pointer"
            >
              ویرایش مقادیر
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3 h-3" />
            <span>ایجاد فیلد جدید</span>
          </button>
        </div>
      </div>

      {showCreate && (
        <form onSubmit={handleCreateField} className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-700">تعریف فیلد سفارشی جدید</span>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <input
            type="text"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="نام فیلد (مثلاً ظرفیت خط تولید، نام مسئول خرید...)"
            className="w-full text-xs bg-white border border-slate-200 rounded px-2.5 py-1.5 focus:outline-none focus:border-[#009688]"
            required
          />
          <select
            value={newType}
            onChange={(e) => setNewType(e.target.value as any)}
            className="w-full text-xs bg-white border border-slate-200 rounded px-2.5 py-1.5 focus:outline-none focus:border-[#009688]"
          >
            <option value="text">متن</option>
            <option value="number">عدد</option>
            <option value="date">تاریخ</option>
            <option value="select">لیست انتخابی</option>
            <option value="checkbox">بله / خیر</option>
          </select>
          {newType === 'select' && (
            <input
              type="text"
              value={newOptions}
              onChange={(e) => setNewOptions(e.target.value)}
              placeholder="گزینه‌ها با کاما جدا شوند (مثلاً کاشی، سرامیک، آجر)"
              className="w-full text-xs bg-white border border-slate-200 rounded px-2.5 py-1.5 focus:outline-none focus:border-[#009688]"
            />
          )}
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving || !newLabel.trim()}
              className="px-3 py-1 rounded bg-[#009688] text-white text-xs font-semibold hover:bg-[#007f73] disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'در حال ثبت...' : 'ایجاد فیلد'}
            </button>
          </div>
        </form>
      )}

      {scopedDefs.length === 0 ? (
        <p className="text-xs text-slate-400">
          هنوز فیلد اضافه‌ای تعریف نشده است. می‌توانید فیلدهای اختصاصی صنعت خود را اضافه کنید.
        </p>
      ) : editingValues ? (
        <div className="space-y-2.5">
          {scopedDefs.map((def) => (
            <div key={def.id} className="space-y-1">
              <label className="text-[11px] font-medium text-slate-600 block">{def.label}</label>
              {def.fieldType === 'checkbox' ? (
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(draftValues[def.key])}
                    onChange={(e) => setDraftValues((p) => ({ ...p, [def.key]: e.target.checked }))}
                  />
                  <span>بله</span>
                </label>
              ) : def.fieldType === 'select' ? (
                <select
                  value={draftValues[def.key] || ''}
                  onChange={(e) => setDraftValues((p) => ({ ...p, [def.key]: e.target.value }))}
                  className="w-full text-xs border border-slate-200 rounded px-2.5 py-1.5 bg-white"
                >
                  <option value="">انتخاب کنید...</option>
                  {(def.options || []).map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type={def.fieldType === 'number' ? 'number' : 'text'}
                  value={draftValues[def.key] ?? ''}
                  onChange={(e) => setDraftValues((p) => ({ ...p, [def.key]: e.target.value }))}
                  className="w-full text-xs border border-slate-200 rounded px-2.5 py-1.5 focus:outline-none focus:border-[#009688]"
                />
              )}
            </div>
          ))}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setEditingValues(false)}
              className="px-2.5 py-1 text-xs text-slate-500 cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="button"
              onClick={handleSaveValues}
              disabled={saving}
              className="px-3 py-1 rounded bg-[#009688] text-white text-xs font-semibold hover:bg-[#007f73] cursor-pointer"
            >
              ذخیره
            </button>
          </div>
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {scopedDefs.map((def) => {
            const val = values?.[def.key];
            const displayVal =
              def.fieldType === 'checkbox'
                ? val
                  ? 'بله'
                  : 'خیر'
                : val !== undefined && val !== ''
                ? toPersianDigits(String(val))
                : '—';
            return (
              <div key={def.id} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-500">{def.label}</span>
                <span className="font-medium text-slate-800 tabular-nums">{displayVal}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ==================== 6. UNIFIED FILTERABLE TIMELINE FEED ====================
export interface UnifiedFeedItem {
  id: string;
  category: 'activity' | 'note' | 'document' | 'finance' | 'attachment' | 'site';
  title: string;
  details?: string;
  actor: string;
  timestamp: string;
  sortKey: string;
  isDone?: boolean;
  isPinned?: boolean;
  noteRecord?: DossierNote;
  attachmentRecord?: DossierAttachment;
  onOpenTarget?: () => void;
  actionLabel?: string;
}

interface UnifiedTimelineFeedProps {
  items: UnifiedFeedItem[];
  pinnedNotes: DossierNote[];
  onTogglePinNote: (note: DossierNote) => Promise<void>;
  onDeleteNote: (noteId: string) => Promise<void>;
  onDownloadAttachment: (att: DossierAttachment) => Promise<void>;
  onDeleteAttachment: (attId: string) => Promise<void>;
}

const FEED_TABS: { id: 'all' | UnifiedFeedItem['category']; label: string }[] = [
  { id: 'all', label: 'همه' },
  { id: 'activity', label: 'فعالیت‌ها' },
  { id: 'note', label: 'یادداشت‌ها' },
  { id: 'document', label: 'معاملات و اسناد' },
  { id: 'finance', label: 'مالی و پرداخت' },
  { id: 'attachment', label: 'پیوست‌ها' },
  { id: 'site', label: 'سایت و فورزا' },
];

export function UnifiedTimelineFeed({
  items,
  pinnedNotes,
  onTogglePinNote,
  onDeleteNote,
  onDownloadAttachment,
  onDeleteAttachment,
}: UnifiedTimelineFeedProps) {
  const [filterTab, setFilterTab] = useState<'all' | UnifiedFeedItem['category']>('all');
  const [search, setSearch] = useState('');
  const [sortDesc, setSortDesc] = useState(true);

  const filtered = items
    .filter((it) => filterTab === 'all' || it.category === filterTab)
    .filter((it) => {
      if (!search.trim()) return true;
      const q = search.trim().toLowerCase();
      return (
        it.title.toLowerCase().includes(q) ||
        (it.details || '').toLowerCase().includes(q) ||
        it.actor.toLowerCase().includes(q)
      );
    })
    .sort((a, b) =>
      sortDesc ? b.sortKey.localeCompare(a.sortKey) : a.sortKey.localeCompare(b.sortKey)
    );

  const categoryIcon = (cat: UnifiedFeedItem['category']) => {
    switch (cat) {
      case 'activity':
        return <CheckCircle2 className="w-4 h-4 text-[#009688]" />;
      case 'note':
        return <FileText className="w-4 h-4 text-[#1c2841]" />;
      case 'document':
        return <Briefcase className="w-4 h-4 text-blue-600" />;
      case 'finance':
        return <CreditCard className="w-4 h-4 text-emerald-600" />;
      case 'attachment':
        return <Paperclip className="w-4 h-4 text-amber-600" />;
      case 'site':
        return <Globe className="w-4 h-4 text-indigo-600" />;
      default:
        return <Clock className="w-4 h-4 text-slate-400" />;
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-center">
        <span className="px-4 py-1 rounded bg-slate-600 text-white text-xs font-semibold">
          تاریخچه و سابقه پرونده
        </span>
      </div>

      {/* Pinned Notes Spotlight */}
      {pinnedNotes.length > 0 && (
        <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-3.5 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
            <Pin className="w-3.5 h-3.5 text-amber-700" />
            <span>یادداشت‌های پین‌شده پرونده</span>
          </div>
          <div className="space-y-2">
            {pinnedNotes.map((pn) => (
              <div key={pn.id} className="bg-white border border-amber-200/80 rounded-md p-2.5 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">{pn.content}</p>
                  <div className="text-[11px] text-slate-400 mt-1">
                    {pn.authorName} · {new Date(pn.createdAt).toLocaleDateString('fa-IR')}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void onTogglePinNote(pn)}
                  className="text-[11px] text-amber-700 hover:underline shrink-0 cursor-pointer"
                >
                  برداشتن پین
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filter Tabs & Search Controls */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1 overflow-x-auto pb-1 lg:pb-0">
          {FEED_TABS.map((t) => {
            const count =
              t.id === 'all' ? items.length : items.filter((i) => i.category === t.id).length;
            const active = filterTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilterTab(t.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#009688] text-white font-semibold'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {t.label}
                {count > 0 && (
                  <span className={`mr-1 text-[11px] tabular-nums ${active ? 'text-teal-100' : 'text-slate-400'}`}>
                    ({toPersianDigits(count)})
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="relative flex-1 lg:w-52">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="جستجو در تاریخچه..."
              className="w-full pr-8 pl-2.5 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-[#009688]"
            />
          </div>
          <button
            type="button"
            onClick={() => setSortDesc((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            title="تغییر ترتیب نمایش زمانی"
          >
            <ArrowUpDown className="w-3.5 h-3.5" />
            <span>{sortDesc ? 'جدیدترین' : 'قدیمی‌ترین'}</span>
          </button>
        </div>
      </div>

      {/* Timeline Items */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg py-12 px-6 text-center">
          <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mx-auto mb-3 text-slate-400">
            <Clock className="w-6 h-6" />
          </div>
          <p className="text-sm font-semibold text-slate-700">هنوز موردی در این بخش ثبت نشده است</p>
          <p className="text-xs text-slate-400 mt-1">
            با ثبت فعالیت، یادداشت، پیوست فایل یا سند فروش، تاریخچه این پرونده به‌صورت خودکار کامل می‌شود.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
          {filtered.map((item) => (
            <div key={item.id} className="p-4 flex items-start gap-3 hover:bg-slate-50/50 transition-colors">
              <div className="w-8 h-8 rounded-md bg-slate-100 flex items-center justify-center shrink-0 mt-0.5">
                {categoryIcon(item.category)}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900">{item.title}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap tabular-nums">
                      <span>{item.actor}</span>
                      <span aria-hidden="true">·</span>
                      <span>{toPersianDigits(item.timestamp)}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.onOpenTarget && (
                      <button
                        type="button"
                        onClick={item.onOpenTarget}
                        className="px-2.5 py-1 rounded border border-slate-200 text-[11px] font-semibold text-[#009688] hover:bg-teal-50 cursor-pointer whitespace-nowrap"
                      >
                        {item.actionLabel || 'مشاهده پرونده'}
                      </button>
                    )}
                    {item.noteRecord && (
                      <>
                        <button
                          type="button"
                          onClick={() => void onTogglePinNote(item.noteRecord!)}
                          className={`p-1.5 rounded hover:bg-slate-100 cursor-pointer ${
                            item.noteRecord.isPinned ? 'text-amber-600' : 'text-slate-400'
                          }`}
                          title={item.noteRecord.isPinned ? 'برداشتن پین' : 'پین کردن یادداشت'}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteNote(item.noteRecord!.id)}
                          className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="حذف یادداشت"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                    {item.attachmentRecord && (
                      <>
                        <button
                          type="button"
                          onClick={() => void onDownloadAttachment(item.attachmentRecord!)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>دانلود</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteAttachment(item.attachmentRecord!.id)}
                          className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="حذف پیوست"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {item.details && (
                  <p className="text-xs text-slate-600 mt-1.5 whitespace-pre-wrap leading-relaxed">
                    {item.details}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// Re-export icons used by sibling dossiers for cleanliness
export { Sparkles, Package };
