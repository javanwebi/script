import { useState, useMemo } from 'react';
import {
  Search,
  Filter,
  CheckCircle2,
  Edit2,
  ChevronDown,
  ArrowUpDown,
  Plus,
  SlidersHorizontal,
  RotateCcw,
  MessageSquare,
  Clock,
  Sparkles,
  ExternalLink,
} from 'lucide-react';
import { Deal, Stage, Pipeline } from '../types';
import { toPersianDigits, formatIRR } from '../utils/persian';

interface ListViewProps {
  deals: Deal[];
  stages: Stage[];
  pipelines?: Pipeline[];
  onDealClick: (deal: Deal) => void;
  onOpenActivityModal: (deal: Deal) => void;
  onOpenAddDeal?: () => void;
  onOpenEditPipeline?: () => void;
}

export default function ListView({
  deals,
  stages,
  pipelines = [],
  onDealClick,
  onOpenActivityModal,
  onOpenAddDeal,
  onOpenEditPipeline,
}: ListViewProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedPipelineFilter, setSelectedPipelineFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'won' | 'lost'>('all');
  const [expandedChatDealId, setExpandedChatDealId] = useState<string | null>('ecc36dad-72d1-4385-9a7c-3e5e5724a5be');

  // Compute metrics matching Image 1
  const totalCount = deals.length;
  const wonDeals = deals.filter((d) => d.status === 'Won');
  const lostDeals = deals.filter((d) => d.status === 'Lost');
  const activeDeals = deals.filter((d) => !wonDeals.includes(d) && !lostDeals.includes(d));

  const totalVolume = deals.reduce((s, d) => s + (d.amount || 0), 0);
  const wonVolume = wonDeals.reduce((s, d) => s + (d.amount || 0), 0);
  const activeVolume = activeDeals.reduce((s, d) => s + (d.amount || 0), 0);
  const lostVolume = lostDeals.reduce((s, d) => s + (d.amount || 0), 0);

  // Filter deals
  const filteredDeals = useMemo(() => {
    return deals.filter((d) => {
      // Pipeline filter
      if (selectedPipelineFilter !== 'all') {
        const matchesPipeline =
          d.pipelineId === selectedPipelineFilter ||
          (selectedPipelineFilter === 'pipeline-sms' && (d.pipelineName?.includes('پیامک') || d.title.includes('پیامکی') || d.title.includes('حسین'))) ||
          (selectedPipelineFilter === 'pipeline-site' && (d.pipelineName?.includes('سایت') || d.title.includes('سایت')));
        if (!matchesPipeline) return false;
      }

      // Status filter
      if (statusFilter === 'won' && d.status !== 'Won') return false;
      if (statusFilter === 'pending' && d.status === 'Won') return false;
      if (statusFilter === 'lost' && d.status !== 'Lost') return false;

      // Search term
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const matchTitle = d.title?.toLowerCase().includes(q);
        const matchCust = d.customerName?.toLowerCase().includes(q);
        const matchPhone = d.phone?.toLowerCase().includes(q);
        const matchDesc = d.description?.toLowerCase().includes(q);
        const matchActs = d.activities?.some((a) => a.note?.toLowerCase().includes(q));
        if (!matchTitle && !matchCust && !matchPhone && !matchDesc && !matchActs) return false;
      }

      return true;
    });
  }, [deals, selectedPipelineFilter, statusFilter, searchTerm]);

  const handleResetFilters = () => {
    setSearchTerm('');
    setSelectedPipelineFilter('all');
    setStatusFilter('all');
  };

  return (
    <div className="flex-1 bg-[#f4f6f8] min-h-screen p-3 sm:p-5 select-none font-sans text-right" dir="rtl">
      <div className="max-w-7xl mx-auto space-y-3">
        {/* Top Filter Bar (Image 1) */}
        <div className="bg-white border border-slate-200 rounded-lg p-3 shadow-2xs">
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-700">
            {/* Pipeline Selector Dropdown */}
            <div className="relative">
              <select
                value={selectedPipelineFilter}
                onChange={(e) => setSelectedPipelineFilter(e.target.value)}
                className="appearance-none bg-slate-50 border border-slate-300 hover:border-slate-400 rounded-md py-1.5 pr-3 pl-8 text-xs font-medium text-slate-800 cursor-pointer focus:outline-none focus:ring-1 focus:ring-teal-500"
              >
                <option value="all">همه کاریزها</option>
                <option value="pipeline-site">کاریز سایت</option>
                <option value="pipeline-sms">کاریز پیامکی</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
            </div>

            {/* Search Input */}
            <div className="relative flex-1 min-w-[180px] max-w-sm">
              <input
                type="text"
                placeholder="جستجو کنید"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-md py-1.5 pr-8 pl-3 text-xs placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-1 focus:ring-teal-500 focus:border-teal-500 transition-colors"
              />
              <Search className="w-3.5 h-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            </div>

            {/* Product Group Dropdown */}
            <div className="relative">
              <button
                type="button"
                className="flex items-center gap-2 bg-slate-50 border border-slate-300 hover:border-slate-400 rounded-md py-1.5 px-3 text-xs font-medium text-slate-700 cursor-pointer"
              >
                <span>گروه محصول</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
              </button>
            </div>

            {/* Contact/Company Group Dropdown */}
            <div className="relative">
              <button
                type="button"
                className="flex items-center gap-2 bg-slate-50 border border-slate-300 hover:border-slate-400 rounded-md py-1.5 px-3 text-xs font-medium text-slate-700 cursor-pointer"
              >
                <span>همه گروه‌های شخص/شرکت</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
              </button>
            </div>

            {/* Extra Fields Button */}
            <button
              type="button"
              className="flex items-center gap-1.5 bg-slate-50 border border-slate-300 hover:border-slate-400 rounded-md py-1.5 px-3 text-xs font-medium text-slate-700 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
              <span>فیلدهای اضافی</span>
            </button>

            {/* Reset Filter Button */}
            {(searchTerm || selectedPipelineFilter !== 'all' || statusFilter !== 'all') && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="flex items-center gap-1 text-red-600 hover:text-red-700 bg-red-50 hover:bg-red-100/80 border border-red-200 rounded-md py-1.5 px-3 text-xs font-semibold cursor-pointer transition-colors mr-auto"
              >
                <RotateCcw className="w-3 h-3" />
                <span>حذف فیلتر</span>
              </button>
            )}
          </div>
        </div>

        {/* Metric Summary Bar (Image 1: Grey bar with stat dividers) */}
        <div className="bg-[#e9edf2] border border-slate-300 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between text-xs text-slate-700 shadow-2xs">
          <div className="flex items-center gap-4 flex-wrap">
            <div className="flex items-center gap-1 font-bold text-slate-800">
              <Filter className="w-3.5 h-3.5 text-slate-600" />
              <span>فیلتر</span>
            </div>

            <div className="h-4 w-px bg-slate-300 hidden sm:block" />

            {/* 3 معامله جاری (0) */}
            <button
              onClick={() => setStatusFilter(statusFilter === 'pending' ? 'all' : 'pending')}
              className={`hover:text-teal-800 cursor-pointer transition-colors ${
                statusFilter === 'pending' ? 'font-bold text-teal-800 underline underline-offset-4' : ''
              }`}
            >
              <span>{toPersianDigits(activeDeals.length)} معامله جاری</span>{' '}
              <span className="text-slate-500">({activeVolume > 0 ? toPersianDigits(formatIRR(activeVolume)) : 'در انتظار سپیدار'})</span>
            </button>

            <div className="h-4 w-px bg-slate-300 hidden sm:block" />

            {/* 0 معامله ناموفق (0) */}
            <button
              onClick={() => setStatusFilter(statusFilter === 'lost' ? 'all' : 'lost')}
              className={`hover:text-red-800 cursor-pointer transition-colors ${
                statusFilter === 'lost' ? 'font-bold text-red-800 underline underline-offset-4' : ''
              }`}
            >
              <span>{toPersianDigits(lostDeals.length)} معامله ناموفق</span>{' '}
              <span className="text-slate-500">({lostVolume > 0 ? toPersianDigits(formatIRR(lostVolume)) : '—'})</span>
            </button>

            <div className="h-4 w-px bg-slate-300 hidden sm:block" />

            {/* 1 معامله موفق (187,500,000) */}
            <button
              onClick={() => setStatusFilter(statusFilter === 'won' ? 'all' : 'won')}
              className={`hover:text-emerald-800 cursor-pointer transition-colors ${
                statusFilter === 'won' ? 'font-bold text-emerald-800 underline underline-offset-4' : ''
              }`}
            >
              <span className="text-emerald-700 font-bold">{toPersianDigits(wonDeals.length)} معامله موفق</span>{' '}
              <span className="text-emerald-800 font-medium">({wonVolume > 0 ? toPersianDigits(formatIRR(wonVolume)) : 'در انتظار سپیدار'})</span>
            </button>

            <div className="h-4 w-px bg-slate-300 hidden sm:block" />

            {/* 4 تعداد کل */}
            <button
              onClick={() => setStatusFilter('all')}
              className={`hover:text-slate-900 cursor-pointer transition-colors ${
                statusFilter === 'all' ? 'font-bold text-slate-900' : ''
              }`}
            >
              <span>{toPersianDigits(totalCount)} تعداد کل</span>{' '}
              <span className="text-slate-500">({totalVolume > 0 ? toPersianDigits(formatIRR(totalVolume)) : 'در انتظار سپیدار'})</span>
            </button>
          </div>
        </div>

        {/* Action Row: [افزودن معامله], [فیلتر معاملات], Pagination, New List link */}
        <div className="flex items-center justify-between flex-wrap gap-2 pt-1 pb-1">
          <div className="flex items-center gap-2">
            <button
              onClick={onOpenAddDeal}
              className="flex items-center gap-1.5 bg-[#0da574] hover:bg-[#0b8a61] text-white px-3.5 py-1.5 rounded-md text-xs font-bold transition-all shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>افزودن معامله</span>
            </button>

            <button
              onClick={() => setStatusFilter(statusFilter === 'all' ? 'pending' : 'all')}
              className="flex items-center gap-1.5 bg-white border border-slate-300 hover:border-slate-400 text-slate-700 px-3 py-1.5 rounded-md text-xs font-medium transition-colors shadow-2xs cursor-pointer"
            >
              <Filter className="w-3.5 h-3.5 text-slate-500" />
              <span>فیلتر معاملات</span>
            </button>
          </div>

          <div className="flex items-center gap-4 text-xs text-slate-500">
            <span className="hover:text-teal-700 cursor-pointer text-slate-600 underline underline-offset-2">
              رفتن به لیست جدید
            </span>

            <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-md px-2.5 py-1 text-xs">
              <span className="font-mono text-slate-700">{toPersianDigits('1 از 1')}</span>
              <ArrowUpDown className="w-3 h-3 text-slate-400 cursor-pointer hover:text-slate-600" />
            </div>
          </div>
        </div>

        {/* Deal Cards List (Directly replicating Image 1) */}
        <div className="space-y-2.5">
          {filteredDeals.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-slate-400 text-xs">
              هیچ معامله‌ای با فیلترهای انتخابی یافت نشد.
            </div>
          ) : (
            filteredDeals.map((deal) => {
              const isWon = deal.status === 'Won' || deal.amount > 0;
              const isChatExpanded = expandedChatDealId === deal.id;
              const hasActivities = deal.activities && deal.activities.length > 0;

              return (
                <div
                  key={deal.id}
                  onClick={() => onDealClick(deal)}
                  className="bg-white border border-slate-200 hover:border-slate-300 rounded-lg p-4 shadow-2xs transition-all hover:shadow-xs cursor-pointer group relative"
                >
                  <div className="flex items-start justify-between gap-4">
                    {/* Right side: Icon + Title + Pipeline/Stage info + Logs/Conversations */}
                    <div className="flex items-start gap-3.5 flex-1 min-w-0">
                      {/* Status Icon matching Image 1: Yellow pending ring vs Green won check */}
                      <div className="mt-0.5 shrink-0">
                        {isWon ? (
                          <div className="w-7 h-7 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shadow-2xs">
                            <CheckCircle2 className="w-5 h-5 fill-emerald-600 text-white" />
                          </div>
                        ) : (
                          <div className="w-7 h-7 rounded-full border-2 border-amber-400 flex items-center justify-center bg-amber-50/50">
                            <div className="w-2 h-2 rounded-full bg-amber-500" />
                          </div>
                        )}
                      </div>

                      {/* Content */}
                      <div className="space-y-1.5 flex-1 min-w-0">
                        {/* Title and Pipeline Stage */}
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <h3 className="font-bold text-sm text-slate-900 group-hover:text-teal-700 transition-colors">
                            {deal.title}
                          </h3>

                          {/* Pipeline & Stage Tag with Pencil matching Image 1 */}
                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              if (onOpenEditPipeline) onOpenEditPipeline();
                            }}
                            className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 bg-slate-100 hover:bg-slate-200 border border-slate-200 px-2 py-0.5 rounded transition-colors"
                          >
                            <span className="font-medium text-slate-700">
                              {deal.pipelineName || (deal.pipelineId?.includes('sms') ? 'کاریز پیامکی' : 'کاریز سایت')}
                            </span>
                            <Edit2 className="w-2.5 h-2.5 text-slate-500" />
                            <span className="text-slate-400">/</span>
                            <span className="text-slate-800 font-semibold">{deal.stageName || 'مذاکره اولیه'}</span>
                          </div>
                        </div>

                        {/* Additional info / Bot conversation (Matches Image 1 exactly!) */}
                        {deal.title.includes('حسین') && !deal.title.includes('طلبه') ? (
                          /* Deal 2: Bot Chat logs */
                          <div className="mt-2 space-y-1 text-xs text-slate-600">
                            <div className="text-[11px] font-semibold text-slate-700">
                              مرحله ربات: ثبت سفارش
                            </div>
                            <div className="text-[11px] text-slate-600">
                              نام: سید حسین
                            </div>

                            {/* Collapsible/Full Robot Chat logs */}
                            <div className="space-y-1 bg-slate-50 border border-slate-200/80 rounded-md p-2.5 mt-1 font-sans leading-relaxed text-[11px] text-slate-700">
                              <p>ربات: سلام وقت بخیر 🌱 چند روز پیش مشاوره‌ای باهم داشتیم؛ خواستم ببینم به نتیجه رسیدید؟ اگر سوالی دارید در خدمتم. برای دریافت</p>
                              <p>ربات: سلام عزیز 👋 درخواست جدید شما («معامله لبیس») ثبت شد ✅ برای مشاوره و دریافت لیست قیمت، همین‌جا در خدمتیم 🙏</p>
                              <p>ربات: سلام عزیز 👋 درخواست جدید شما («معامله حسین») ثبت شد ✅ 🖼 کاتالوگ کامل محصولات: latifan.com برای ثبت سفارش همین‌جا می‌تو</p>
                              <p className="text-slate-500">محصولات: latifan.com برای ثبت سفارش همین‌جا می‌تو</p>
                              <p>ربات: سلام 🙂 کاتالوگ ما را دیدید؟ 🖼 latifan.com برای مشاوره یا ثبت سفارش، همین‌جا در خدمتم 🙏</p>
                            </div>

                            <div className="text-[11px] text-slate-400 pt-1">
                              ایجاد شده در تاریخ {deal.createdAt || 'امروز'} توسط {deal.creator || deal.owner || 'مدیر سیستم'} با {deal.customerName}
                            </div>
                          </div>
                        ) : deal.amount > 0 ? (
                          /* Deal 3: Products Won Deal */
                          <div className="mt-1 space-y-0.5 text-xs text-slate-600">
                            <div className="text-[11px] text-slate-700">
                              محصولات: حوله یکبار مصرف فست درای-
                            </div>
                            <div className="text-[11px] text-teal-800 font-medium">
                              مرحله ربات: در انتظار تایید حسابداری
                            </div>
                            <div className="text-[11px] text-slate-400 pt-0.5">
                              ایجاد شده در تاریخ {deal.createdAt || 'امروز'} توسط {deal.creator || deal.owner || 'مدیر سیستم'} با {deal.customerName}
                            </div>
                          </div>
                        ) : (
                          /* Deal 1: Basic Site Deal */
                          <div className="mt-1 space-y-0.5 text-xs text-slate-500">
                            <div className="text-[11px] text-slate-500">
                              ایجاد شده در تاریخ یک‌شنبه ۲۲ شهریور ۱۴۰۵، ساعت ۱۰:۴۳
                            </div>
                            <div className="text-[11px] text-slate-600">
                              توسط {deal.creator || deal.owner || 'مدیر سیستم'} با {deal.customerName}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Left side: Price & Action */}
                    <div className="text-left shrink-0 self-center">
                      <div
                        className={`text-sm sm:text-base font-extrabold font-mono ${
                          isWon ? 'text-emerald-600' : 'text-slate-700'
                        }`}
                      >
                        {deal.amount > 0 ? formatIRR(deal.amount) : 'مبلغ پس از دریافت از سپیدار'}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
