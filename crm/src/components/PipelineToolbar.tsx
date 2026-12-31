import { useState, useRef, useEffect } from 'react';
import {
  Kanban,
  List,
  TrendingUp,
  Edit2,
  ChevronDown,
  RefreshCw,
  Plus,
  Filter,
  BarChart2,
} from 'lucide-react';
import { ViewMode, FilterTimeframe, Pipeline } from '../types';

interface PipelineToolbarProps {
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  filterTimeframe: FilterTimeframe;
  onFilterTimeframeChange: (tf: FilterTimeframe) => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  onOpenAddDeal: () => void;
  onOpenFilterDrawer: () => void;
  selectedPipelineId: string;
  onSelectPipelineId: (pipelineId: string) => void;
  pipelines: Pipeline[];
  onOpenEditPipeline: () => void;
  onCreateNewPipeline: () => void;
  onOpenAnalytics?: () => void;
}

export default function PipelineToolbar({
  viewMode,
  onViewModeChange,
  filterTimeframe,
  onFilterTimeframeChange,
  onRefresh,
  isRefreshing,
  onOpenAddDeal,
  onOpenFilterDrawer,
  selectedPipelineId,
  onSelectPipelineId,
  pipelines,
  onOpenEditPipeline,
  onCreateNewPipeline,
  onOpenAnalytics,
}: PipelineToolbarProps) {
  const [showPipelineDropdown, setShowPipelineDropdown] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowPipelineDropdown(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const currentPipeline =
    pipelines.find((p) => p.id === selectedPipelineId) || pipelines[0];

  return (
    <div className="bg-white border-b border-crm-g200 px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-3 shadow-xs select-none">
      {/* Right Side: View modes, Pipeline selector with Pencil, Filters, Refresh */}
      <div className="flex items-center flex-wrap gap-2 sm:gap-3">
        {/* View Switcher: کاریز | لیست | پیش‌بینی */}
        <div className="flex items-center bg-crm-g100 p-0.5 rounded-md border border-crm-g200 text-xs">
          <button
            onClick={() => onViewModeChange('kanban')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded transition-all font-medium ${
              viewMode === 'kanban'
                ? 'bg-white text-crm-g900 shadow-xs border border-crm-g200/80 font-bold'
                : 'text-crm-g600 hover:text-crm-g900 hover:bg-crm-g200/60'
            }`}
          >
            <Kanban className="w-3.5 h-3.5" />
            <span>کاریز</span>
          </button>
          <button
            onClick={() => onViewModeChange('list')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded transition-all font-medium ${
              viewMode === 'list'
                ? 'bg-white text-crm-g900 shadow-xs border border-crm-g200/80 font-bold'
                : 'text-crm-g600 hover:text-crm-g900 hover:bg-crm-g200/60'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            <span>لیست</span>
          </button>
          <button
            onClick={() => onViewModeChange('forecast')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded transition-all font-medium ${
              viewMode === 'forecast'
                ? 'bg-white text-crm-g900 shadow-xs border border-crm-g200/80 font-bold'
                : 'text-crm-g600 hover:text-crm-g900 hover:bg-crm-g200/60'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" />
            <span>پیش‌بینی</span>
          </button>
        </div>

        {/* Pipeline selector: [Pencil icon] [کاریز سایت ▼] (Directly matching Image 1!) */}
        <div className="relative flex items-center" ref={dropdownRef}>
          <div className="flex items-center border border-crm-g300 rounded-md bg-white text-xs hover:border-crm-g400 transition-colors shadow-2xs">
            {/* Pencil button (ویرایش مرحله های کاریز) */}
            <button
              onClick={onOpenEditPipeline}
              title="ویرایش مرحله‌های کاریز"
              className="p-1.5 text-crm-g500 hover:text-crm-brand-hover hover:bg-crm-g50 border-l border-crm-g200 transition-colors cursor-pointer"
            >
              <Edit2 className="w-3.5 h-3.5" />
            </button>

            {/* Pipeline Dropdown trigger button */}
            <button
              onClick={() => setShowPipelineDropdown(!showPipelineDropdown)}
              className="flex items-center gap-2 px-3 py-1.5 text-crm-g800 font-semibold cursor-pointer"
            >
              <span>{currentPipeline?.name || 'کاریز سایت'}</span>
              <ChevronDown className="w-3.5 h-3.5 text-crm-g700" />
            </button>
          </div>

          {/* Dropdown Menu (Directly matching Image 1!) */}
          {showPipelineDropdown && (
            <div className="absolute top-full right-0 mt-1 w-44 bg-white rounded-md shadow-xl border border-crm-g200 z-50 py-1 text-right animate-in fade-in zoom-in-95">
              {pipelines.map((p) => {
                const isSelected = p.id === selectedPipelineId;
                return (
                  <button
                    key={p.id}
                    onClick={() => {
                      onSelectPipelineId(p.id);
                      setShowPipelineDropdown(false);
                    }}
                    className={`w-full px-3 py-2 text-xs text-right transition-colors block ${
                      isSelected
                        ? 'text-[#2F7D57] font-bold bg-crm-brand-soft/40'
                        : 'text-crm-g800 hover:bg-crm-g50'
                    }`}
                  >
                    {p.name}
                  </button>
                );
              })}

              {/* Divider line as seen in Image 1 */}
              <div className="border-t border-crm-g200 my-1" />

              {/* + ایجاد کاریز Button (as seen in Image 1!) */}
              <button
                onClick={() => {
                  setShowPipelineDropdown(false);
                  onCreateNewPipeline();
                }}
                className="w-full px-3 py-2 text-xs font-bold text-[#2F7D57] hover:bg-crm-brand-soft/60 flex items-center justify-start gap-1 transition-colors text-right"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>ایجاد کاریز</span>
              </button>
            </div>
          )}
        </div>

        {/* Quick Filter: همه | امروز و تاریخ گذشته */}
        <div className="flex items-center bg-crm-g100 p-0.5 rounded-md border border-crm-g200 text-xs">
          <button
            onClick={() => onFilterTimeframeChange('all')}
            className={`px-3 py-1.5 rounded transition-all font-medium ${
              filterTimeframe === 'all'
                ? 'bg-white text-crm-g900 shadow-xs border border-crm-g200/80 font-bold'
                : 'text-crm-g600 hover:text-crm-g900'
            }`}
          >
            همه
          </button>
          <button
            onClick={() => onFilterTimeframeChange('today_overdue')}
            className={`px-3 py-1.5 rounded transition-all font-medium ${
              filterTimeframe === 'today_overdue'
                ? 'bg-white text-crm-g900 shadow-xs border border-crm-g200/80 font-bold'
                : 'text-crm-g600 hover:text-crm-g900'
            }`}
          >
            امروز و تاریخ گذشته
          </button>
        </div>

        {/* Quick Refresh Button: بروزرسانی سریع صفحه */}
        <button
          onClick={onRefresh}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-crm-brand/80 text-crm-brand-hover hover:bg-crm-brand-soft font-medium transition-colors cursor-pointer bg-white"
          title="بروزرسانی سریع کاریز"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 text-crm-brand-hover ${isRefreshing ? 'animate-spin' : ''}`}
          />
          <span>بروزرسانی سریع صفحه</span>
        </button>

        {/* Analytics & Reports Quick Button */}
        {onOpenAnalytics && (
          <button
            onClick={onOpenAnalytics}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-crm-g300 text-crm-g700 hover:text-crm-brand-hover hover:border-crm-brand-hover bg-white font-medium transition-colors cursor-pointer"
            title="مشاهده گزارش‌ها و تحلیل فروش"
          >
            <BarChart2 className="w-3.5 h-3.5 text-crm-g500" />
            <span>گزارش‌ها و تحلیل</span>
          </button>
        )}
      </div>

      {/* Left Side: افزودن معامله (Green button) + فیلتر کاریز */}
      <div className="flex items-center gap-2">
        {/* Solid Green "افزودن معامله" Button */}
        <button
          onClick={onOpenAddDeal}
          className="bg-[#2F7D57] hover:bg-[#00925d] text-white px-3.5 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 shadow-sm hover:shadow transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>افزودن معامله</span>
        </button>

        {/* "فیلتر کاریز" Button */}
        <button
          onClick={onOpenFilterDrawer}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-crm-g300 text-crm-g700 bg-white hover:bg-crm-g50 transition-colors cursor-pointer"
        >
          <Filter className="w-3.5 h-3.5 text-crm-g500" />
          <span>فیلتر کاریز</span>
        </button>
      </div>
    </div>
  );
}
