import { useState, useEffect } from 'react';
import {
  Activity,
  BarChart2,
  Target,
  ArrowRight
} from 'lucide-react';
import { Deal, Pipeline, Stage } from '../types';
import IndicatorDashboardView from './IndicatorDashboardView';
import AnalyticsReportsView from './AnalyticsReportsView';
import GoalsView from './GoalsView';

export type AnalyticsSubTab = 'dashboard' | 'reports' | 'goals';

interface AnalyticsViewProps {
  deals: Deal[];
  pipelines: Pipeline[];
  stages: Stage[];
  initialSubTab?: AnalyticsSubTab;
  salesGoals?: any[];
  commissionRules?: any[];
  commissionRecords?: any[];
  staffUsers?: any[];
  activities?: any[];
  onRefreshBootstrap?: () => Promise<void>;
  onBackToDeals?: () => void;
  onOpenDeal?: (deal: Deal) => void;
}

export default function AnalyticsView({
  deals,
  pipelines,
  stages,
  initialSubTab = 'dashboard',
  salesGoals = [],
  commissionRules = [],
  commissionRecords = [],
  staffUsers = [],
  activities = [],
  onRefreshBootstrap,
  onBackToDeals,
  onOpenDeal,
}: AnalyticsViewProps) {
  const [activeSubTab, setActiveSubTab] = useState<AnalyticsSubTab>(initialSubTab);

  useEffect(() => {
    if (initialSubTab) {
      setActiveSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  return (
    <div className="flex-1 flex flex-col bg-[#f8fafc] text-right font-sans select-none" dir="rtl">
      {/* Sub-navigation bar for تحلیل (3 زیرمجموعه: نشانگر، گزارشات، هدف‌گذاری) */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-2 flex items-center justify-between sticky top-0 z-20 shadow-2xs">
        <div className="flex items-center gap-1 sm:gap-2">
          {/* 1. نشانگر */}
          <button
            type="button"
            onClick={() => setActiveSubTab('dashboard')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              activeSubTab === 'dashboard'
                ? 'bg-teal-50 text-[#009688] border border-teal-200/80 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <Activity className="w-4 h-4 text-[#009688]" />
            <span>نشانگر</span>
          </button>

          {/* 2. گزارشات */}
          <button
            type="button"
            onClick={() => setActiveSubTab('reports')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              activeSubTab === 'reports'
                ? 'bg-teal-50 text-[#009688] border border-teal-200/80 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <BarChart2 className="w-4 h-4 text-[#009688]" />
            <span>گزارشات</span>
          </button>

          {/* 3. هدف‌گذاری */}
          <button
            type="button"
            onClick={() => setActiveSubTab('goals')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              activeSubTab === 'goals'
                ? 'bg-teal-50 text-[#009688] border border-teal-200/80 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <Target className="w-4 h-4 text-[#009688]" />
            <span>اهداف و پورسانت</span>
          </button>
        </div>

        {onBackToDeals && (
          <button
            type="button"
            onClick={onBackToDeals}
            className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1 transition-colors"
          >
            <span>بازگشت به کاریز</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Main Sub-view Content */}
      <div className="flex-1">
        {activeSubTab === 'dashboard' && (
          <IndicatorDashboardView
            deals={deals}
            pipelines={pipelines}
            stages={stages}
            staffUsers={staffUsers}
            activities={activities}
            onOpenDeal={onOpenDeal}
          />
        )}

        {activeSubTab === 'reports' && (
          <AnalyticsReportsView
            deals={deals}
            pipelines={pipelines}
            stages={stages}
            staffUsers={staffUsers}
            activities={activities}
            onBackToDeals={onBackToDeals}
            onOpenDeal={onOpenDeal}
          />
        )}

        {activeSubTab === 'goals' && (
          <GoalsView
            deals={deals}
            salesGoals={salesGoals}
            commissionRules={commissionRules}
            commissionRecords={commissionRecords}
            staffUsers={staffUsers}
            onRefreshBootstrap={onRefreshBootstrap}
          />
        )}
      </div>
    </div>
  );
}
