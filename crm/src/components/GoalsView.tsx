import { useState, FormEvent } from 'react';
import { Target, Plus, Award, Calculator, CheckCircle2, X } from 'lucide-react';
import { Deal } from '../types';
import { toPersianDigits, formatCurrency, formatPersianNumber } from '../utils/persian';
import { crmApi } from '../services/crmApi';

interface GoalsViewProps {
  deals: Deal[];
  salesGoals?: any[];
  commissionRules?: any[];
  commissionRecords?: any[];
  staffUsers?: any[];
  onRefreshBootstrap?: () => Promise<void>;
}

export default function GoalsView({
  deals,
  salesGoals = [],
  commissionRules = [],
  commissionRecords = [],
  staffUsers = [],
  onRefreshBootstrap,
}: GoalsViewProps) {
  const [tab, setTab] = useState<'goals' | 'commissions'>('goals');
  const [isAddGoalModalOpen, setIsAddGoalModalOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [newUserName, setNewUserName] = useState(staffUsers[0]?.fullName || 'کارشناس فروش');
  const [newType, setNewType] = useState<'revenue' | 'activities' | 'deals_won' | 'new_customers'>('revenue');
  const [newCurrency, setNewCurrency] = useState<'IRR' | 'TOMAN' | ''>('');
  const [newTarget, setNewTarget] = useState('250000000');
  const [newMonth, setNewMonth] = useState('دوره جاری');
  const [calcRate, setCalcRate] = useState(2);

  const handleAddGoal = async (e: FormEvent) => {
    e.preventDefault();
    const targetNum = Number(newTarget.replace(/,/g, '')) || 100000000;
    if (newType === 'revenue' && newCurrency !== 'IRR' && newCurrency !== 'TOMAN') {
      setNotice('برای هدف درآمد، واحد پول را صریحاً انتخاب کنید.');
      return;
    }
    try {
      await crmApi.createSalesGoal({
        userName: newUserName,
        metricType: newType,
        targetValue: targetNum,
        periodLabel: newMonth,
        currency: newType === 'revenue' ? newCurrency : undefined,
      });
      setIsAddGoalModalOpen(false);
      setNotice('هدف جدید با موفقیت در دیتابیس ذخیره شد.');
      await onRefreshBootstrap?.();
    } catch (err: any) {
      setNotice(err?.message || 'خطا در ثبت هدف');
    }
  };

  const handleCalculateCommissions = async () => {
    try {
      const res = await crmApi.calculateCommissions(newMonth, calcRate);
      setNotice(
        `محاسبه پورسانت انجام شد: ${toPersianDigits(res.createdCount || 0)} ردیف ثبت شد.${res.skippedUnknownCurrencyCount ? ` ${toPersianDigits(res.skippedUnknownCurrencyCount)} سفارش به‌دلیل ارز نامشخص محاسبه نشد.` : ''}`
      );
      await onRefreshBootstrap?.();
    } catch (err: any) {
      setNotice(err?.message || 'خطا در محاسبه پورسانت');
    }
  };

  const handleCommissionStatus = async (id: string, status: string) => {
    try {
      await crmApi.updateCommissionStatus(id, status);
      await onRefreshBootstrap?.();
    } catch (err: any) {
      setNotice(err?.message || 'خطا در تغییر وضعیت پورسانت');
    }
  };

  return (
    <div className="p-4 sm:p-6 bg-[#f4f6f9] min-h-screen text-right font-sans text-slate-800 space-y-5" dir="rtl">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Target className="w-5 h-5 text-[#009688]" />
            <span>هدف‌گذاری، تارگت‌های فروش و پورسانت</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            تعیین اهداف ماهانه کارشناسان (ذخیره دائمی) و محاسبه پورسانت بر اساس فروش‌های تاییدشده با حذف خودکار مرجوعی‌ها
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('goals')}
            className={`px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
              tab === 'goals' ? 'bg-[#1c2841] text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            اهداف فروش ({toPersianDigits(salesGoals.length)})
          </button>
          <button
            type="button"
            onClick={() => setTab('commissions')}
            className={`px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
              tab === 'commissions' ? 'bg-[#1c2841] text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            پورسانت‌ها ({toPersianDigits(commissionRecords.length)})
          </button>
        </div>
      </div>

      {notice && (
        <div className="bg-teal-50 border border-teal-200 text-teal-900 rounded-lg px-4 py-2.5 text-xs flex items-center justify-between">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-teal-600" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="font-bold cursor-pointer">
            بستن
          </button>
        </div>
      )}

      {tab === 'goals' ? (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setIsAddGoalModalOpen(true)}
              className="px-4 py-2 bg-[#009688] hover:bg-[#007f73] text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>تعریف هدف جدید</span>
            </button>
          </div>

          {salesGoals.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-400">
              هنوز هدفی در دیتابیس ثبت نشده است.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {salesGoals.map((goal: any) => {
                const goalCurrencyKnown = goal.currency === 'IRR' || goal.currency === 'TOMAN';
                const wonSum = deals
                  .filter((d) => d.owner === goal.userName && d.status === 'Won' && d.currency === goal.currency)
                  .reduce((s, d) => s + (d.amount || 0), 0);
                const current = goal.metricType === 'revenue' && goalCurrencyKnown ? wonSum : 0;
                const percent = Math.min(100, Math.round((current / (goal.targetValue || 1)) * 100));
                return (
                  <div
                    key={goal.id}
                    className="bg-white p-4 rounded-xl border border-slate-200 space-y-3 text-xs"
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="font-bold text-slate-900 text-sm">{goal.userName}</div>
                        <div className="text-[11px] text-slate-500">
                          {goal.periodLabel} — {goal.metricType}
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 font-bold">
                        {toPersianDigits(percent)}٪
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#009688] rounded-full"
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-600 tabular-nums">
                      <span>محقق‌شده: {goal.metricType === 'revenue' ? formatCurrency(current, goal.currency) : formatPersianNumber(current)}</span>
                      <span>هدف: {goal.metricType === 'revenue' ? formatCurrency(goal.targetValue, goal.currency) : formatPersianNumber(goal.targetValue)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-teal-600" />
              <span className="font-bold text-slate-800">محاسبه پورسانت دوره بر اساس فروش‌های قطعی</span>
              <span className="text-slate-500">
                (قوانین فعال: {toPersianDigits(commissionRules.length)})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-slate-600">نرخ پیش‌فرض (%):</label>
              <input
                type="number"
                min={0.5}
                max={30}
                step={0.5}
                value={calcRate}
                onChange={(e) => setCalcRate(Number(e.target.value))}
                className="w-16 px-2 py-1.5 border border-slate-300 rounded tabular-nums"
              />
              <button
                type="button"
                onClick={handleCalculateCommissions}
                className="px-3.5 py-1.5 bg-[#009688] hover:bg-[#007f73] text-white font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <Calculator className="w-3.5 h-3.5" />
                <span>محاسبه پورسانت‌ها</span>
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-3">کارشناس</th>
                  <th className="py-3 px-3">دوره</th>
                  <th className="py-3 px-3">مبنای فروش</th>
                  <th className="py-3 px-3">نرخ</th>
                  <th className="py-3 px-3">مبلغ پورسانت</th>
                  <th className="py-3 px-3">وضعیت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {commissionRecords.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      ردیف پورسانتی ثبت نشده است.
                    </td>
                  </tr>
                ) : (
                  commissionRecords.map((rec: any) => (
                    <tr key={rec.id}>
                      <td className="py-3 px-3 font-bold text-slate-900">{rec.userName}</td>
                      <td className="py-3 px-3">{rec.periodLabel}</td>
                      <td className="py-3 px-3 tabular-nums">{formatCurrency(rec.baseAmount, rec.currency)}</td>
                      <td className="py-3 px-3 tabular-nums">{toPersianDigits(rec.ratePercent)}٪</td>
                      <td className="py-3 px-3 tabular-nums font-bold text-emerald-700">
                        {formatCurrency(rec.commissionAmount, rec.currency)}
                      </td>
                      <td className="py-3 px-3">
                        <select
                          value={rec.status}
                          onChange={(e) => handleCommissionStatus(rec.id, e.target.value)}
                          className="px-2 py-1 border border-slate-200 rounded bg-white text-xs"
                        >
                          <option value="calculated">محاسبه‌شده</option>
                          <option value="approved">تاییدشده</option>
                          <option value="paid">پرداخت‌شده</option>
                          <option value="voided_return">ابطال به علت مرجوعی</option>
                        </select>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {isAddGoalModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-4 py-3 bg-[#1c2841] text-white flex justify-between items-center">
              <span className="text-sm font-bold">تعریف هدف جدید فروش</span>
              <button type="button" onClick={() => setIsAddGoalModalOpen(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddGoal} className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">کارشناس</label>
                <input
                  type="text"
                  required
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as any)}
                  className="px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="revenue">درآمد فروش</option>
                  <option value="deals_won">تعداد معاملات موفق</option>
                  <option value="new_customers">جذب مشتری جدید</option>
                  <option value="activities">تعداد فعالیت‌ها</option>
                </select>
                <input
                  type="text"
                  placeholder="دوره (مثال: اردیبهشت ۱۴۰۴)"
                  value={newMonth}
                  onChange={(e) => setNewMonth(e.target.value)}
                  className="px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              {newType === 'revenue' && (
                <select
                  aria-label="واحد پول هدف درآمد"
                  required
                  value={newCurrency}
                  onChange={(e) => setNewCurrency(e.target.value as 'IRR' | 'TOMAN' | '')}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">واحد پول هدف را انتخاب کنید</option>
                  <option value="IRR">ریال (IRR)</option>
                  <option value="TOMAN">تومان (TOMAN)</option>
                </select>
              )}
              <input
                type="number"
                required
                min={1}
                placeholder="مقدار هدف"
                value={newTarget}
                onChange={(e) => setNewTarget(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddGoalModalOpen(false)}
                  className="px-3 py-2 border border-slate-300 rounded-lg cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#009688] text-white font-bold rounded-lg cursor-pointer"
                >
                  ذخیره هدف
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
