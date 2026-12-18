import React, { useState } from 'react';
import {
  X,
  Smile,
  AlertTriangle,
  Calendar,
  Phone,
  Clock,
  CheckCircle2,
  Trash2,
  Edit2,
  Send,
  MessageSquare,
  Tag,
  Plus,
  Receipt,
  CreditCard,
  Layers,
  Loader2,
  Globe,
} from 'lucide-react';
import { Deal, Stage } from '../types';
import { toPersianDigits, formatCurrency } from '../utils/persian';

interface DealDetailDrawerProps {
  deal: Deal | null;
  isOpen: boolean;
  onClose: () => void;
  stages: Stage[];
  onMoveDeal: (dealId: string, stageId: string) => void;
  onOpenActivityModal: (deal: Deal) => void;
  onOpenEditModal: (deal: Deal) => void;
  onDeleteDeal: (dealId: string) => void;
  onAddNote: (dealId: string, noteText: string) => void;
  onSendSMS?: (deal: Deal) => void;
  onPushToAccounting?: (dealId: string) => Promise<void>;
}

const PAYMENT_LABEL: Record<string, string> = {
  cash: 'نقدی',
  credit: 'اعتباری (حساب باز)',
  check: 'چکی',
};

export default function DealDetailDrawer({
  deal,
  isOpen,
  onClose,
  stages,
  onMoveDeal,
  onOpenActivityModal,
  onOpenEditModal,
  onDeleteDeal,
  onAddNote,
  onSendSMS,
  onPushToAccounting,
}: DealDetailDrawerProps) {
  const [activeTab, setActiveTab] = useState<'overview' | 'activities' | 'notes'>('overview');
  const [newNote, setNewNote] = useState('');
  const [isPushingAccounting, setIsPushingAccounting] = useState(false);

  if (!isOpen || !deal) return null;

  const currentStage = stages.find((s) => s.id === deal.stageId);

  const handleNoteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNote.trim()) return;
    onAddNote(deal.id, newNote.trim());
    setNewNote('');
  };

  const handlePushAccounting = async () => {
    if (!onPushToAccounting || isPushingAccounting) return;
    setIsPushingAccounting(true);
    try {
      await onPushToAccounting(deal.id);
    } finally {
      setIsPushingAccounting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-slate-900/40 backdrop-blur-xs flex justify-end">
      <div className="w-full max-w-xl bg-white h-full shadow-2xl flex flex-col animate-in slide-in-from-left duration-300 text-right">
        {/* Drawer Header */}
        <div className="bg-[#1c2841] text-white p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-[#fde68a] text-[#92400e] flex items-center justify-center border border-amber-300">
              <Smile className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm sm:text-base leading-snug">
                {deal.title}
              </h3>
              <div className="text-xs text-slate-300 flex items-center gap-2">
                <span>مشتری: {deal.customerName}</span>
                {deal.gradeCode && (
                  <span className="px-1.5 py-0.5 rounded bg-teal-500/20 text-teal-200 border border-teal-400/30 text-[10px] font-bold">
                    گرید {deal.gradeCode}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => onOpenEditModal(deal)}
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-700/50 rounded transition-colors cursor-pointer"
              title="ویرایش معامله"
            >
              <Edit2 className="w-4 h-4" />
            </button>
            <button
              onClick={() => onDeleteDeal(deal.id)}
              className="p-1.5 text-slate-300 hover:text-red-400 hover:bg-slate-700/50 rounded transition-colors cursor-pointer"
              title="حذف معامله"
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <button
              onClick={onClose}
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-700/50 rounded transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Pipeline Stage Progression Stepper */}
        <div className="bg-slate-50 border-b border-slate-200 p-3">
          <div className="text-[11px] font-semibold text-slate-500 mb-2">
            مرحله فعلی در کاریز: <span className="text-teal-700 font-bold">{currentStage?.title}</span>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {stages.map((st, idx) => {
              const isCurrent = st.id === deal.stageId;
              const currentIndex = stages.findIndex((s) => s.id === deal.stageId);
              const isPassed = idx < currentIndex;

              return (
                <button
                  key={st.id}
                  onClick={() => onMoveDeal(deal.id, st.id)}
                  className={`py-1.5 px-2 text-[11px] rounded font-medium text-center transition-all cursor-pointer truncate ${
                    isCurrent
                      ? 'bg-teal-600 text-white font-bold shadow-xs ring-2 ring-teal-600/30'
                      : isPassed
                      ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                      : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                  }`}
                  title={st.title}
                >
                  {st.title}
                </button>
              );
            })}
          </div>
        </div>

        {/* Overdue/No Activity Warning Banner */}
        {deal.hasWarning && (
          <div className="bg-amber-50 border-b border-amber-200 p-3.5 flex items-start justify-between gap-3 text-xs">
            <div className="flex items-start gap-2.5 text-amber-800">
              <AlertTriangle className="w-4 h-4 text-amber-600 mt-0.5 flex-shrink-0" />
              <div>
                <span className="font-bold">هشدار عدم فعالیت:</span> فعالیتی برای این معامله ثبت نشده است یا از تاریخ آن گذشته است.
              </div>
            </div>
            <button
              onClick={() => onOpenActivityModal(deal)}
              className="bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 rounded text-[11px] font-bold whitespace-nowrap shadow-xs cursor-pointer flex items-center gap-1"
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>ثبت فعالیت</span>
            </button>
          </div>
        )}

        {/* Tabs switcher */}
        <div className="flex border-b border-slate-200 bg-white text-xs">
          <button
            onClick={() => setActiveTab('overview')}
            className={`flex-1 py-3 font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'overview'
                ? 'border-teal-600 text-teal-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            مشخصات کلی
          </button>
          <button
            onClick={() => setActiveTab('activities')}
            className={`flex-1 py-3 font-semibold border-b-2 transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'activities'
                ? 'border-teal-600 text-teal-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <span>فعالیت‌ها و یادآور</span>
            {deal.nextActivity && (
              <span className="w-2 h-2 rounded-full bg-teal-500" />
            )}
          </button>
          <button
            onClick={() => setActiveTab('notes')}
            className={`flex-1 py-3 font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'notes'
                ? 'border-teal-600 text-teal-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            یادداشت‌ها و تاریخچه
          </button>
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto p-4 text-xs space-y-4">
          {activeTab === 'overview' && (
            <div className="space-y-4">
              {/* Key Metrics Card */}
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
                  <span className="text-[11px] text-slate-500 block mb-1">ارزش معامله:</span>
                  <span className="text-base font-bold text-slate-900 font-mono tabular-nums">
                    {formatCurrency(deal.amount, deal.currency)}
                  </span>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
                  <span className="text-[11px] text-slate-500 block mb-1">مسئول معامله:</span>
                  <span className="text-sm font-semibold text-slate-800">
                    {deal.owner || 'مدیر سیستم'}
                  </span>
                </div>
              </div>

              {/* Commercial Terms & Accounting Sync Card */}
              <div className="bg-white border border-slate-200 rounded-md p-3.5 space-y-2.5">
                <h4 className="font-bold text-slate-800 text-xs flex items-center gap-1.5 border-b border-slate-100 pb-2">
                  <CreditCard className="w-4 h-4 text-teal-600" />
                  <span>شرایط تجاری و همگام‌سازی حسابداری</span>
                </h4>
                <div className="grid grid-cols-2 gap-2.5 text-[11px]">
                  <div className="flex items-center justify-between bg-slate-50 px-2.5 py-2 rounded border border-slate-100">
                    <span className="text-slate-500 flex items-center gap-1">
                      <Layers className="w-3.5 h-3.5" />
                      گرید قیمت:
                    </span>
                    <span className="font-bold text-slate-800">
                      {deal.gradeCode ? `گرید ${deal.gradeCode}` : 'تعیین نشده'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between bg-slate-50 px-2.5 py-2 rounded border border-slate-100">
                    <span className="text-slate-500">روش پرداخت:</span>
                    <span className="font-bold text-slate-800">
                      {deal.paymentMethod ? PAYMENT_LABEL[deal.paymentMethod] || deal.paymentMethod : 'روش پرداخت ثبت نشده'}
                    </span>
                  </div>
                </div>

                {deal.websiteOrderId && (
                  <div className="flex items-center justify-between bg-blue-50/70 border border-blue-200 px-2.5 py-2 rounded text-[11px] text-blue-800">
                    <span className="flex items-center gap-1.5 font-medium">
                      <Globe className="w-3.5 h-3.5" />
                      سفارش ورودی از سایت sanatpish.com
                    </span>
                    <span className="font-mono font-bold">{deal.websiteOrderId}</span>
                  </div>
                )}

                <div className="flex items-center justify-between pt-1 gap-2">
                  <div className="text-[11px]">
                    <span className="text-slate-500 ml-1">وضعیت حسابداری:</span>
                    {deal.accountingSyncStatus === 'synced' ? (
                      <span className="text-emerald-700 font-bold">
                        ارسال شده ({deal.accountingInvoiceNo || 'ثبت موفق'})
                      </span>
                    ) : (
                      <span className="text-amber-700 font-medium">هنوز ارسال نشده</span>
                    )}
                  </div>
                  {onPushToAccounting && (
                    <button
                      type="button"
                      disabled={isPushingAccounting}
                      onClick={handlePushAccounting}
                      className="px-3 py-1.5 bg-[#009688] hover:bg-[#00796b] disabled:opacity-60 text-white rounded text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      {isPushingAccounting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Receipt className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {deal.accountingSyncStatus === 'synced'
                          ? 'ارسال مجدد به حسابداری'
                          : 'ارسال پیش‌فاکتور به حسابداری'}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* Products Summary if available */}
              {deal.productList && deal.productList.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-md p-3.5 space-y-2">
                  <h4 className="font-bold text-slate-800 text-xs border-b border-slate-100 pb-2">
                    اقلام فاکتور ({toPersianDigits(deal.productList.length)} ردیف)
                  </h4>
                  <div className="divide-y divide-slate-100">
                    {deal.productList.map((item) => (
                      <div
                        key={item.id}
                        className="py-1.5 flex items-center justify-between gap-2 text-[11px]"
                      >
                        <div className="truncate text-slate-700 font-medium">
                          {item.title}{' '}
                          <span className="text-slate-400">
                            ({toPersianDigits(item.quantity)} {item.unit || 'عدد'})
                          </span>
                        </div>
                        <span className="font-mono font-bold text-slate-900 tabular-nums shrink-0">
                          {toPersianDigits(formatCurrency(item.finalPrice || item.price * item.quantity, deal.currency))}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Contact Information */}
              <div className="bg-white border border-slate-200 rounded-md p-3.5 space-y-3">
                <h4 className="font-bold text-slate-800 text-xs flex items-center gap-1.5 border-b border-slate-100 pb-2">
                  <Smile className="w-4 h-4 text-teal-600" />
                  <span>اطلاعات مخاطب</span>
                </h4>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">نام شخص:</span>
                  <span className="font-semibold text-slate-800">{deal.customerName}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">شماره تماس:</span>
                  <span className="font-mono text-slate-800" dir="ltr">
                    {deal.phone || 'ثبت نشده'}
                  </span>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <a
                    href={`tel:${deal.phone || ''}`}
                    className="flex-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 py-1.5 rounded text-center font-medium border border-emerald-200 flex items-center justify-center gap-1"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>تماس تلفنی</span>
                  </a>
                  <button
                    onClick={() => {
                      if (onSendSMS) {
                        onSendSMS(deal);
                        onClose();
                      }
                    }}
                    className="flex-1 bg-blue-50 hover:bg-blue-100 text-blue-700 py-1.5 rounded text-center font-medium border border-blue-200 flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>ارسال پیامک</span>
                  </button>
                </div>
              </div>

              {/* Tags */}
              <div className="bg-white border border-slate-200 rounded-md p-3.5 space-y-2">
                <h4 className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-slate-500" />
                  <span>برچسب‌های معامله</span>
                </h4>
                <div className="flex flex-wrap gap-1.5">
                  {(deal.tags && deal.tags.length > 0 ? deal.tags : ['مشتری جدید']).map(
                    (tag) => (
                      <span
                        key={tag}
                        className="bg-slate-100 text-slate-700 px-2.5 py-1 rounded text-[11px] font-medium border border-slate-200"
                      >
                        {tag}
                      </span>
                    )
                  )}
                </div>
              </div>

              {/* Notes */}
              {deal.notes && (
                <div className="bg-white border border-slate-200 rounded-md p-3.5">
                  <span className="text-slate-500 block mb-1 font-semibold">توضیحات:</span>
                  <p className="text-slate-700 leading-relaxed whitespace-pre-wrap">
                    {deal.notes}
                  </p>
                </div>
              )}
            </div>
          )}

          {activeTab === 'activities' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800">فعالیت‌های ثبت شده</span>
                <button
                  onClick={() => onOpenActivityModal(deal)}
                  className="bg-teal-600 hover:bg-teal-700 text-white px-2.5 py-1.5 rounded text-xs flex items-center gap-1 font-medium"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>ثبت فعالیت جدید</span>
                </button>
              </div>

              {deal.activities && deal.activities.length > 0 && (
                <div className="space-y-2 mb-4">
                  <span className="text-[11px] font-bold text-slate-700">لاگ‌ها و رویدادهای زنده CRM دیدار:</span>
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {deal.activities.map((act) => (
                      <div
                        key={act.id}
                        className="bg-white border border-slate-200 rounded-md p-3 text-xs space-y-1 shadow-2xs hover:border-teal-400 transition-colors"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-800 flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-teal-600" />
                            {act.title}
                          </span>
                          {act.isDone && (
                            <span className="text-[10px] bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded border border-emerald-200 font-medium">
                              انجام شده
                            </span>
                          )}
                        </div>
                        {act.note && (
                          <p className="text-slate-600 leading-relaxed text-[11px] whitespace-pre-wrap bg-slate-50 p-2 rounded border border-slate-100 font-sans">
                            {act.note}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {deal.nextActivity ? (
                <div className="bg-white border border-teal-200 rounded-md p-3.5 shadow-xs">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-bold text-slate-800 flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-teal-600" />
                      {deal.nextActivity.title}
                    </span>
                    <span className="text-[10px] bg-teal-50 text-teal-700 px-2 py-0.5 rounded border border-teal-200">
                      {deal.nextActivity.type === 'call'
                        ? 'تماس'
                        : deal.nextActivity.type === 'meeting'
                        ? 'جلسه'
                        : 'پیگیری'}
                    </span>
                  </div>
                  <div className="text-slate-500 text-[11px] flex items-center gap-1">
                    <Calendar className="w-3 h-3" />
                    <span>موعد: {deal.nextActivity.dueDate}</span>
                  </div>
                </div>
              ) : (!deal.activities || deal.activities.length === 0) ? (
                <div className="text-center py-8 text-slate-400 border border-dashed border-slate-200 rounded-md">
                  <AlertTriangle className="w-8 h-8 mx-auto text-amber-400 mb-2" />
                  <p>فعالیتی برای این معامله ثبت نشده است.</p>
                  <button
                    onClick={() => onOpenActivityModal(deal)}
                    className="mt-3 text-teal-600 hover:underline font-bold text-xs"
                  >
                    + همین الان یک فعالیت اضافه کنید
                  </button>
                </div>
              ) : null}
            </div>
          )}

          {activeTab === 'notes' && (
            <div className="space-y-4">
              {/* Add note input */}
              <form onSubmit={handleNoteSubmit} className="space-y-2">
                <textarea
                  rows={2}
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  placeholder="ثبت یادداشت جدید برای این معامله..."
                  className="w-full p-2.5 border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="bg-teal-600 hover:bg-teal-700 text-white px-3 py-1.5 rounded text-xs font-bold flex items-center gap-1"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>ثبت یادداشت</span>
                  </button>
                </div>
              </form>

              {/* History timeline */}
              <div className="space-y-3 pt-2">
                <div className="bg-slate-50 border border-slate-200 rounded p-3">
                  <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                    <span>ایجاد معامله</span>
                    <span>{deal.createdAt}</span>
                  </div>
                  <div className="text-slate-700">
                    معامله با عنوان «{deal.title}» ایجاد شد.
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
