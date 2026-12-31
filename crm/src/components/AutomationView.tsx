import React, { useState } from 'react';
import { Workflow, Play, Plus, CheckCircle2, AlertCircle, X } from 'lucide-react';
import { CrmBootstrapData } from '../types';
import { crmApi } from '../services/crmApi';
import { toPersianDigits } from '../utils/persian';

interface AutomationViewProps {
  bootstrap: CrmBootstrapData;
  onRefresh: () => Promise<void>;
}

const TRIGGER_LABELS: Record<string, string> = {
  site_inquiry_created: 'ورود استعلام جدید سایت',
  inquiry_sla_overdue: 'عبور استعلام از مهلت پاسخ (SLA)',
  proforma_expiring_soon: 'نزدیک شدن به انقضای پیش‌فاکتور',
  inactive_customer: 'عدم خرید مشتری در بازه مشخص',
  order_shortage_detected: 'ثبت کسری کالا در سفارش',
  payment_pending_verification: 'پرداخت در انتظار تایید مالی',
  discount_over_limit: 'ثبت تخفیف بالاتر از سقف مجاز',
  shipment_delayed: 'تأخیر در ارسال مرسوله',
  cheque_due_soon: 'نزدیک شدن به سررسید چک یا قسط',
};

export default function AutomationView({ bootstrap, onRefresh }: AutomationViewProps) {
  const [running, setRunning] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [triggerEvent, setTriggerEvent] = useState('inquiry_sla_overdue');
  const [actionType, setActionType] = useState<'notify_manager' | 'create_activity' | 'notify_department' | 'assign_expert'>('notify_manager');
  const [messageTemplate, setMessageTemplate] = useState('');

  const rules = bootstrap.automationRules || [];
  const runs = bootstrap.automationRuns || [];

  const handleRunNow = async () => {
    setRunning(true);
    setNotice(null);
    try {
      const res = await crmApi.runAutomationsNow();
      setNotice({
        type: 'ok',
        text: `ارزیابی قوانین انجام شد: ${toPersianDigits(res.executedCount)} اقدام جدید اجرا شد و ${toPersianDigits(
          res.skippedDuplicateCount
        )} مورد تکراری با کلید یکتا رد شد.`,
      });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در اجرای قوانین اتوماسیون' });
    } finally {
      setRunning(false);
    }
  };

  const handleToggleRule = async (id: string, isActive: boolean) => {
    try {
      await crmApi.updateAutomationRule(id, { isActive: !isActive });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در تغییر وضعیت قانون' });
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await crmApi.createAutomationRule({
        name: name.trim(),
        description: description.trim(),
        triggerEvent,
        actionType,
        actionMessageTemplate: messageTemplate.trim() || name.trim(),
      });
      setShowModal(false);
      setName('');
      setDescription('');
      setMessageTemplate('');
      setNotice({ type: 'ok', text: 'قانون اتوماسیون جدید ثبت شد.' });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در ثبت قانون' });
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-[1600px] mx-auto" dir="rtl">
      <div className="bg-white border border-crm-g200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-crm-g900 flex items-center gap-2">
            <Workflow className="w-5 h-5 text-crm-brand-hover" />
            <span>اتوماسیون فروش و گردش‌کار عملیاتی</span>
          </h1>
          <p className="text-xs text-crm-g500 mt-0.5">
            قوانین خودکار با مکانیزم جلوگیری از تکرار (Idempotent) برای SLA استعلام، پیش‌فاکتورهای نزدیک انقضا، کسری تأمین و چک‌ها
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={running}
            onClick={handleRunNow}
            className="px-3.5 py-2 bg-[#2E2F33] hover:bg-[#2E2F33] text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{running ? 'در حال بررسی...' : 'اجرای بررسی قوانین اکنون'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowModal(true)}
            className="px-3.5 py-2 bg-[#E56B1E] hover:bg-[#CC5C15] text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>قانون جدید</span>
          </button>
        </div>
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
          <button type="button" onClick={() => setNotice(null)} className="font-bold cursor-pointer">
            بستن
          </button>
        </div>
      )}

      {/* Rules Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {rules.map((r: any) => (
          <div key={r.id} className="bg-white border border-crm-g200 rounded-xl p-4 space-y-2.5 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="font-bold text-crm-g900">{r.name}</div>
              <button
                type="button"
                onClick={() => handleToggleRule(r.id, r.isActive)}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold border cursor-pointer ${
                  r.isActive
                    ? 'bg-crm-success-soft text-crm-success border-crm-success-soft'
                    : 'bg-crm-g100 text-crm-g500 border-crm-g200'
                }`}
              >
                {r.isActive ? 'فعال' : 'غیرفعال'}
              </button>
            </div>
            <p className="text-crm-g600 leading-relaxed">{r.description}</p>
            <div className="pt-2 border-t border-crm-g100 text-[11px] text-crm-g500 flex items-center justify-between">
              <span>رویداد: {TRIGGER_LABELS[r.triggerEvent] || r.triggerEvent}</span>
              <span>اجرا: {toPersianDigits(r.executionCount || 0)} بار</span>
            </div>
          </div>
        ))}
      </div>

      {/* Execution History */}
      <div className="bg-white border border-crm-g200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 bg-crm-g50 border-b border-crm-g200 text-xs font-bold text-crm-g800">
          تاریخچه اجرای اتوماسیون ({toPersianDigits(runs.length)})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-crm-g50/50 border-b border-crm-g100 text-crm-g500">
              <tr>
                <th className="py-2.5 px-3">قانون</th>
                <th className="py-2.5 px-3">خلاصه اقدام</th>
                <th className="py-2.5 px-3">کلید یکتا (Dedupe)</th>
                <th className="py-2.5 px-3">وضعیت</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-crm-g100">
              {runs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-crm-g400">
                    هنوز اجرایی ثبت نشده است.
                  </td>
                </tr>
              ) : (
                runs.slice(0, 30).map((run: any) => (
                  <tr key={run.id}>
                    <td className="py-2.5 px-3 font-semibold text-crm-g800">{run.ruleName}</td>
                    <td className="py-2.5 px-3 text-crm-g600">{run.summary}</td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-crm-g400">{run.dedupeKey}</td>
                    <td className="py-2.5 px-3">
                      <span className="px-2 py-0.5 rounded bg-crm-success-soft text-crm-success text-[11px]">
                        {run.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-crm-g900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-crm-g200 w-full max-w-md overflow-hidden">
            <div className="px-4 py-3 bg-[#2E2F33] text-white flex justify-between items-center">
              <span className="text-sm font-bold">تعریف قانون اتوماسیون جدید</span>
              <button type="button" onClick={() => setShowModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateRule} className="p-4 space-y-3 text-xs">
              <input
                type="text"
                required
                placeholder="عنوان قانون *"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
              />
              <select
                value={triggerEvent}
                onChange={(e) => setTriggerEvent(e.target.value)}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
              >
                {Object.entries(TRIGGER_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <select
                value={actionType}
                onChange={(e) => setActionType(e.target.value as any)}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
              >
                <option value="notify_manager">ارسال اعلان به مدیر</option>
                <option value="notify_department">ارسال اعلان به واحد مرتبط</option>
                <option value="create_activity">ایجاد فعالیت پیگیری خودکار</option>
                <option value="assign_expert">ارجاع خودکار کارشناس</option>
              </select>
              <textarea
                rows={2}
                placeholder="شرح و متن اعلان..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#E56B1E] text-white font-bold rounded-lg cursor-pointer"
                >
                  ثبت قانون
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
