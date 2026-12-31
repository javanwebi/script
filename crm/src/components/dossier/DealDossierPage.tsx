import React, { useState, useMemo } from 'react';
import {
  Briefcase,
  User,
  Edit2,
  Trash2,
  Receipt,
  CheckCircle2,
  XCircle,
  Clock,
  FileText,
  ExternalLink,
  Loader2,
  Tag,
} from 'lucide-react';
import {
  CrmBootstrapData,
  Deal,
  DossierAttachment,
  DossierEntityType,
  Stage,
} from '../../types';
import { crmApi } from '../../services/crmApi';
import { formatCurrency, toPersianDigits } from '../../utils/persian';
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

interface DealDossierPageProps {
  deal: Deal;
  stages: Stage[];
  bootstrap: CrmBootstrapData;
  isPinned: boolean;
  onTogglePin: () => void;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onMoveDeal: (dealId: string, stageId: string) => Promise<void> | void;
  onOpenEditModal: (deal: Deal) => void;
  onDeleteDeal: (dealId: string) => void;
  onPushToAccounting?: (dealId: string) => Promise<void>;
  onOpenDossier: (type: DossierEntityType, id: string) => void;
  onShowToast: (msg: string, type?: 'success' | 'error') => void;
}

const PAYMENT_LABEL: Record<string, string> = {
  cash: 'نقدی',
  credit: 'اعتباری (حساب باز)',
  check: 'چکی',
};

export default function DealDossierPage({
  deal,
  stages,
  bootstrap,
  isPinned,
  onTogglePin,
  onBack,
  onRefresh,
  onMoveDeal,
  onOpenEditModal,
  onDeleteDeal,
  onPushToAccounting,
  onOpenDossier,
  onShowToast,
}: DealDossierPageProps) {
  const [pushingAcc, setPushingAcc] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [composerKey, setComposerKey] = useState(0);
  const [composerDefaultTab, setComposerDefaultTab] = useState<'activity' | 'note' | 'attachment' | null>(null);

  const linkedContact = useMemo(
    () =>
      bootstrap.contacts.find(
        (c) =>
          (deal.contactId && c.id === deal.contactId) ||
          c.name === deal.customerName ||
          (deal.phone && c.mobile === deal.phone)
      ) || null,
    [bootstrap.contacts, deal]
  );

  const dealProformas = useMemo(
    () => bootstrap.proformas.filter((p) => p.dealId === deal.id),
    [bootstrap.proformas, deal.id]
  );

  const dealActivities = useMemo(
    () => (bootstrap.activities || []).filter((a: any) => a.dealId === deal.id),
    [bootstrap.activities, deal.id]
  );

  const dealNotes = useMemo(
    () =>
      (bootstrap.dossierNotes || []).filter(
        (n) => n.entityType === 'deal' && n.entityId === deal.id
      ),
    [bootstrap.dossierNotes, deal.id]
  );

  const dealAttachments = useMemo(
    () =>
      (bootstrap.attachments || []).filter(
        (a) => a.entityType === 'deal' && a.entityId === deal.id
      ),
    [bootstrap.attachments, deal.id]
  );

  const currentStageIdx = stages.findIndex((s) => s.id === deal.stageId);
  const currentStage = stages[currentStageIdx];

  const unifiedFeed = useMemo<UnifiedFeedItem[]>(() => {
    const out: UnifiedFeedItem[] = [];

    for (const act of dealActivities) {
      out.push({
        id: `act-${act.id}`,
        category: 'activity',
        title: `${act.isDone ? 'انجام شد: ' : 'برنامه‌ریزی‌شده: '}${act.title}`,
        details: act.description || act.outcome,
        actor: act.owner || deal.owner || 'کارشناس فروش',
        timestamp: `${act.date || ''} ${act.time || ''}`.trim() || 'ثبت‌شده',
        sortKey: act.createdAt || act.rawDate || '2000-01-01',
        isDone: act.isDone,
      });
    }

    for (const n of dealNotes) {
      out.push({
        id: `note-${n.id}`,
        category: 'note',
        title: n.isPinned ? 'یادداشت پین‌شده معامله' : 'یادداشت معامله',
        details: n.content,
        actor: n.authorName,
        timestamp: new Date(n.createdAt).toLocaleString('fa-IR'),
        sortKey: n.createdAt,
        isPinned: n.isPinned,
        noteRecord: n,
      });
    }

    for (const att of dealAttachments) {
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

    for (const pf of dealProformas) {
      out.push({
        id: `pf-${pf.id}`,
        category: 'document',
        title: `پیش‌فاکتور #${toPersianDigits(pf.proformaSerial)} — ${formatCurrency(pf.payableAmount, pf.currency)}`,
        details: pf.notes || `وضعیت: ${pf.status}`,
        actor: pf.assignedExpert || 'فروش',
        timestamp: pf.issueDateJalali || pf.createdAt,
        sortKey: pf.createdAt,
        onOpenTarget: () => onOpenDossier('proforma', pf.id),
        actionLabel: 'مشاهده پیش‌فاکتور',
      });
    }

    // Legacy deal inline notes if present
    if (deal.notes) {
      out.push({
        id: `legacy-note-${deal.id}`,
        category: 'note',
        title: 'یادداشت‌های قبلی معامله',
        details: deal.notes,
        actor: deal.owner || 'فروش',
        timestamp: deal.updatedAt ? new Date(deal.updatedAt).toLocaleDateString('fa-IR') : deal.createdAt,
        sortKey: deal.updatedAt || '2000-01-01',
      });
    }

    return out;
  }, [dealActivities, dealNotes, dealAttachments, dealProformas, deal, onOpenDossier]);

  const handleSetDealOutcome = async (status: 'Won' | 'Lost' | 'Pending') => {
    setUpdatingStatus(true);
    try {
      await crmApi.updateDeal(deal.id, { status });
      await onRefresh();
      onShowToast(
        status === 'Won'
          ? 'معامله به‌عنوان موفق (برنده) ثبت شد.'
          : status === 'Lost'
          ? 'معامله به‌عنوان ناموفق ثبت شد.'
          : 'وضعیت معامله به در جریان تغییر یافت.'
      );
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در تغییر وضعیت معامله', 'error');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handlePushAcc = async () => {
    if (!onPushToAccounting || pushingAcc) return;
    setPushingAcc(true);
    try {
      await onPushToAccounting(deal.id);
    } finally {
      setPushingAcc(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col bg-[#F6F6F7] min-h-0 overflow-hidden" dir="rtl">
      <DossierTopBar
        sectionLabel="معاملات و کاریز"
        title={deal.title}
        subtitle={[
          deal.customerName,
          formatCurrency(deal.amount, deal.currency),
          currentStage?.title ? `مرحله: ${currentStage.title}` : null,
        ]
          .filter(Boolean)
          .join(' · ')}
        isPinned={isPinned}
        onTogglePin={onTogglePin}
        onBack={onBack}
        actions={
          <>
            <button
              type="button"
              disabled={updatingStatus}
              onClick={() => void handleSetDealOutcome(deal.status === 'Won' ? 'Pending' : 'Won')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                deal.status === 'Won'
                  ? 'bg-crm-success text-white border-crm-success'
                  : 'bg-white text-crm-success border-crm-success-soft hover:bg-crm-success-soft'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{deal.status === 'Won' ? 'برنده شد' : 'ثبت به عنوان موفق'}</span>
            </button>

            <button
              type="button"
              disabled={updatingStatus}
              onClick={() => void handleSetDealOutcome(deal.status === 'Lost' ? 'Pending' : 'Lost')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                deal.status === 'Lost'
                  ? 'bg-crm-danger text-white border-crm-danger'
                  : 'bg-white text-crm-danger border-crm-danger-soft hover:bg-crm-danger-soft'
              }`}
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>{deal.status === 'Lost' ? 'ناموفق' : 'ناموفق'}</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenEditModal(deal)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-crm-g200 bg-white text-crm-g700 hover:bg-crm-g50 text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <Edit2 className="w-3.5 h-3.5" />
              <span>ویرایش</span>
            </button>
          </>
        }
      />

      {/* Interactive Horizontal Pipeline Stage Stepper */}
      {stages.length > 0 && (
        <div className="bg-white border-b border-crm-g200 px-4 md:px-6 py-3">
          <div className="max-w-[1440px] mx-auto">
            <div className="flex items-center justify-between text-[11px] text-crm-g500 mb-2">
              <span>پیشرفت معامله در کاریز — برای انتقال کافی است روی مرحله مقصد کلیک کنید</span>
              <span className="font-semibold text-[#E56B1E] tabular-nums">
                مرحله {toPersianDigits(Math.max(1, currentStageIdx + 1))} از {toPersianDigits(stages.length)}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-1.5">
              {stages.map((st, idx) => {
                const isCurrent = st.id === deal.stageId;
                const isPassed = currentStageIdx >= 0 && idx < currentStageIdx;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => void onMoveDeal(deal.id, st.id)}
                    className={`px-3 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer text-center truncate border ${
                      isCurrent
                        ? 'bg-[#E56B1E] text-white border-[#E56B1E]'
                        : isPassed
                        ? 'bg-crm-brand-soft text-crm-brand-hover border-crm-brand-line hover:bg-crm-brand-soft'
                        : 'bg-crm-g50 text-crm-g600 border-crm-g200 hover:bg-crm-g100'
                    }`}
                  >
                    {st.title}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 2-Column Full-Page Dossier Content */}
      <div className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="max-w-[1440px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* RIGHT CONTEXTUAL RAIL */}
          <aside className="lg:col-span-4 space-y-4">
            {/* Deal Core Summary */}
            <div className="bg-white border border-crm-g200 rounded-lg p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] text-crm-g500">ارزش برآوردی معامله</div>
                  <div className="text-xl font-extrabold text-crm-g900 tabular-nums mt-0.5">
                    {formatCurrency(deal.amount, deal.currency)}
                  </div>
                </div>
                <span
                  className={`text-xs font-bold ${
                    deal.status === 'Won'
                      ? 'text-crm-success'
                      : deal.status === 'Lost'
                      ? 'text-crm-danger'
                      : 'text-[#E56B1E]'
                  }`}
                >
                  {deal.status === 'Won' ? 'برنده' : deal.status === 'Lost' ? 'ناموفق' : 'در جریان'}
                </span>
              </div>

              <div className="divide-y divide-crm-g100 text-xs pt-2 border-t border-crm-g100">
                <div className="py-1.5 flex justify-between">
                  <span className="text-crm-g500">مسئول پیگیری</span>
                  <span className="font-semibold text-crm-g800">{deal.owner || 'تعیین‌نشده'}</span>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span className="text-crm-g500">گرید لیست قیمت</span>
                  <span className="font-semibold text-crm-g800">گرید {deal.gradeCode || 'E'}</span>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span className="text-crm-g500">روش پرداخت</span>
                  <span className="font-semibold text-crm-g800">
                    {deal.paymentMethod ? PAYMENT_LABEL[deal.paymentMethod] || deal.paymentMethod : 'روش پرداخت ثبت نشده'}
                  </span>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span className="text-crm-g500">منبع سرنخ</span>
                  <span className="font-medium text-crm-g800">{deal.leadSource || 'ثبت مستقیم'}</span>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span className="text-crm-g500">تاریخ ثبت</span>
                  <span className="font-medium text-crm-g800 tabular-nums">{toPersianDigits(deal.createdAt)}</span>
                </div>
                {deal.expectedCloseDate && (
                  <div className="py-1.5 flex justify-between">
                    <span className="text-crm-g500">تاریخ پیش‌بینی بسته شدن</span>
                    <span className="font-medium text-crm-g800 tabular-nums">
                      {toPersianDigits(deal.expectedCloseDate)}
                    </span>
                  </div>
                )}
              </div>

              {deal.tags && deal.tags.length > 0 && (
                <div className="pt-2 border-t border-crm-g100 text-xs text-crm-g500 flex items-center gap-1.5 flex-wrap">
                  <Tag className="w-3.5 h-3.5 text-crm-g400" />
                  <span>{deal.tags.join(' · ')}</span>
                </div>
              )}

              <div className="pt-2 border-t border-crm-g100 flex items-center gap-2">
                {onPushToAccounting && (
                  <button
                    type="button"
                    disabled={pushingAcc}
                    onClick={() => void handlePushAcc()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-crm-g200 text-xs font-semibold text-crm-g700 hover:bg-crm-g50 cursor-pointer"
                  >
                    {pushingAcc ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Receipt className="w-3.5 h-3.5 text-[#E56B1E]" />}
                    <span>ارسال به حسابداری</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onDeleteDeal(deal.id)}
                  className="p-2 rounded-md border border-crm-g200 text-crm-g400 hover:text-crm-danger hover:border-crm-danger-soft cursor-pointer"
                  title="حذف معامله"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Linked Customer Card with Quick Comms */}
            <div className="bg-white border border-crm-g200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <User className="w-4 h-4 text-crm-g400" />
                  <h3 className="text-xs font-bold text-crm-g800">مشتری مرتبط</h3>
                </div>
                {linkedContact && (
                  <button
                    type="button"
                    onClick={() => onOpenDossier('contact', linkedContact.id)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#E56B1E] hover:underline cursor-pointer"
                  >
                    <span>باز کردن پرونده کامل</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                )}
              </div>

              <div>
                <div className="text-sm font-bold text-crm-g900">{deal.customerName}</div>
                {deal.companyName && <div className="text-xs text-crm-g500 mt-0.5">{deal.companyName}</div>}
              </div>

              <QuickCommRow
                mobile={deal.phone || linkedContact?.mobile}
                recipientName={deal.customerName}
                contactId={linkedContact?.id}
                onQuickSmsSent={onRefresh}
                onShowToast={onShowToast}
              />
            </div>

            {/* Deal Products List */}
            {deal.productList && deal.productList.length > 0 && (
              <div className="bg-white border border-crm-g200 rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Briefcase className="w-4 h-4 text-crm-g400" />
                    <h3 className="text-xs font-bold text-crm-g800">
                      اقلام معامله ({toPersianDigits(deal.productList.length)})
                    </h3>
                  </div>
                </div>
                <div className="divide-y divide-crm-g100 text-xs">
                  {deal.productList.map((item) => (
                    <div key={item.id} className="py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-crm-g800 truncate">{item.title}</div>
                        <div className="text-[11px] text-crm-g500 tabular-nums">
                          {toPersianDigits(item.quantity)} {item.unit || 'عدد'} × {formatCurrency(item.price, deal.currency)}
                        </div>
                      </div>
                      <span className="font-bold text-crm-g900 tabular-nums shrink-0">
                        {formatCurrency(item.finalPrice ?? item.price * item.quantity, deal.currency)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Linked Proformas */}
            {dealProformas.length > 0 && (
              <div className="bg-white border border-crm-g200 rounded-lg p-4 space-y-2.5">
                <h3 className="text-xs font-bold text-crm-g800 flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-crm-g400" />
                  <span>پیش‌فاکتورهای مرتبط ({toPersianDigits(dealProformas.length)})</span>
                </h3>
                {dealProformas.map((pf) => (
                  <button
                    key={pf.id}
                    type="button"
                    onClick={() => onOpenDossier('proforma', pf.id)}
                    className="w-full p-2.5 rounded border border-crm-g100 hover:border-[#E56B1E] text-right flex items-center justify-between cursor-pointer"
                  >
                    <div>
                      <div className="text-xs font-bold text-crm-g800">
                        پیش‌فاکتور #{toPersianDigits(pf.proformaSerial)}
                      </div>
                      <div className="text-[11px] text-crm-g500 tabular-nums">
                        {formatCurrency(pf.payableAmount, pf.currency)}
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-[#E56B1E]">باز کردن</span>
                  </button>
                ))}
              </div>
            )}

            {/* Dynamic Custom Fields for Deal */}
            <CustomFieldsCard
              entityType="deal"
              entityId={deal.id}
              definitions={bootstrap.customFieldDefinitions || []}
              values={deal.customFields || {}}
              onChanged={onRefresh}
              onShowToast={onShowToast}
            />
          </aside>

          {/* LEFT INTERACTIVE WORKSPACE */}
          <main className="lg:col-span-8 space-y-5">
            <DossierInlineComposer
              openSignal={composerKey}
              entityType="deal"
              entityId={deal.id}
              contactId={linkedContact?.id}
              personName={deal.customerName}
              personMobile={deal.phone || linkedContact?.mobile}
              companyName={deal.companyName}
              dealId={deal.id}
              dealTitle={deal.title}
              defaultOpenTab={composerDefaultTab}
              onChanged={onRefresh}
              onShowToast={onShowToast}
            />

            <ScheduledActivitiesPanel
              activities={dealActivities}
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

            <UnifiedTimelineFeed
              items={unifiedFeed}
              pinnedNotes={dealNotes.filter((n) => n.isPinned)}
              onTogglePinNote={async (note) => {
                await crmApi.updateDossierNote(note.id, { isPinned: !note.isPinned });
                await onRefresh();
              }}
              onDeleteNote={async (id) => {
                await crmApi.deleteDossierNote(id);
                await onRefresh();
              }}
              onDownloadAttachment={async (att: DossierAttachment) => {
                try {
                  await crmApi.downloadAttachmentBlob(att.id, att.fileName);
                } catch (err: any) {
                  onShowToast(err?.message || 'خطا در دانلود پیوست', 'error');
                }
              }}
              onDeleteAttachment={async (id) => {
                await crmApi.deleteAttachment(id);
                await onRefresh();
              }}
            />
          </main>
        </div>
      </div>
    </div>
  );
}
