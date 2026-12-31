import { useState } from 'react';
import {
  CheckSquare,
  Hash,
  Smile,
  Puzzle,
  MessageSquare,
  BarChart2,
  Sliders,
  Gift,
  MoreHorizontal,
  ArrowRight,
  Plus,
  Search,
  Phone,
  Building,
  Mail,
  Calendar,
  Check,
  User,
  Filter,
} from 'lucide-react';
import { Deal, Pipeline, Stage, BuyerInfo } from '../types';
import { toPersianDigits, formatIRR } from '../utils/persian';
import AnalyticsView from './AnalyticsView';

interface OtherModulesViewProps {
  moduleId: string;
  deals: Deal[];
  pipelines: Pipeline[];
  stages: Stage[];
  onBackToDeals: () => void;
  onOpenDeal?: (deal: Deal) => void;
  onOpenAddDeal?: () => void;
}

export default function OtherModulesView({
  moduleId,
  deals,
  pipelines,
  stages,
  onBackToDeals,
  onOpenDeal,
  onOpenAddDeal,
}: OtherModulesViewProps) {
  const [contactSearch, setContactSearch] = useState('');
  const [activityFilter, setActivityFilter] = useState<'all' | 'today' | 'overdue'>('all');

  // Derive unique contacts from real deals only
  const contactsList = deals
    .filter((d) => d.buyerInfo && d.buyerInfo.isNew)
    .map((d, idx) => ({
      id: `c-dyn-${idx}`,
      name: d.buyerInfo!.name,
      company: d.buyerInfo!.company || d.companyName || '-',
      mobile: d.buyerInfo!.mobile || d.phone || '-',
      customerCode: d.buyerInfo!.customerCode || `C-${200 + idx}`,
      category: d.buyerInfo!.categories?.[0] || 'مشتری جدید',
      city: d.buyerInfo!.categories?.[1] || '-',
      owner: d.owner || 'مدیر سیستم',
      dealsCount: 1,
      totalRevenue: d.amount || 0,
    }));

  const filteredContacts = contactsList.filter(
    (c) =>
      c.name.includes(contactSearch.trim()) ||
      c.company.includes(contactSearch.trim()) ||
      c.mobile.includes(contactSearch.trim())
  );

  // Derive activities from real deals only
  const allActivities: {
    id: string;
    dealTitle: string;
    customerName: string;
    title: string;
    date: string;
    type: string;
    isOverdue: boolean;
    done: boolean;
  }[] = [];

  // If Analytics module is selected, render AnalyticsView
  if (moduleId === 'analytics' || moduleId.startsWith('analytics-')) {
    return (
      <AnalyticsView
        deals={deals}
        pipelines={pipelines}
        stages={stages}
        initialSubTab={
          moduleId === 'analytics-reports'
            ? 'reports'
            : moduleId === 'analytics-goals'
            ? 'goals'
            : 'dashboard'
        }
        onBackToDeals={onBackToDeals}
        onOpenDeal={onOpenDeal}
      />
    );
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6 text-right font-sans select-none" dir="rtl">
      {/* Top Header */}
      <div className="flex items-center justify-between border-b border-crm-g200 pb-4">
        <div>
          <h2 className="text-base font-bold text-crm-g900">
            {moduleId === 'contacts'
              ? 'اشخاص و شرکت‌ها (مخاطبین CRM دیدار)'
              : moduleId === 'activities'
              ? 'کارتابل فعالیت‌ها و وظایف دیدار'
              : moduleId === 'sms'
              ? 'سامانه پیامک و اطلاع‌رسانی دیدار'
              : moduleId === 'marketplace'
              ? 'بازارچه افزونه‌های دیدار'
              : 'ماژول سیستم CRM دیدار'}
          </h2>
          <p className="text-xs text-crm-g500 mt-0.5">
            {moduleId === 'contacts'
              ? 'فهرست مخاطبان، خریداران و شرکت‌های متصل به کاریزها و معاملات'
              : moduleId === 'activities'
              ? 'پیگیری وظایف، تماس‌های تلفنی، جلسات و پیش‌فاکتورها'
              : 'یکپارچه‌سازی و ابزارهای مرتبط با فرآیند فروش دیدار'}
          </p>
        </div>

        <button
          onClick={onBackToDeals}
          className="flex items-center gap-1.5 bg-white border border-crm-g300 hover:border-crm-brand-hover text-crm-g700 hover:text-crm-brand-hover px-3 py-1.5 rounded-md text-xs font-bold transition-all shadow-2xs cursor-pointer"
        >
          <ArrowRight className="w-4 h-4" />
          <span>بازگشت به کاریز معاملات</span>
        </button>
      </div>

      {/* ================= MODULE: CONTACTS (اشخاص و شرکت‌ها) ================= */}
      {moduleId === 'contacts' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            {/* Search Bar */}
            <div className="relative w-full max-w-xs">
              <input
                type="text"
                value={contactSearch}
                onChange={(e) => setContactSearch(e.target.value)}
                placeholder="جستجوی شخص، شرکت یا شماره تماس..."
                className="w-full bg-white border border-crm-g300 rounded-md p-2 pr-8 text-xs focus:outline-none focus:border-crm-brand-hover"
              />
              <Search className="w-4 h-4 text-crm-g400 absolute right-2.5 top-1/2 -translate-y-1/2" />
            </div>

            {/* Quick Add Deal */}
            {onOpenAddDeal && (
              <button
                onClick={onOpenAddDeal}
                className="bg-crm-brand-hover hover:bg-crm-brand-hover text-white px-3.5 py-2 rounded-md font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-2xs"
              >
                <Plus className="w-4 h-4" />
                <span>افزودن معامله و مخاطب جدید</span>
              </button>
            )}
          </div>

          {/* Contacts Table */}
          <div className="bg-white rounded-xl border border-crm-g200 shadow-2xs overflow-hidden">
            <table className="w-full text-xs text-right">
              <thead>
                <tr className="bg-crm-g50 border-b border-crm-g200 text-crm-g600 font-bold">
                  <th className="p-3.5">نام مخاطب</th>
                  <th className="p-3.5">نام شرکت / سازمان</th>
                  <th className="p-3.5">شماره موبایل</th>
                  <th className="p-3.5">کد مشتری</th>
                  <th className="p-3.5">دسته‌بندی</th>
                  <th className="p-3.5">مسئول پرونده</th>
                  <th className="p-3.5">گردش معامله</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-crm-g100">
                {filteredContacts.map((c) => (
                  <tr key={c.id} className="hover:bg-crm-g50/70 transition-colors">
                    <td className="p-3.5 font-bold text-crm-g900 flex items-center gap-2">
                      <div className="w-7 h-7 rounded-full bg-crm-brand-soft text-crm-brand-hover flex items-center justify-center font-bold text-xs">
                        {c.name.slice(0, 1)}
                      </div>
                      <span>{c.name}</span>
                    </td>
                    <td className="p-3.5 text-crm-g700">{c.company}</td>
                    <td className="p-3.5 font-mono text-crm-g800" dir="ltr">
                      {c.mobile}
                    </td>
                    <td className="p-3.5 font-mono text-crm-g600">{c.customerCode}</td>
                    <td className="p-3.5">
                      <span className="bg-crm-g100 text-crm-g700 px-2 py-0.5 rounded text-[11px] font-medium">
                        {c.category}
                      </span>
                    </td>
                    <td className="p-3.5 text-crm-g700">{c.owner}</td>
                    <td className="p-3.5 font-mono font-bold text-crm-g900">
                      {c.totalRevenue > 0
                        ? `${toPersianDigits(formatIRR(c.totalRevenue))} IRR`
                        : `${toPersianDigits(c.dealsCount)} معامله در جریان`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= MODULE: ACTIVITIES (فعالیت‌ها) ================= */}
      {moduleId === 'activities' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold">
              <button
                onClick={() => setActivityFilter('all')}
                className={`px-3 py-1.5 rounded-md ${
                  activityFilter === 'all'
                    ? 'bg-crm-brand-hover text-white'
                    : 'bg-white border border-crm-g200 text-crm-g600'
                }`}
              >
                همه فعالیت‌ها ({toPersianDigits(allActivities.length)})
              </button>
              <button
                onClick={() => setActivityFilter('overdue')}
                className={`px-3 py-1.5 rounded-md ${
                  activityFilter === 'overdue'
                    ? 'bg-crm-danger text-white'
                    : 'bg-white border border-crm-g200 text-crm-danger'
                }`}
              >
                عقب‌افتاده (۱)
              </button>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-crm-g200 shadow-2xs divide-y divide-crm-g100 text-xs">
            {allActivities.map((act) => (
              <div
                key={act.id}
                className="p-4 flex items-center justify-between hover:bg-crm-g50 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    defaultChecked={act.done}
                    className="w-4 h-4 rounded text-crm-brand-hover cursor-pointer"
                  />
                  <div>
                    <div className="font-bold text-crm-g900 flex items-center gap-2">
                      <span>{act.title}</span>
                      {act.isOverdue && (
                        <span className="bg-crm-danger-soft text-crm-danger text-[10px] font-bold px-1.5 py-0.5 rounded">
                          عقب‌افتاده
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-crm-g500 mt-1 flex items-center gap-3">
                      <span>معامله: {act.dealTitle}</span>
                      <span>مخاطب: {act.customerName}</span>
                      <span className="font-mono text-crm-g600 font-medium">{act.date}</span>
                    </div>
                  </div>
                </div>

                <button
                  onClick={onBackToDeals}
                  className="text-crm-brand-hover hover:underline font-bold text-xs cursor-pointer"
                >
                  مشاهده در کاریز
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Other modules (Marketplace, SMS, Cards, etc.) */}
      {moduleId !== 'contacts' && moduleId !== 'activities' && (
        <div className="bg-white rounded-xl border border-crm-g200 shadow-2xs p-10 text-center text-crm-g500">
          <div className="w-14 h-14 mx-auto rounded-full bg-crm-brand-soft text-crm-brand-hover flex items-center justify-center font-bold mb-3">
            <Puzzle className="w-7 h-7" />
          </div>
          <h3 className="font-bold text-base text-crm-g900 mb-1">
            ماژول {moduleId} دیدار آماده یکپارچه‌سازی است
          </h3>
          <p className="text-xs text-crm-g500 max-w-md mx-auto mb-5">
            کلیه تنظیمات و وب‌هوک‌های مربوط به پیامک و افزونه‌ها از طریق کلید Didar API فعال و متصل هستند.
          </p>
          <button
            onClick={onBackToDeals}
            className="bg-crm-brand-hover hover:bg-crm-brand-hover text-white px-5 py-2.5 rounded-lg text-xs font-bold transition-colors cursor-pointer"
          >
            بازگشت به کاریز معاملات
          </button>
        </div>
      )}
    </div>
  );
}
