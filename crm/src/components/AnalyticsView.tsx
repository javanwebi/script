import { useState, useEffect } from 'react';
import {
  Activity,
  BarChart2,
  Target,
  ArrowRight
} from 'lucide-react';
import { Deal, Pipeline, Stage, EffectiveAuthInfo } from '../types';
import { canViewModule } from '../navigation';
import IndicatorDashboardView from './IndicatorDashboardView';
import AnalyticsReportsView from './AnalyticsReportsView';
import GoalsView from './GoalsView';

export type AnalyticsSubTab = 'dashboard' | 'reports' | 'goals';

interface AnalyticsViewProps {
  deals: Deal[];
  pipelines: Pipeline[];
  stages: Stage[];
  initialSubTab?: AnalyticsSubTab;
  effectiveAuth?: EffectiveAuthInfo;
  onNavigate?: (route:string)=>void;
  salesGoals?: any[];
  commissionRules?: any[];
  commissionRecords?: any[];
  staffUsers?: any[];
  activities?: any[];
  orders?: any[];
  returns?: any[];
  shipments?: any[];
  onRefreshBootstrap?: () => Promise<void>;
  onBackToDeals?: () => void;
  onOpenDeal?: (deal: Deal) => void;
}

export default function AnalyticsView({
  deals,
  pipelines,
  stages,
  initialSubTab = 'dashboard',
  effectiveAuth,onNavigate,
  salesGoals = [],
  commissionRules = [],
  commissionRecords = [],
  staffUsers = [],
  activities = [],
  orders = [],
  returns = [],
  shipments = [],
  onRefreshBootstrap,
  onBackToDeals,
  onOpenDeal,
}: AnalyticsViewProps) {
  const [localSubTab,setActiveSubTab] = useState<AnalyticsSubTab>(initialSubTab);
  const activeSubTab=onNavigate?initialSubTab:localSubTab;
  const selectTab=(tab:AnalyticsSubTab)=>onNavigate?onNavigate('analytics-'+tab):setActiveSubTab(tab);

  useEffect(() => {
    if (initialSubTab) {
      setActiveSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  return (
    <div className="flex-1 flex flex-col bg-[#F6F6F7] text-right font-sans select-none" dir="rtl">
      <nav className="crm-tabs px-4" aria-label="بخش‌های تحلیل">
        {([{id:'dashboard',label:'شاخص‌های عملکرد',module:'reports',icon:Activity},{id:'reports',label:'گزارش فروش',module:'reports',icon:BarChart2},{id:'goals',label:'اهداف و پورسانت',module:'goals',icon:Target}] as const).filter(t=>canViewModule(effectiveAuth,t.module)).map(t=><button key={t.id} type="button" aria-current={activeSubTab===t.id?'page':undefined} onClick={()=>selectTab(t.id)}><t.icon className="w-4 h-4"/>{t.label}</button>)}
      </nav>
      {/* Main Sub-view Content */}
      <div className="flex-1">
        {activeSubTab === 'dashboard' && canViewModule(effectiveAuth,'reports') && (
          <IndicatorDashboardView
            deals={deals}
            pipelines={pipelines}
            stages={stages}
            staffUsers={staffUsers}
            activities={activities}
            onOpenDeal={onOpenDeal}
          />
        )}

        {activeSubTab === 'reports' && canViewModule(effectiveAuth,'reports') && (
          <AnalyticsReportsView
            deals={deals}
            pipelines={pipelines}
            stages={stages}
            staffUsers={staffUsers}
            activities={activities}
            orders={orders}
            returns={returns}
            shipments={shipments}
            onBackToDeals={onBackToDeals}
            onOpenDeal={onOpenDeal}
          />
        )}

        {activeSubTab === 'goals' && canViewModule(effectiveAuth,'goals') && (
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
