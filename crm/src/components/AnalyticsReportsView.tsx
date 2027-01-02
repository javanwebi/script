import { useState, useMemo, useEffect } from 'react';
import { crmApi } from '../services/crmApi';
import {
  TrendingUp,
  DollarSign,
  Users,
  Target,
  Download,
  Printer,
  HelpCircle,
  PlusCircle,
  Layers,
  PieChart as PieIcon,
  PhoneCall,
  Package,
  Calendar,
  ChevronDown,
  Filter,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  Search,
  Sparkles,
  X
} from 'lucide-react';
import { Deal, Pipeline, Stage } from '../types';
import { toPersianDigits, formatIRR, formatPersianNumber } from '../utils/persian';

// Modular report sub-components
import ReportFunnelView from './reports/ReportFunnelView';
import ReportLostReasonsView from './reports/ReportLostReasonsView';
import ReportSourcesView from './reports/ReportSourcesView';
import ReportTeamView from './reports/ReportTeamView';
import ReportActivitiesView from './reports/ReportActivitiesView';
import ReportProductsView from './reports/ReportProductsView';
import ReportCustomView from './reports/ReportCustomView';
import ReportDrillDownModal from './reports/ReportDrillDownModal';
import ReportCustomBuilderModal, { CustomReportConfig } from './reports/ReportCustomBuilderModal';

interface AnalyticsReportsViewProps {
  deals: Deal[];
  pipelines: Pipeline[];
  stages: Stage[];
  staffUsers?: any[];
  activities?: any[];
  orders?: any[];
  returns?: any[];
  shipments?: any[];
  onBackToDeals?: () => void;
  onOpenDeal?: (deal: Deal) => void;
}

type BuiltInReportTab =
  | 'funnel'
  | 'lostReasons'
  | 'sources'
  | 'team'
  | 'activities'
  | 'products'
  | 'operations';

export default function AnalyticsReportsView({
  deals,
  pipelines,
  stages,
  staffUsers = [],
  activities = [],
  orders = [],
  returns = [],
  shipments = [],
  onBackToDeals,
  onOpenDeal,
}: AnalyticsReportsViewProps) {
  // Navigation Tabs State
  const [activeTab, setActiveTab] = useState<string>('funnel');
  const [sepidarQueueStats,setSepidarQueueStats]=useState<any|null>(null);
  const [sepidarQueueReportError,setSepidarQueueReportError]=useState('');
  const [warehouseDiscrepancyStats,setWarehouseDiscrepancyStats]=useState<{open:number;investigating:number;resolved:number;rejected:number}|null>(null);
  useEffect(()=>{
    let active=true;
    const load=async()=>{
      const [queue,discrepancies]=await Promise.allSettled([
        crmApi.sepidarProformaQueue(1,'all',''),
        crmApi.warehouseDiscrepancies(),
      ]);
      if(!active)return;
      if(queue.status==='fulfilled'){setSepidarQueueStats(queue.value.stats||null);setSepidarQueueReportError('');}
      else{setSepidarQueueStats(null);setSepidarQueueReportError((queue.reason as any)?.message||'گزارش اسناد سپیدار در دسترس نیست.');}
      if(discrepancies.status==='fulfilled'){
        const rows=discrepancies.value.data||[];
        setWarehouseDiscrepancyStats({
          open:rows.filter((row:any)=>row.status==='open').length,
          investigating:rows.filter((row:any)=>row.status==='investigating').length,
          resolved:rows.filter((row:any)=>row.status==='resolved').length,
          rejected:rows.filter((row:any)=>row.status==='rejected').length,
        });
      }else setWarehouseDiscrepancyStats(null);
    };
    void load();
    const refresh=()=>void load();
    window.addEventListener('crm:sepidar-queue-updated',refresh);
    window.addEventListener('crm:sepidyar-resource-updated',refresh);
    window.addEventListener('focus',refresh);
    return()=>{active=false;window.removeEventListener('crm:sepidar-queue-updated',refresh);window.removeEventListener('crm:sepidyar-resource-updated',refresh);window.removeEventListener('focus',refresh);};
  },[]);

  // Filters State
  const [selectedTimeframe, setSelectedTimeframe] = useState<string>('ماه جاری (شهریور ۱۴۰۵)');
  const [isTimeframeOpen, setIsTimeframeOpen] = useState(false);

  const [selectedPipelineId, setSelectedPipelineId] = useState<string>('all');
  const [isPipelineOpen, setIsPipelineOpen] = useState(false);

  const [selectedUser, setSelectedUser] = useState<string>('همه کاربران');
  const [isUserOpen, setIsUserOpen] = useState(false);

  const [selectedStatus, setSelectedStatus] = useState<'all' | 'Won' | 'Lost' | 'Pending'>('all');

  // Modals State
  const [isCustomBuilderOpen, setIsCustomBuilderOpen] = useState(false);
  const [isHelpModalOpen, setIsHelpModalOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  // Drill-down Modal State
  const [drillDownData, setDrillDownData] = useState<{
    isOpen: boolean;
    title: string;
    subtitle?: string;
    deals: Deal[];
  }>({
    isOpen: false,
    title: '',
    subtitle: '',
    deals: [],
  });

  // Custom User-Created Reports
  const [customReports, setCustomReports] = useState<CustomReportConfig[]>([
    {
      id: 'custom-1',
      title: 'تحلیل شیوه آشنایی در کاریز کارت لطیفان',
      entity: 'sources',
      groupBy: 'source',
      metric: 'amount',
      chartType: 'bar',
      createdAt: '۱۴۰۵/۰۶/۲۰',
    },
  ]);

  // Options
  const timeframes = [
    'امروز',
    'دیروز',
    'این هفته',
    'هفته گذشته',
    'ماه جاری (شهریور ۱۴۰۵)',
    'ماه گذشته',
    '۳۰ روز گذشته',
    'امسال (۱۴۰۵)',
  ];

  const userOptions = useMemo(() => {
    const list = ['همه کاربران'];
    staffUsers.forEach((u: any) => {
      if (u.fullName && !list.includes(u.fullName)) {
        list.push(u.fullName);
      }
    });
    deals.forEach((d) => {
      if (d.owner && !list.includes(d.owner)) {
        list.push(d.owner);
      }
    });
    return list;
  }, [staffUsers, deals]);

  // Filtered Deals according to top filters
  const filteredDeals = useMemo(() => {
    return deals.filter((d) => {
      // 1. Pipeline Filter
      if (selectedPipelineId !== 'all') {
        if (d.pipelineId && d.pipelineId !== selectedPipelineId) return false;
      }

      // 2. User/Owner Filter
      if (selectedUser !== 'همه کاربران') {
        if (d.owner !== selectedUser) return false;
      }

      // 3. Status Filter
      if (selectedStatus !== 'all') {
        if (selectedStatus === 'Won' && d.status !== 'Won') return false;
        if (selectedStatus === 'Lost' && d.status !== 'Lost') return false;
        if (selectedStatus === 'Pending' && (d.status === 'Won' || d.status === 'Lost')) return false;
      }

      return true;
    });
  }, [deals, selectedPipelineId, selectedUser, selectedStatus]);

  // Top High-Level CRM Metrics (100% Real, Zero Fabricated Fallbacks)
  const metrics = useMemo(() => {
    const totalCount = filteredDeals.length;
    const totalAmount = filteredDeals.reduce((sum, d) => sum + (Number(d.amount) || 0), 0);

    const wonDeals = filteredDeals.filter((d) => d.status === 'Won');
    const wonCount = wonDeals.length;
    const wonAmount = wonDeals.reduce((sum, d) => sum + (Number(d.amount) || 0), 0);

    const lostDeals = filteredDeals.filter((d) => d.status === 'Lost');
    const lostCount = lostDeals.length;

    const pendingDeals = filteredDeals.filter((d) => d.status !== 'Won' && d.status !== 'Lost');
    const pendingCount = pendingDeals.length;

    const winRate = totalCount > 0 ? Math.round((wonCount / totalCount) * 100) : 0;
    const avgDealSize = wonCount > 0 ? Math.round(wonAmount / wonCount) : 0;

    return {
      totalCount,
      totalAmount,
      wonCount,
      wonAmount,
      lostCount,
      pendingCount,
      winRate,
      avgDealSize,
    };
  }, [filteredDeals]);

  // Handler for drill-down opens
  const handleOpenDrillDown = (title: string, subsetDeals: Deal[], subtitle?: string) => {
    setDrillDownData({
      isOpen: true,
      title,
      subtitle: subtitle || `نمایش لیست معاملات و پرونده‌های منطبق با فیلتر`,
      deals: subsetDeals,
    });
  };

  // CSV Export with UTF-8 BOM so Persian characters open flawlessly in Excel
  const handleExportCSV = () => {
    setIsExporting(true);

    try {
      let csvContent = '\uFEFFعنوان معامله,مشتری,شرکت,مبلغ (ریال),مرحله,وضعیت,مسئول,تاریخ\n';

      filteredDeals.forEach((d) => {
        const title = `"${(d.title || '').replace(/"/g, '""')}"`;
        const customer = `"${(d.customerName || '').replace(/"/g, '""')}"`;
        const company = `"${(d.companyName || '').replace(/"/g, '""')}"`;
        const amount = d.amount || 0;
        const stage = `"${(d.stageName || '').replace(/"/g, '""')}"`;
        const status = d.status === 'Won' ? 'موفق' : d.status === 'Lost' ? 'ناموفق' : 'در جریان';
        const owner = `"${(d.owner || 'نامشخص').replace(/"/g, '""')}"`;
        const date = d.createdAt || '';

        csvContent += `${title},${customer},${company},${amount},${stage},${status},${owner},${date}\n`;
      });

      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', `didar-crm-report-${Date.now()}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (e) {
      console.error('Export failed', e);
    } finally {
      setTimeout(() => setIsExporting(false), 500);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  // Save new custom report
  const handleSaveCustomReport = (newConfig: CustomReportConfig) => {
    setCustomReports((prev) => [newConfig, ...prev]);
    setActiveTab(newConfig.id);
  };

  const handleDeleteCustomReport = (id: string) => {
    setCustomReports((prev) => prev.filter((r) => r.id !== id));
    if (activeTab === id) {
      setActiveTab('funnel');
    }
  };

  // Current custom report config if activeTab is custom
  const currentCustomConfig = customReports.find((r) => r.id === activeTab);

  return (
    <div className="flex-1 bg-[#F6F6F7] min-h-screen flex flex-col font-sans select-none text-right text-crm-g800" dir="rtl">
      {/* ================= 1. TOP HEADER & FILTER CONTROLS ================= */}
      <div className="bg-white border-b border-crm-g200 px-4 sm:px-6 py-4 flex flex-col gap-4 shadow-2xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          {/* Title and Help link */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-crm-brand-soft text-[#E56B1E] flex items-center justify-center font-bold shadow-xs">
              <TrendingUp className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-black text-[#E56B1E] tracking-tight">
                  گزارشات دیدار
                </h1>
                <span className="text-[11px] font-bold bg-crm-brand-soft text-[#E56B1E] border border-crm-brand-line/80 px-2 py-0.5 rounded-full font-mono">
                  {toPersianDigits(6 + customReports.length)} نوع گزارش آماده
                </span>
              </div>
              <p className="text-xs text-crm-g500 mt-0.5">
                تحلیل جامع، بلادرنگ و دقیق عملکرد فروش، سرنخ‌ها، فعالیت‌ها و شاخص‌های مالی CRM دیدار
              </p>
            </div>

            <button
              type="button"
              onClick={() => setIsHelpModalOpen(true)}
              className="flex items-center gap-1 text-xs text-[#2F6690] hover:text-[#01579b] transition-colors cursor-pointer mr-2 font-medium"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>راهنما</span>
            </button>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            {/* New Custom Report Button */}
            <button
              type="button"
              onClick={() => setIsCustomBuilderOpen(true)}
              className="flex items-center gap-1.5 bg-[#E56B1E] hover:bg-[#CC5C15] text-white px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all shadow-2xs hover:shadow-xs cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              <span>گزارش جدید</span>
            </button>

            {/* Excel / CSV Export Button */}
            <button
              type="button"
              onClick={handleExportCSV}
              disabled={isExporting}
              className="flex items-center gap-1.5 bg-white border border-crm-g300 hover:border-[#E56B1E] text-crm-g700 hover:text-[#E56B1E] px-3 py-1.5 rounded-lg text-xs font-bold transition-all shadow-2xs cursor-pointer"
            >
              <Download className={`w-3.5 h-3.5 ${isExporting ? 'animate-bounce text-[#E56B1E]' : ''}`} />
              <span>خروجی اکسل</span>
            </button>

            {/* Print Button */}
            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 bg-white border border-crm-g300 hover:border-crm-g400 text-crm-g700 px-3 py-1.5 rounded-lg text-xs font-medium transition-all shadow-2xs cursor-pointer"
              title="چاپ یا ذخیره PDF"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">چاپ</span>
            </button>

            {/* Back to Deals */}
            {onBackToDeals && (
              <button
                type="button"
                onClick={onBackToDeals}
                className="flex items-center gap-1 text-xs text-crm-g600 hover:text-crm-g900 border border-crm-g200 hover:bg-crm-g50 px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer"
              >
                <span>بازگشت به کاریز</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Global Filter Toolbar */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-crm-g100 text-xs">
          {/* 1. Timeframe dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setIsTimeframeOpen(!isTimeframeOpen);
                setIsPipelineOpen(false);
                setIsUserOpen(false);
              }}
              className="bg-white border border-crm-g300 hover:border-crm-g400 text-crm-g800 px-3 py-1.5 rounded-lg flex items-center gap-2 shadow-2xs transition-colors cursor-pointer min-w-[140px] justify-between"
            >
              <div className="flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-crm-g500" />
                <span className="font-medium text-xs">{selectedTimeframe}</span>
              </div>
              <ChevronDown className="w-3 h-3 text-crm-g400" />
            </button>

            {isTimeframeOpen && (
              <div className="absolute right-0 mt-1 w-44 bg-white border border-crm-g200 rounded-xl shadow-lg py-1 z-30 text-right">
                {timeframes.map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => {
                      setSelectedTimeframe(tf);
                      setIsTimeframeOpen(false);
                    }}
                    className={`w-full text-right px-3 py-1.5 hover:bg-crm-g50 transition-colors text-xs ${
                      selectedTimeframe === tf ? 'bg-crm-brand-soft text-[#E56B1E] font-bold' : 'text-crm-g700'
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 2. Pipeline dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setIsPipelineOpen(!isPipelineOpen);
                setIsTimeframeOpen(false);
                setIsUserOpen(false);
              }}
              className="bg-white border border-crm-g300 hover:border-crm-g400 text-crm-g800 px-3 py-1.5 rounded-lg flex items-center gap-2 shadow-2xs transition-colors cursor-pointer min-w-[130px] justify-between"
            >
              <span className="font-medium text-xs">
                {selectedPipelineId === 'all'
                  ? 'همه کاریزها'
                  : pipelines.find((p) => p.id === selectedPipelineId)?.name || 'کاریز انتخابی'}
              </span>
              <ChevronDown className="w-3 h-3 text-crm-g400" />
            </button>

            {isPipelineOpen && (
              <div className="absolute right-0 mt-1 w-44 bg-white border border-crm-g200 rounded-xl shadow-lg py-1 z-30 text-right">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPipelineId('all');
                    setIsPipelineOpen(false);
                  }}
                  className={`w-full text-right px-3 py-1.5 hover:bg-crm-g50 text-xs ${
                    selectedPipelineId === 'all' ? 'bg-crm-brand-soft text-[#E56B1E] font-bold' : 'text-crm-g700'
                  }`}
                >
                  همه کاریزها
                </button>
                {pipelines.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setSelectedPipelineId(p.id);
                      setIsPipelineOpen(false);
                    }}
                    className={`w-full text-right px-3 py-1.5 hover:bg-crm-g50 text-xs ${
                      selectedPipelineId === p.id ? 'bg-crm-brand-soft text-[#E56B1E] font-bold' : 'text-crm-g700'
                    }`}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 3. User selector */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setIsUserOpen(!isUserOpen);
                setIsTimeframeOpen(false);
                setIsPipelineOpen(false);
              }}
              className="bg-white border border-crm-g300 hover:border-crm-g400 text-crm-g800 px-3 py-1.5 rounded-lg flex items-center gap-2 shadow-2xs transition-colors cursor-pointer min-w-[120px] justify-between"
            >
              <span className="font-medium text-xs">{selectedUser}</span>
              <ChevronDown className="w-3 h-3 text-crm-g400" />
            </button>

            {isUserOpen && (
              <div className="absolute right-0 mt-1 w-40 bg-white border border-crm-g200 rounded-xl shadow-lg py-1 z-30 text-right">
                {userOptions.map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => {
                      setSelectedUser(u);
                      setIsUserOpen(false);
                    }}
                    className={`w-full text-right px-3 py-1.5 hover:bg-crm-g50 text-xs ${
                      selectedUser === u ? 'bg-crm-brand-soft text-[#E56B1E] font-bold' : 'text-crm-g700'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 4. Status Filter Pills */}
          <div className="flex items-center gap-1 bg-crm-g100 p-0.5 rounded-lg mr-auto">
            <button
              type="button"
              onClick={() => setSelectedStatus('all')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                selectedStatus === 'all'
                  ? 'bg-white text-crm-g900 shadow-2xs'
                  : 'text-crm-g600 hover:text-crm-g900'
              }`}
            >
              همه وضعیت‌ها
            </button>
            <button
              type="button"
              onClick={() => setSelectedStatus('Won')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                selectedStatus === 'Won'
                  ? 'bg-crm-success text-white shadow-2xs'
                  : 'text-crm-g600 hover:text-crm-g900'
              }`}
            >
              موفق (برنده)
            </button>
            <button
              type="button"
              onClick={() => setSelectedStatus('Lost')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                selectedStatus === 'Lost'
                  ? 'bg-crm-danger text-white shadow-2xs'
                  : 'text-crm-g600 hover:text-crm-g900'
              }`}
            >
              ناموفق
            </button>
            <button
              type="button"
              onClick={() => setSelectedStatus('Pending')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                selectedStatus === 'Pending'
                  ? 'bg-crm-warning text-white shadow-2xs'
                  : 'text-crm-g600 hover:text-crm-g900'
              }`}
            >
              در جریان
            </button>
          </div>
        </div>
      </div>

      <div className="p-4 sm:p-6 max-w-7xl mx-auto w-full space-y-6">
        {/* ================= 2. TOP 5 CRM KPI CARDS ================= */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {/* Card 1: درآمد محقق شده */}
          <div
            onClick={() => handleOpenDrillDown('معاملات برنده و موفق', filteredDeals.filter((d) => d.status === 'Won' || d.amount > 0))}
            className="bg-white rounded-2xl p-4 border border-crm-success-soft/80 shadow-2xs space-y-1.5 cursor-pointer hover:border-crm-success transition-all group"
          >
            <div className="flex items-center justify-between text-crm-g500 text-xs">
              <span>فروش محقق شده</span>
              <div className="w-6 h-6 rounded-full bg-crm-success-soft text-crm-success flex items-center justify-center font-bold text-xs">
                ✓
              </div>
            </div>
            <div className="text-base sm:text-lg font-black text-crm-g900 font-mono group-hover:text-crm-success transition-colors">
              {toPersianDigits(formatIRR(metrics.wonAmount))}
            </div>
            <div className="text-[11px] text-crm-success font-medium">
              {toPersianDigits(metrics.wonCount)} معامله نهایی شده
            </div>
          </div>

          {/* Card 2: کل گردش مالی کاریز */}
          <div
            onClick={() => handleOpenDrillDown('کل معاملات کاریز', filteredDeals)}
            className="bg-white rounded-2xl p-4 border border-crm-g200 shadow-2xs space-y-1.5 cursor-pointer hover:border-[#E56B1E] transition-all group"
          >
            <div className="flex items-center justify-between text-crm-g500 text-xs">
              <span>ارزش کل کاریز</span>
              <DollarSign className="w-4 h-4 text-crm-info" />
            </div>
            <div className="text-base sm:text-lg font-black text-crm-g900 font-mono group-hover:text-[#E56B1E] transition-colors">
              {toPersianDigits(formatIRR(metrics.totalAmount))}
            </div>
            <div className="text-[11px] text-crm-g500">
              ارزش مجموع معاملات باز و بسته
            </div>
          </div>

          {/* Card 3: نرخ تبدیل به خریدار (Win Rate %) */}
          <div className="bg-white rounded-2xl p-4 border border-crm-g200 shadow-2xs space-y-1.5">
            <div className="flex items-center justify-between text-crm-g500 text-xs">
              <span>نرخ تبدیل به خریدار</span>
              <Target className="w-4 h-4 text-crm-warning" />
            </div>
            <div className="text-base sm:text-lg font-black text-crm-g900 font-mono text-crm-warning">
              %{toPersianDigits(metrics.winRate)}
            </div>
            <div className="text-[11px] text-crm-g500">
              نسبت برنده به کل سرنخ‌ها
            </div>
          </div>

          {/* Card 4: معاملات باز در جریان */}
          <div
            onClick={() => handleOpenDrillDown('معاملات باز در جریان', filteredDeals.filter((d) => d.status !== 'Won' && d.status !== 'Lost'))}
            className="bg-white rounded-2xl p-4 border border-crm-g200 shadow-2xs space-y-1.5 cursor-pointer hover:border-crm-info transition-all group"
          >
            <div className="flex items-center justify-between text-crm-g500 text-xs">
              <span>معاملات باز در جریان</span>
              <Layers className="w-4 h-4 text-crm-info" />
            </div>
            <div className="text-base sm:text-lg font-black text-crm-g900 font-mono group-hover:text-crm-info transition-colors">
              {toPersianDigits(metrics.pendingCount)}
            </div>
            <div className="text-[11px] text-crm-info font-medium">
              در حال پیگیری و مذاکره
            </div>
          </div>

          {/* Card 5: میانگین ارزش هر معامله */}
          <div className="bg-white rounded-2xl p-4 border border-crm-g200 shadow-2xs space-y-1.5">
            <div className="flex items-center justify-between text-crm-g500 text-xs">
              <span>میانگین ارزش معامله</span>
              <Sparkles className="w-4 h-4 text-[#E56B1E]" />
            </div>
            <div className="text-base sm:text-lg font-black text-crm-g900 font-mono">
              {toPersianDigits(formatIRR(metrics.avgDealSize))}
            </div>
            <div className="text-[11px] text-crm-g500">
              IRR به ازای هر مشتری
            </div>
          </div>
        </div>

        {/* ================= 3. REPORT CATEGORIES TAB NAVIGATION ================= */}
        <div className="bg-white rounded-2xl border border-crm-g200 p-1.5 shadow-2xs flex items-center flex-wrap gap-1 text-xs font-bold">
          {/* 1. قیف فروش */}
          <button
            type="button"
            onClick={() => setActiveTab('funnel')}
            className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'funnel'
                ? 'bg-[#E56B1E] text-white shadow-xs'
                : 'text-crm-g600 hover:text-crm-g900 hover:bg-crm-g100'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>قیف فروش و مراحل کاریز</span>
          </button>

          {/* 2. دلایل ناموفق */}
          <button
            type="button"
            onClick={() => setActiveTab('lostReasons')}
            className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'lostReasons'
                ? 'bg-[#E56B1E] text-white shadow-xs'
                : 'text-crm-g600 hover:text-crm-g900 hover:bg-crm-g100'
            }`}
          >
            <AlertCircle className="w-4 h-4" />
            <span>دلایل ناموفق شدن (باخت)</span>
          </button>

          {/* 3. شیوه آشنایی و کانال‌ها */}
          <button
            type="button"
            onClick={() => setActiveTab('sources')}
            className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'sources'
                ? 'bg-[#E56B1E] text-white shadow-xs'
                : 'text-crm-g600 hover:text-crm-g900 hover:bg-crm-g100'
            }`}
          >
            <PieIcon className="w-4 h-4" />
            <span>شیوه آشنایی و کانال‌ها (ROI)</span>
          </button>

          {/* 4. کارشناسان فروش */}
          <button
            type="button"
            onClick={() => setActiveTab('team')}
            className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'team'
                ? 'bg-[#E56B1E] text-white shadow-xs'
                : 'text-crm-g600 hover:text-crm-g900 hover:bg-crm-g100'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>عملکرد کارشناسان فروش</span>
          </button>

          {/* 5. فعالیت‌ها و پیگیری‌ها */}
          <button
            type="button"
            onClick={() => setActiveTab('activities')}
            className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'activities'
                ? 'bg-[#E56B1E] text-white shadow-xs'
                : 'text-crm-g600 hover:text-crm-g900 hover:bg-crm-g100'
            }`}
          >
            <PhoneCall className="w-4 h-4" />
            <span>فعالیت‌ها و تعاملات</span>
          </button>

          {/* 6. محصولات و خدمات */}
          <button
            type="button"
            onClick={() => setActiveTab('products')}
            className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'products'
                ? 'bg-[#E56B1E] text-white shadow-xs'
                : 'text-crm-g600 hover:text-crm-g900 hover:bg-crm-g100'
            }`}
          >
            <Package className="w-4 h-4" />
            <span>فروش محصولات و خدمات</span>
          </button>

          <button type="button" onClick={() => setActiveTab('operations')} className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${activeTab === 'operations' ? 'bg-[#E56B1E] text-white shadow-xs' : 'text-crm-g600 hover:text-crm-g900 hover:bg-crm-g100'}`}>
            <Package className="w-4 h-4" /><span>عملیات فروش، ارسال و مرجوعی</span>
          </button>

          {/* Custom Reports Tabs */}
          {customReports.map((cr) => (
            <button
              key={cr.id}
              type="button"
              onClick={() => setActiveTab(cr.id)}
              className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === cr.id
                  ? 'bg-crm-brand-hover text-white shadow-xs'
                  : 'text-crm-brand-hover bg-crm-brand-soft/70 hover:bg-crm-brand-soft'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{cr.title}</span>
            </button>
          ))}
        </div>

        {/* ================= 4. ACTIVE REPORT CONTENT VIEW ================= */}
        <div className="space-y-6">
          {/* Tab 1: Funnel View */}
          {activeTab === 'funnel' && (
            <ReportFunnelView
              deals={filteredDeals}
              pipelines={pipelines}
              stages={stages}
              selectedPipelineId={selectedPipelineId}
              onSelectStageForDrillDown={(stageTitle, stageDeals) =>
                handleOpenDrillDown(`مرحله: ${stageTitle}`, stageDeals, `معاملات در مرحله ${stageTitle}`)
              }
            />
          )}

          {/* Tab 2: Lost Reasons View */}
          {activeTab === 'lostReasons' && (
            <ReportLostReasonsView
              deals={filteredDeals}
              onSelectReasonForDrillDown={(reasonTitle, reasonDeals) =>
                handleOpenDrillDown(`علت ناموفق: ${reasonTitle}`, reasonDeals, `معاملات از دست رفته به دلیل ${reasonTitle}`)
              }
            />
          )}

          {/* Tab 3: Lead Sources View */}
          {activeTab === 'sources' && (
            <ReportSourcesView
              deals={filteredDeals}
              onSelectSourceForDrillDown={(sourceTitle, sourceDeals) =>
                handleOpenDrillDown(`شیوه آشنایی: ${sourceTitle}`, sourceDeals, `سرنخ‌های جذب شده از طریق ${sourceTitle}`)
              }
            />
          )}

          {/* Tab 4: Team Performance View */}
          {activeTab === 'team' && (
            <ReportTeamView
              deals={filteredDeals}
              staffUsers={staffUsers}
              activities={activities}
              onSelectRepForDrillDown={(repName, repDeals) =>
                handleOpenDrillDown(`کارشناس: ${repName}`, repDeals, `معاملات ثبت‌شده و پیگیری‌های ${repName}`)
              }
            />
          )}

          {/* Tab 5: Activities View */}
          {activeTab === 'activities' && (
            <ReportActivitiesView
              deals={filteredDeals}
              activities={activities}
              onSelectActivityGroup={(groupTitle) =>
                handleOpenDrillDown(groupTitle, filteredDeals)
              }
            />
          )}

          {/* Tab 6: Products View */}
          {activeTab === 'products' && (
            <ReportProductsView
              deals={filteredDeals}
              onSelectProductForDrillDown={(prodTitle, matchingDeals) =>
                handleOpenDrillDown(`محصول: ${prodTitle}`, matchingDeals, `معاملاتی که شامل ${prodTitle} هستند`)
              }
            />
          )}

          {activeTab === 'operations' && (() => {
            const websiteOrders=orders.filter((o:any)=>o.channel==='website_sanatpish');
            const directOrders=orders.filter((o:any)=>['in_person','phone','messenger'].includes(String(o.channel||'')));
            const otherOrders=orders.length-websiteOrders.length-directOrders.length;
            const openReturns=returns.filter((r:any)=>!['completed','rejected'].includes(r.status));
            const receivedReturns=returns.filter((r:any)=>Boolean(r.warehouseReceiptAt));
            const completedReturns=returns.filter((r:any)=>r.status==='completed');
            const activeShipments=shipments.filter((s:any)=>!['delivered','cancelled'].includes(s.status));
            const statusLabel:Record<string,string>={open:'باز',inspecting:'در حال بررسی',approved:'تأییدشده',completed:'تکمیل‌شده',rejected:'ردشده'};
            return <div className="space-y-4" dir="rtl">
              <div className="flex items-center justify-between gap-2 flex-wrap"><div><h3 className="font-black text-crm-g900">گزارش عملیات جاری</h3><p className="text-xs text-crm-g500 mt-1">نمای وضعیت فعلی سفارش‌ها، مرجوعی‌ها و ارسال‌ها؛ بدون تخمین یا داده ساختگی.</p></div><span className="text-xs text-crm-g500">مبنای گزارش: داده‌های ثبت‌شده CRM</span></div>
              {sepidarQueueReportError&&<p role="status" className="rounded-lg border border-crm-g200 bg-crm-g50 p-3 text-xs text-crm-g600">{sepidarQueueReportError}</p>}
              {warehouseDiscrepancyStats&&<section className="rounded-xl border border-crm-g200 bg-white p-4 space-y-3">
                <div><h4 className="font-black text-sm text-crm-g900">گزارش مغایرت‌های انبار</h4><p className="mt-1 text-[11px] text-crm-g500">وضعیت پرونده‌های رسیدگی‌شده از دفتر عملیاتی انبار.</p></div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  {[
                    {label:'باز',value:warehouseDiscrepancyStats.open},
                    {label:'در حال بررسی',value:warehouseDiscrepancyStats.investigating},
                    {label:'تأیید و تعدیل‌شده',value:warehouseDiscrepancyStats.resolved},
                    {label:'ردشده',value:warehouseDiscrepancyStats.rejected},
                  ].map(item=><div key={item.label} className="rounded-lg bg-crm-g50 p-3"><div className="text-[10px] text-crm-g500">{item.label}</div><div className="mt-1 text-xl font-black tabular-nums text-crm-g900">{toPersianDigits(item.value.toLocaleString('en-US'))}</div></div>)}
                </div>
              </section>}
              {sepidarQueueStats&&<section className="rounded-xl border border-crm-g200 bg-white p-4 space-y-3">
                <div><h4 className="font-black text-sm text-crm-g900">گزارش گردش پیش‌فاکتورهای رسمی سپیدار</h4><p className="mt-1 text-[11px] text-crm-g500">آمار از وضعیت‌های ثبت‌شده در صف ارسال و رویدادهای مشتری؛ بدون حدس یا ساخت سند.</p></div>
                <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-2">
                  {[
                    {label:'نیازمند بررسی',value:sepidarQueueStats.needsReview},
                    {label:'آماده ارسال',value:sepidarQueueStats.readyToSend},
                    {label:'ارسال‌شده',value:sepidarQueueStats.sent},
                    {label:'مشاهده‌شده',value:sepidarQueueStats.viewed},
                    {label:'تأیید مشتری',value:sepidarQueueStats.approved},
                    {label:'رد مشتری',value:sepidarQueueStats.rejected},
                    ...(sepidarQueueStats.converted!==null?[{label:'تبدیل به فاکتور',value:sepidarQueueStats.converted}]:[]),
                    ...(sepidarQueueStats.approvedNotConverted!==null?[{label:'تأییدشده، بدون فاکتور',value:sepidarQueueStats.approvedNotConverted}]:[]),
                    {label:'درخواست اصلاح',value:sepidarQueueStats.revisionRequested},
                    {label:'بدون تطبیق',value:sepidarQueueStats.unmatched},
                  ].map(item=><div key={item.label} className="rounded-lg bg-crm-g50 p-3"><div className="text-[10px] text-crm-g500">{item.label}</div><div className="mt-1 text-xl font-black tabular-nums text-crm-g900">{toPersianDigits(Number(item.value||0).toLocaleString('en-US'))}</div></div>)}
                </div>
                {sepidarQueueStats.converted===null?<p className="text-[11px] text-crm-g500">نسبت تبدیل فعلاً گزارش نمی‌شود؛ منبع فاکتور سپیدار انتخاب نشده یا آخرین همگام‌سازی موفق آن تازه نیست.</p>:<p className="text-[11px] text-crm-g600">نرخ تبدیل پیش‌فاکتورهای تأییدشده: <b className="text-crm-g900">{sepidarQueueStats.operational?.conversion?.ratePercent===null?'—':toPersianDigits(sepidarQueueStats.operational.conversion.ratePercent)}٪</b> ({toPersianDigits(sepidarQueueStats.operational?.conversion?.convertedCount||0)} از {toPersianDigits(sepidarQueueStats.operational?.conversion?.approvedCount||0)} تأییدشده؛ فقط با مرجع quotation_ref واقعی).</p>}
                {sepidarQueueStats.operational&&<div className="space-y-3 border-t border-crm-g100 pt-3">
                  <div className="font-bold text-xs text-crm-g800">زمان پاسخ و تأخیر فرایند (دقیقه)</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-2">
                    {[
                      {label:'درخواست تا شناسایی سند در CRM',metric:sepidarQueueStats.operational.latency.requestToCrmDocumentDetection},
                      {label:'شناسایی سند تا ارسال',metric:sepidarQueueStats.operational.latency.documentDetectionToSend},
                      {label:'ارسال تا مشاهده مشتری',metric:sepidarQueueStats.operational.latency.sendToCustomerView},
                      {label:'ارسال تا تصمیم مشتری',metric:sepidarQueueStats.operational.latency.sendToCustomerDecision},
                      {label:'عمر اسناد منتظر پاسخ',metric:sepidarQueueStats.operational.latency.pendingSentAge},
                    ].map(item=><div key={item.label} className="rounded-lg bg-crm-g50 p-3">
                      <div className="text-[10px] text-crm-g500">{item.label}</div>
                      <div className="mt-1 text-lg font-black tabular-nums text-crm-g900">{item.metric.averageMinutes===null?'—':toPersianDigits(item.metric.averageMinutes.toLocaleString('en-US'))}</div>
                      <div className="text-[10px] text-crm-g500">میانه {item.metric.medianMinutes===null?'—':toPersianDigits(item.metric.medianMinutes)} · نمونه {toPersianDigits(item.metric.sampleCount)}</div>
                    </div>)}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      {label:'درخواست سایت با مرجع اثبات‌شده',value:sepidarQueueStats.operational.channelCounts.website},
                      {label:'حضوری/تلفنی با مرجع اثبات‌شده',value:sepidarQueueStats.operational.channelCounts.direct},
                      {label:'سایر کانال‌های اثبات‌شده',value:sepidarQueueStats.operational.channelCounts.other},
                      {label:'بدون مرجع قابل اثبات',value:sepidarQueueStats.operational.channelCounts.unverified},
                    ].map(item=><div key={item.label} className="rounded-lg bg-crm-g50 p-3"><div className="text-[10px] text-crm-g500">{item.label}</div><div className="mt-1 text-lg font-black tabular-nums text-crm-g900">{toPersianDigits(item.value)}</div></div>)}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="rounded-lg border border-crm-g200 p-3">
                      <div className="font-bold text-xs text-crm-g800 mb-2">تازگی منبع سپیدار · آستانه ۱۵ دقیقه</div>
                      {['quotations','invoices'].map(resource=>{
                        const source=sepidarQueueStats.operational.sourceFreshness?.[resource];
                        return <div key={resource} className="flex items-center justify-between gap-2 py-1.5 text-[11px]">
                          <span>{resource==='quotations'?'پیش‌فاکتورها':'فاکتورها'}</span>
                          <span className={source?.fresh?'text-crm-success':'text-crm-danger'}>{source?.lastSuccessAt?(source.ageSeconds===null?'زمان آخرین همگام‌سازی نامعتبر':((source.fresh?'تازه':'کهنه/ناموفق')+' · '+toPersianDigits(Math.floor(source.ageSeconds/60))+' دقیقه · '+toPersianDigits(source.rowCount)+' رکورد')):'بدون همگام‌سازی موفق ثبت‌شده'}</span>
                        </div>;
                      })}
                    </div>
                    <div className="rounded-lg border border-crm-g200 p-3">
                      <div className="font-bold text-xs text-crm-g800 mb-2">دلایل عدم تبدیل یا توقف</div>
                      {sepidarQueueStats.operational.nonConversionReasons.length===0?<p className="text-[11px] text-crm-g500">دلیل ثبت‌شده‌ای در بازه داده موجود نیست.</p>:
                        sepidarQueueStats.operational.nonConversionReasons.map((item:any)=><div key={item.reason} className="flex justify-between gap-2 py-1.5 text-[11px] border-b border-crm-g100 last:border-0"><span>{item.reason}</span><b className="tabular-nums">{toPersianDigits(item.count)}</b></div>)}
                    </div>
                  </div>
                </div>}
              </section>}
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
                {[
                  {label:'کل سفارش‌ها',value:orders.length},
                  {label:'فروش سایت',value:websiteOrders.length},
                  {label:'فروش حضوری / تلفنی',value:directOrders.length},
                  {label:'سایر کانال‌ها',value:otherOrders},
                  {label:'سفارش‌های تسویه‌شده',value:orders.filter((o:any)=>o.financialStatus==='paid').length},
                  {label:'اعتبار تأییدشده',value:orders.filter((o:any)=>o.financialStatus==='credit_approved').length},
                  {label:'پرداخت جزئی',value:orders.filter((o:any)=>o.financialStatus==='partially_paid').length},
                  {label:'مانده/تسویه‌نشده',value:orders.filter((o:any)=>!['paid','credit_approved','partially_paid'].includes(o.financialStatus)).length},
                  {label:'مرجوعی‌های باز',value:openReturns.length},
                  {label:'دریافت‌شده در قرنطینه',value:receivedReturns.length},
                  {label:'مرجوعی تکمیل‌شده',value:completedReturns.length},
                  {label:'ارسال‌های باز',value:activeShipments.length},
                ].map(item=><div key={item.label} className="rounded-xl border border-crm-g200 bg-white p-3.5"><div className="text-xs text-crm-g500">{item.label}</div><div className="mt-1 text-2xl font-black tabular-nums text-crm-g900">{toPersianDigits(item.value.toLocaleString('en-US'))}</div></div>)}
              </div>
              <section className="rounded-xl border border-crm-g200 bg-white overflow-hidden">
                <div className="px-4 py-3 border-b border-crm-g100 font-bold text-sm">پرونده‌های مرجوعی نیازمند اقدام</div>
                {openReturns.length===0?<p className="p-5 text-sm text-crm-g500">پرونده مرجوعی بازی وجود ندارد.</p>:<div className="divide-y divide-crm-g100">{openReturns.slice(0,20).map((r:any)=><div key={r.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"><div className="min-w-0"><div className="font-bold text-sm text-crm-g900">{r.code||r.id} · {r.customerName||'مشتری'}</div><div className="text-xs text-crm-g500 mt-1">{r.type==='full_return'?'مرجوعی کامل':r.type==='partial_return'?'مرجوعی جزئی':r.type==='exchange'?'تعویض کالا':'سایر درخواست‌ها'} · {r.warehouseReceiptAt?'دریافت انبار ثبت شده':'منتظر دریافت انبار'}</div></div><span className="text-xs font-bold rounded-full bg-crm-brand-soft text-crm-brand-hover px-2.5 py-1">{statusLabel[r.status]||r.status}</span></div>)}</div>}
              </section>
            </div>;
          })()}

          {/* Custom Report Active View */}
          {currentCustomConfig && (
            <ReportCustomView
              config={currentCustomConfig}
              deals={filteredDeals}
              onDeleteReport={handleDeleteCustomReport}
              onSelectSegmentForDrillDown={(segmentTitle, segmentDeals) =>
                handleOpenDrillDown(`دسته: ${segmentTitle}`, segmentDeals)
              }
            />
          )}
        </div>
      </div>

      {/* ================= 5. DRILL-DOWN MODAL ================= */}
      <ReportDrillDownModal
        isOpen={drillDownData.isOpen}
        onClose={() => setDrillDownData((prev) => ({ ...prev, isOpen: false }))}
        title={drillDownData.title}
        subtitle={drillDownData.subtitle}
        deals={drillDownData.deals}
        onOpenDeal={onOpenDeal}
      />

      {/* ================= 6. CUSTOM REPORT BUILDER MODAL ================= */}
      <ReportCustomBuilderModal
        isOpen={isCustomBuilderOpen}
        onClose={() => setIsCustomBuilderOpen(false)}
        onSave={handleSaveCustomReport}
      />

      {/* ================= 7. HELP MODAL ================= */}
      {isHelpModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-crm-g900/60 backdrop-blur-xs font-sans text-right" dir="rtl">
          <div className="bg-white rounded-2xl shadow-2xl border border-crm-g200 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-6 py-4 border-b border-crm-g200 flex items-center justify-between bg-crm-g50/80">
              <div className="flex items-center gap-2">
                <HelpCircle className="w-5 h-5 text-[#2F6690]" />
                <h3 className="font-black text-crm-g900 text-sm">راهنمای گزارشات CRM دیدار</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsHelpModalOpen(false)}
                className="w-8 h-8 rounded-lg text-crm-g400 hover:text-crm-g700 hover:bg-crm-g200/60 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs text-crm-g700 leading-relaxed max-h-[70vh] overflow-y-auto">
              <div className="space-y-1">
                <h4 className="font-bold text-crm-g900 text-xs">۱. تحلیل قیف فروش (Funnel)</h4>
                <p className="text-crm-g600">
                  قیف فروش نشان‌دهنده جریان حرکت معاملات در طول مراحل مختلف کاریز است. نرخ انتقال به مرحله بعد نشان می‌دهد در کدام مرحله ریزش بیش‌تری رخ می‌دهد.
                </p>
              </div>

              <div className="space-y-1">
                <h4 className="font-bold text-crm-g900 text-xs">۲. علل ناموفق شدن (Lost Reasons)</h4>
                <p className="text-crm-g600">
                  برای بهبود فرآیند فروش، دلایل باخت معاملات را به دقت تحلیل کنید تا عللی نظیر قیمت، رقبا یا ضعف پیگیری ریشه‌یابی و اصلاح شوند.
                </p>
              </div>

              <div className="space-y-1">
                <h4 className="font-bold text-crm-g900 text-xs">۳. شیوه آشنایی و ROI</h4>
                <p className="text-crm-g600">
                  با مقایسه فروش هر کانال (پیامک، سایت، تماس و...) می‌توانید بودجه تبلیغاتی خود را بر روی اثربخش‌ترین کانال‌های ورودی متمرکز کنید.
                </p>
              </div>

              <div className="space-y-1">
                <h4 className="font-bold text-crm-g900 text-xs">۴. گزارش‌های سفارشی</h4>
                <p className="text-crm-g600">
                  با استفاده از دکمه «گزارش جدید» در بالای صفحه، می‌توانید هر نوع گزارش دلخواه بر اساس فیلدهای مختلف کاریز و نوع نمودار مد نظر خود را بسازید.
                </p>
              </div>
            </div>

            <div className="px-6 py-3 border-t border-crm-g200 bg-crm-g50 flex items-center justify-end">
              <button
                type="button"
                onClick={() => setIsHelpModalOpen(false)}
                className="px-5 py-1.5 rounded-lg bg-[#E56B1E] hover:bg-[#CC5C15] text-white text-xs font-bold transition-colors cursor-pointer"
              >
                متوجه شدم
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
