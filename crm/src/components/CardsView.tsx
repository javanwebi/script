import React, { useState, useRef, useEffect, FormEvent } from 'react';
import {
  Plus,
  Filter,
  RefreshCw,
  Edit3,
  ChevronDown,
  Columns,
  List,
  Mail,
  RotateCcw,
  Check,
  X,
  User,
  Building,
  Briefcase,
  Calendar,
  Clock,
  ArrowRight,
  Info,
  Play,
  CheckCircle2,
  Trash2,
  MoreVertical,
  SlidersHorizontal,
} from 'lucide-react';
import { CardItem, CardPipeline, CardStage, Deal, StaffUserProfile } from '../types';
import { toPersianDigits } from '../utils/persian';
import { crmApi } from '../services/crmApi';
import AddCardModal from './AddCardModal';

interface CardsViewProps {
  deals: Deal[];
  initialCards?: CardItem[];
  initialPipelines?: CardPipeline[];
  staffUsers?: StaffUserProfile[];
  onRefreshBootstrap?: () => Promise<void>;
  onOpenDeal?: (deal: Deal) => void;
  onBackToDeals: () => void;
}

const DEFAULT_CARD_PIPELINE: CardPipeline = {
  id: 'card-pipeline-latifan',
  name: 'کاریز کارت صنعت‌پیش',
  rottenRateAll: true,
  warningLimit: false,
  stages: [
    {
      id: 'planned',
      title: 'برنامه ریزی شده',
      order: 1,
      description: '',
      stagnantIndicator: true,
      rottenIndicator: true,
    },
    {
      id: 'in-progress',
      title: 'درحال انجام',
      order: 2,
      description: '',
      stagnantIndicator: false,
      rottenIndicator: false,
    },
    {
      id: 'completed',
      title: 'انجام شده',
      order: 3,
      description: '',
      stagnantIndicator: false,
      rottenIndicator: false,
    },
  ],
};

export default function CardsView({
  deals,
  initialCards = [],
  initialPipelines = [],
  staffUsers = [],
  onRefreshBootstrap,
  onOpenDeal,
  onBackToDeals,
}: CardsViewProps) {
  // Pipelines
  const [pipeline, setPipeline] = useState<CardPipeline>(initialPipelines[0] || DEFAULT_CARD_PIPELINE);
  const [isEditingPipeline, setIsEditingPipeline] = useState(false);
  const [pipelineEditDraft, setPipelineEditDraft] = useState<CardPipeline>(
    initialPipelines[0] || DEFAULT_CARD_PIPELINE
  );

  // Cards State synced with backend
  const [cards, setCards] = useState<CardItem[]>(initialCards);
  const [ownerFilter, setOwnerFilter] = useState<string>('all');

  useEffect(() => {
    setCards(initialCards);
  }, [initialCards]);

  useEffect(() => {
    if (initialPipelines.length > 0) {
      setPipeline(initialPipelines[0]);
    }
  }, [initialPipelines]);

  // View Mode: 'kanban' | 'list'
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>('kanban');

  // Filter timeframe: 'all' | 'today_overdue' (Image 1 & 5)
  const [timeframe, setTimeframe] = useState<'all' | 'today_overdue'>('today_overdue');

  // List stage filter (Image 2)
  const [listStageFilter, setListStageFilter] = useState('all');

  // Pipeline dropdown open state (Image 3)
  const [isPipelineDropdownOpen, setIsPipelineDropdownOpen] = useState(false);
  const pipelineDropdownRef = useRef<HTMLDivElement>(null);

  // Modals & Drawers
  const [isAddCardModalOpen, setIsAddCardModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<CardItem | null>(null);
  const [selectedStageForAdd, setSelectedStageForAdd] = useState<string>('planned');
  const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState(false);
  const [isVideoModalOpen, setIsVideoModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        pipelineDropdownRef.current &&
        !pipelineDropdownRef.current.contains(event.target as Node)
      ) {
        setIsPipelineDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const handleQuickRefresh = async () => {
    setIsRefreshing(true);
    try {
      if (onRefreshBootstrap) await onRefreshBootstrap();
      showToast('صفحه کارت‌ها با سرور همگام‌سازی و بروزرسانی شد.');
    } finally {
      setIsRefreshing(false);
    }
  };

  // Open add card modal
  const handleOpenAddCard = (stageId: string = 'planned') => {
    setEditingCard(null);
    setSelectedStageForAdd(stageId);
    setIsAddCardModalOpen(true);
  };

  // Open edit card
  const handleOpenEditCard = (card: CardItem) => {
    setEditingCard(card);
    setSelectedStageForAdd(card.stageId);
    setIsAddCardModalOpen(true);
  };

  // Save Card callback from AddCardModal (persisted to server)
  const handleSaveCardData = async (cardData: Partial<CardItem>) => {
    try {
      if (editingCard) {
        const res = await crmApi.updateCard(editingCard.id, cardData);
        if (res?.data) {
          setCards((prev) => prev.map((c) => (c.id === editingCard.id ? res.data : c)));
        }
        if (onRefreshBootstrap) await onRefreshBootstrap();
        showToast('کارت در پایگاه داده سرور بروزرسانی شد.');
      } else {
        const res = await crmApi.createCard({
          title: cardData.title || 'کارت جدید',
          pipelineId: pipeline.id,
          stageId: cardData.stageId || selectedStageForAdd,
          personName: cardData.personName || '',
          companyName: cardData.companyName || '',
          dealId: cardData.dealId,
          dealTitle: cardData.dealTitle,
          owner: cardData.owner || staffUsers[0]?.fullName || 'مدیر سیستم',
          dueDate: cardData.dueDate,
          description: cardData.description,
          isClosed: cardData.stageId === 'completed',
        });
        if (res?.data) {
          setCards((prev) => [res.data, ...prev]);
        }
        if (onRefreshBootstrap) await onRefreshBootstrap();
        showToast('کارت جدید با موفقیت در سرور ذخیره شد.');
      }
    } catch (err: any) {
      showToast(err?.message || 'خطا در ذخیره کارت');
    }
  };

  // Delete Card (persisted to server)
  const handleDeleteCard = async (cardId: string) => {
    try {
      await crmApi.deleteCard(cardId);
      setCards((prev) => prev.filter((c) => c.id !== cardId));
      if (onRefreshBootstrap) await onRefreshBootstrap();
      showToast('کارت از سیستم حذف شد.');
    } catch (err: any) {
      showToast(err?.message || 'خطا در حذف کارت');
    }
  };

  // Filtered Cards
  const filteredCards = cards.filter((c) => {
    if (viewMode === 'list' && listStageFilter !== 'all') {
      if (c.stageId !== listStageFilter) return false;
    }
    if (ownerFilter !== 'all' && c.owner !== ownerFilter) {
      return false;
    }
    return true;
  });

  // Calculate Metrics
  const totalCardsCount = cards.length;
  const closedCardsCount = cards.filter((c) => c.stageId === 'completed' || c.isClosed).length;
  const currentCardsCount = totalCardsCount - closedCardsCount;

  // Edit Pipeline handlers
  const handleStartEditPipeline = () => {
    setPipelineEditDraft(JSON.parse(JSON.stringify(pipeline)));
    setIsEditingPipeline(true);
    setIsPipelineDropdownOpen(false);
  };

  const handleSavePipelineDraft = async () => {
    try {
      await crmApi.saveCardPipeline(pipelineEditDraft.id, pipelineEditDraft);
      setPipeline(pipelineEditDraft);
      setIsEditingPipeline(false);
      if (onRefreshBootstrap) await onRefreshBootstrap();
      showToast('تنظیمات کاریز کارت در سرور ذخیره شد.');
    } catch (err: any) {
      showToast(err?.message || 'خطا در ذخیره تنظیمات کاریز');
    }
  };

  const handleAddStageToDraft = () => {
    const newOrder = pipelineEditDraft.stages.length + 1;
    const newStage: CardStage = {
      id: `stage-${Date.now()}`,
      title: `مرحله جدید ${newOrder}`,
      order: newOrder,
      description: '',
      stagnantIndicator: false,
      rottenIndicator: false,
    };
    setPipelineEditDraft({
      ...pipelineEditDraft,
      stages: [...pipelineEditDraft.stages, newStage],
    });
  };

  // =========================================================================
  // VIEW: EDIT PIPELINE MODE (Image 4: دیدار | کاریز کارت - ویرایش)
  // =========================================================================
  if (isEditingPipeline) {
    return (
      <div className="flex-1 flex flex-col bg-[#F6F6F7] text-right font-sans select-none min-h-screen" dir="rtl">
        {/* Top Header Bar (Image 4) */}
        <div className="bg-white border-b border-crm-g200 px-6 py-3 flex items-center justify-between shadow-2xs">
          {/* Right: Pipeline Name and Global Toggles */}
          <div className="flex items-center gap-6 flex-wrap">
            {/* Pipeline Name Input */}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={pipelineEditDraft.name}
                onChange={(e) =>
                  setPipelineEditDraft({ ...pipelineEditDraft, name: e.target.value })
                }
                className="font-bold text-sm text-crm-g800 border border-crm-g300 rounded px-3 py-1.5 focus:border-crm-brand-hover focus:outline-none bg-white min-w-[200px]"
              />
            </div>

            {/* Toggle: شاخص فاسد کلی */}
            <div className="flex items-center gap-2 text-xs text-crm-g700">
              <Info className="w-3.5 h-3.5 text-crm-g400 cursor-pointer" />
              <span>شاخص فاسد کلی</span>
              <button
                type="button"
                onClick={() =>
                  setPipelineEditDraft({
                    ...pipelineEditDraft,
                    rottenRateAll: !pipelineEditDraft.rottenRateAll,
                  })
                }
                className={`w-9 h-5 flex items-center rounded-full p-0.5 transition-colors cursor-pointer ${
                  pipelineEditDraft.rottenRateAll ? 'bg-crm-danger justify-start' : 'bg-crm-g300 justify-end'
                }`}
              >
                <div className="bg-white w-4 h-4 rounded-full shadow-md transform transition-transform" />
              </button>
            </div>

            {/* Toggle: شاخص حد هشدار */}
            <div className="flex items-center gap-2 text-xs text-crm-g700">
              <Info className="w-3.5 h-3.5 text-crm-g400 cursor-pointer" />
              <span>شاخص حد هشدار</span>
              <button
                type="button"
                onClick={() =>
                  setPipelineEditDraft({
                    ...pipelineEditDraft,
                    warningLimit: !pipelineEditDraft.warningLimit,
                  })
                }
                className={`w-9 h-5 flex items-center rounded-full p-0.5 transition-colors cursor-pointer ${
                  pipelineEditDraft.warningLimit ? 'bg-crm-brand-hover justify-start' : 'bg-crm-g300 justify-end'
                }`}
              >
                <div className="bg-white w-4 h-4 rounded-full shadow-md transform transition-transform" />
              </button>
            </div>

            {/* Select dropdown */}
            <div>
              <select className="text-xs border border-crm-g300 rounded px-2.5 py-1.5 bg-white text-crm-g700 focus:outline-none">
                <option>همه اعضا دسترسی دارند</option>
                <option>فقط من و مدیران</option>
              </select>
            </div>
          </div>

          {/* Left Actions (Image 4): [انصراف] [ذخیره] */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsEditingPipeline(false)}
              className="px-4 py-1.5 bg-crm-g500 hover:bg-crm-g600 text-white rounded text-xs font-semibold transition-colors cursor-pointer"
            >
              انصراف
            </button>
            <button
              onClick={handleSavePipelineDraft}
              className="px-5 py-1.5 bg-crm-brand-hover hover:bg-crm-brand-hover text-white rounded text-xs font-semibold transition-colors cursor-pointer"
            >
              ذخیره
            </button>
          </div>
        </div>

        {/* Pipeline Stages Horizontal Sequence & Configuration Grid (Image 4) */}
        <div className="p-6 flex-1 overflow-x-auto space-y-6">
          {/* Chevron Stage Headers */}
          <div className="flex items-center gap-2 max-w-5xl">
            {pipelineEditDraft.stages.map((stg) => (
              <div
                key={stg.id}
                className="flex-1 bg-white border border-crm-g300 text-crm-g800 py-2.5 px-4 text-xs font-bold text-center rounded relative shadow-2xs"
              >
                {stg.title}
              </div>
            ))}
            <button
              onClick={handleAddStageToDraft}
              className="px-4 py-2.5 border border-dashed border-crm-g300 text-crm-g600 hover:text-crm-brand-hover hover:border-crm-brand-hover bg-white rounded text-xs font-bold transition-colors cursor-pointer"
            >
              + افزودن مرحله جدید
            </button>
          </div>

          {/* Stage Configuration Cards (Image 4) */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 max-w-6xl">
            {pipelineEditDraft.stages.map((stg, index) => (
              <div
                key={stg.id}
                className="bg-white rounded-lg border border-crm-g200 p-4 space-y-4 shadow-2xs"
              >
                {/* 1. عنوان مرحله */}
                <div>
                  <div className="flex items-center justify-between mb-1 text-xs font-medium text-crm-g700">
                    <span className="flex items-center gap-1">
                      <Info className="w-3.5 h-3.5 text-crm-g400" />
                      عنوان مرحله
                    </span>
                  </div>
                  <input
                    type="text"
                    value={stg.title}
                    onChange={(e) => {
                      const updated = [...pipelineEditDraft.stages];
                      updated[index].title = e.target.value;
                      setPipelineEditDraft({ ...pipelineEditDraft, stages: updated });
                    }}
                    className="w-full text-xs border border-crm-g300 rounded p-2 focus:border-crm-brand-hover focus:outline-none"
                  />
                </div>

                {/* 2. توضیحات مرحله */}
                <div>
                  <div className="flex items-center justify-between mb-1 text-xs font-medium text-crm-g700">
                    <span className="flex items-center gap-1">
                      <Info className="w-3.5 h-3.5 text-crm-g400" />
                      توضیحات مرحله
                    </span>
                  </div>
                  <textarea
                    rows={4}
                    value={stg.description || ''}
                    onChange={(e) => {
                      const updated = [...pipelineEditDraft.stages];
                      updated[index].description = e.target.value;
                      setPipelineEditDraft({ ...pipelineEditDraft, stages: updated });
                    }}
                    className="w-full text-xs border border-crm-g300 rounded p-2 focus:border-crm-brand-hover focus:outline-none resize-none"
                  />
                </div>

                {/* 3. شاخص راکد */}
                <div className="flex items-center justify-between text-xs text-crm-g700 pt-2 border-t border-crm-g100">
                  <span className="flex items-center gap-1">
                    <Info className="w-3.5 h-3.5 text-crm-g400" />
                    شاخص راکد
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const updated = [...pipelineEditDraft.stages];
                      updated[index].stagnantIndicator = !updated[index].stagnantIndicator;
                      setPipelineEditDraft({ ...pipelineEditDraft, stages: updated });
                    }}
                    className={`w-9 h-5 flex items-center rounded-full p-0.5 transition-colors cursor-pointer ${
                      stg.stagnantIndicator ? 'bg-crm-danger justify-start' : 'bg-crm-g300 justify-end'
                    }`}
                  >
                    <div className="bg-white w-4 h-4 rounded-full shadow-md" />
                  </button>
                </div>

                {/* 4. شاخص فاسد */}
                <div className="flex items-center justify-between text-xs text-crm-g700">
                  <span className="flex items-center gap-1">
                    <Info className="w-3.5 h-3.5 text-crm-g400" />
                    شاخص فاسد
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const updated = [...pipelineEditDraft.stages];
                      updated[index].rottenIndicator = !updated[index].rottenIndicator;
                      setPipelineEditDraft({ ...pipelineEditDraft, stages: updated });
                    }}
                    className={`w-9 h-5 flex items-center rounded-full p-0.5 transition-colors cursor-pointer ${
                      stg.rottenIndicator ? 'bg-crm-danger justify-start' : 'bg-crm-g300 justify-end'
                    }`}
                  >
                    <div className="bg-white w-4 h-4 rounded-full shadow-md" />
                  </button>
                </div>
              </div>
            ))}

            {/* Left Info Column (Image 4) */}
            <div className="bg-crm-g100/70 rounded-lg border border-dashed border-crm-g300 p-6 flex flex-col items-center justify-center text-center space-y-3">
              <p className="text-xs text-crm-g500 leading-relaxed">
                مراحل یک کاریز گام‌های فرایند شما را نمایش می‌دهد.
              </p>
              <button
                onClick={handleAddStageToDraft}
                className="px-4 py-2 bg-white border border-crm-g300 hover:border-crm-brand-hover text-crm-g700 hover:text-crm-brand-hover rounded text-xs font-semibold transition-colors cursor-pointer shadow-2xs"
              >
                افزودن مرحله جدید
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW: MAIN CARDS MODULE (Kanban or List - Images 1, 2, 3, 5)
  // =========================================================================
  return (
    <div className="flex-1 flex flex-col bg-white text-right font-sans select-none min-h-screen" dir="rtl">
      {/* Toast */}
      {toastMessage && (
        <div className="fixed bottom-5 left-5 z-50 bg-crm-g900 text-white px-4 py-2.5 rounded-lg text-xs font-medium shadow-xl flex items-center gap-2 animate-in fade-in slide-in-from-bottom-2">
          <CheckCircle2 className="w-4 h-4 text-crm-brand" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* ================= TOP SUB-BAR (Images 1, 2, 3, 5) ================= */}
      <div className="bg-white border-b border-crm-g200 px-5 py-2.5 flex items-center justify-between gap-4 flex-wrap shadow-2xs shrink-0">
        {/* RIGHT CONTROLS: Switcher, Pipeline Selector, Pencil, Time Filters, Refresh */}
        <div className="flex items-center gap-2.5 flex-wrap">
          {/* View Mode Toggle: [کاریز] [لیست] */}
          <div className="flex items-center bg-crm-g100 p-0.5 rounded border border-crm-g200 text-xs">
            <button
              onClick={() => setViewMode('kanban')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded transition-all cursor-pointer font-medium ${
                viewMode === 'kanban'
                  ? 'bg-white text-crm-g900 shadow-2xs font-bold'
                  : 'text-crm-g600 hover:text-crm-g900'
              }`}
            >
              <Columns className="w-3.5 h-3.5 rotate-180" />
              <span>کاریز</span>
            </button>
            <button
              onClick={() => setViewMode('list')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded transition-all cursor-pointer font-medium ${
                viewMode === 'list'
                  ? 'bg-white text-crm-g900 shadow-2xs font-bold'
                  : 'text-crm-g600 hover:text-crm-g900'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>لیست</span>
            </button>
          </div>

          {/* Pipeline Selector Dropdown (Image 1 & 3) */}
          <div className="relative" ref={pipelineDropdownRef}>
            <button
              onClick={() => setIsPipelineDropdownOpen(!isPipelineDropdownOpen)}
              className="flex items-center gap-2 px-3 py-1.5 bg-white border border-crm-g300 hover:border-crm-g400 rounded text-xs text-crm-g800 font-medium cursor-pointer shadow-2xs"
            >
              <span>{pipeline.name}</span>
              <ChevronDown className="w-3.5 h-3.5 text-crm-g500" />
            </button>

            {/* Dropdown Menu (Image 3) */}
            {isPipelineDropdownOpen && (
              <div className="absolute right-0 top-full mt-1 w-48 bg-white rounded-md shadow-lg border border-crm-g200 py-1 z-30 animate-in fade-in duration-100">
                <button
                  onClick={() => setIsPipelineDropdownOpen(false)}
                  className="w-full text-right px-3 py-2 text-xs font-bold text-crm-brand-hover bg-crm-brand-soft/50 hover:bg-crm-brand-soft flex items-center justify-between"
                >
                  <span>{pipeline.name}</span>
                  <Check className="w-3.5 h-3.5 text-crm-brand-hover" />
                </button>
                <div className="h-px bg-crm-g100 my-1" />
                <button
                  onClick={handleStartEditPipeline}
                  className="w-full text-right px-3 py-2 text-xs text-crm-brand-hover hover:bg-crm-g50 flex items-center gap-1.5 font-medium cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>ایجاد کاریز</span>
                </button>
              </div>
            )}
          </div>

          {/* Pencil Button to Edit Pipeline (Image 1) */}
          <button
            onClick={handleStartEditPipeline}
            className="p-1.5 text-crm-g500 hover:text-crm-g800 hover:bg-crm-g100 rounded border border-crm-g300 transition-colors cursor-pointer"
            title="ویرایش کاریز"
          >
            <Edit3 className="w-3.5 h-3.5" />
          </button>

          {/* Time Filter Buttons: [همه] [امروز و تاریخ گذشته] (Images 1 & 5) */}
          {viewMode === 'kanban' && (
            <div className="flex items-center border border-crm-g300 rounded overflow-hidden text-xs">
              <button
                onClick={() => setTimeframe('all')}
                className={`px-3 py-1.5 transition-colors cursor-pointer ${
                  timeframe === 'all'
                    ? 'bg-crm-g200 text-crm-g900 font-bold'
                    : 'bg-white text-crm-g700 hover:bg-crm-g50'
                }`}
              >
                همه
              </button>
              <div className="w-px h-5 bg-crm-g300" />
              <button
                onClick={() => setTimeframe('today_overdue')}
                className={`px-3 py-1.5 transition-colors cursor-pointer ${
                  timeframe === 'today_overdue'
                    ? 'bg-crm-g200 text-crm-g900 font-bold'
                    : 'bg-white text-crm-g700 hover:bg-crm-g50'
                }`}
              >
                امروز و تاریخ گذشته
              </button>
            </div>
          )}

          {/* Quick Refresh Page (Image 1: بروزرسانی سریع صفحه) */}
          {viewMode === 'kanban' && (
            <button
              onClick={handleQuickRefresh}
              className="flex items-center gap-1.5 px-3 py-1.5 border border-crm-brand-hover text-crm-brand-hover hover:bg-crm-brand-soft rounded text-xs font-semibold transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>بروزرسانی سریع صفحه</span>
            </button>
          )}

          {/* In List View: Stage Filter Dropdown (Image 2) */}
          {viewMode === 'list' && (
            <select
              value={listStageFilter}
              onChange={(e) => setListStageFilter(e.target.value)}
              className="text-xs border border-crm-g300 rounded px-3 py-1.5 bg-white text-crm-g700 focus:outline-none cursor-pointer"
            >
              <option value="all">همه مراحل</option>
              {pipeline.stages.map((stg) => (
                <option key={stg.id} value={stg.id}>
                  {stg.title}
                </option>
              ))}
            </select>
          )}

          {/* In List View: Metrics chips (Image 2) */}
          {viewMode === 'list' && (
            <div className="flex items-center gap-2 mr-2">
              <div className="flex items-center gap-1 px-2.5 py-1 bg-white border border-crm-g200 rounded text-[11px] text-crm-g700 shadow-2xs">
                <span className="w-1.5 h-1.5 rounded-full bg-crm-success" />
                <span className="font-mono">{toPersianDigits(closedCardsCount)}</span>
                <span>کارت بسته شده</span>
              </div>
              <div className="flex items-center gap-1 px-2.5 py-1 bg-white border border-crm-g200 rounded text-[11px] text-crm-g700 shadow-2xs">
                <span className="w-1.5 h-1.5 rounded-full bg-crm-warning" />
                <span className="font-mono">{toPersianDigits(currentCardsCount)}</span>
                <span>کارت جاری</span>
              </div>
              <div className="flex items-center gap-1 px-2.5 py-1 bg-white border border-crm-g200 rounded text-[11px] text-crm-g700 shadow-2xs">
                <span className="w-1.5 h-1.5 rounded-full bg-crm-info" />
                <span className="font-mono">{toPersianDigits(totalCardsCount)}</span>
                <span>تعداد کل</span>
              </div>
            </div>
          )}
        </div>

        {/* LEFT CONTROLS: [افزودن کارت] [فیلتر کاریز / فیلترها] */}
        <div className="flex items-center gap-2">
          {/* Green Add Card Button (Images 1 & 2) */}
          <button
            onClick={() => handleOpenAddCard('planned')}
            className="flex items-center gap-1.5 px-4 py-1.5 bg-crm-brand-hover hover:bg-crm-brand-hover text-white rounded text-xs font-bold transition-colors cursor-pointer shadow-2xs"
          >
            <span>افزودن کارت</span>
          </button>

          {/* Filter button */}
          <button
            onClick={() => setIsFilterDrawerOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-crm-g300 hover:border-crm-g400 text-crm-g700 rounded text-xs font-medium transition-colors cursor-pointer shadow-2xs"
          >
            <Filter className="w-3.5 h-3.5 text-crm-g500" />
            <span>{viewMode === 'kanban' ? 'فیلتر کاریز' : 'فیلترها'}</span>
          </button>
        </div>
      </div>

      {/* In List View: Optional sub-header text (Image 2: بازگشت به لیست قدیم) */}
      {viewMode === 'list' && (
        <div className="px-6 pt-2 text-left">
          <button className="text-[11px] text-crm-info hover:underline cursor-pointer">
            بازگشت به لیست قدیم (در دسترس تا آذر ماه)
          </button>
        </div>
      )}

      {/* ================= BANNER ALERT (Image 1: کارتی یافت نشد!) ================= */}
      {viewMode === 'kanban' && cards.length === 0 && (
        <div className="bg-[#f1f5f9] border-b border-crm-g200 px-6 py-2.5 flex items-center justify-between text-xs text-crm-g800">
          <div className="flex items-center gap-2">
            <span>کارتی یافت نشد! از صحت فیلترها اطمینان حاصل کنید یا کارت جدیدی اضافه کنید.</span>
          </div>
          {/* Sad magnifying glass looking at blank document icon (Image 1) */}
          <div className="flex items-center gap-1.5 text-crm-g500">
            <span className="text-sm">🔍</span>
            <span className="text-[11px] text-crm-g400">بدون کارت</span>
          </div>
        </div>
      )}

      {/* ================= MAIN CONTENT: KANBAN OR LIST ================= */}
      {viewMode === 'kanban' ? (
        /* KANBAN BOARD (Images 1 & 5) */
        <div className="flex-1 p-6 overflow-x-auto flex flex-col justify-between">
          <div className="flex items-start gap-4">
            {pipeline.stages.map((stage, idx) => {
              const stageCards = filteredCards.filter((c) => c.stageId === stage.id);

              return (
                <div key={stage.id} className="w-72 flex-shrink-0 flex flex-col">
                  {/* Stage Chevron Header (Image 1) */}
                  <div className="bg-[#F6F6F7] border border-crm-g300 py-2.5 px-4 text-xs font-bold text-crm-g800 text-center rounded shadow-2xs relative mb-3">
                    <span>
                      {stage.title} ({toPersianDigits(stageCards.length)} عدد)
                    </span>
                  </div>

                  {/* Stage Content */}
                  <div className="space-y-3 min-h-[220px]">
                    {/* In Stage 1: button 'افزودن کارت' (Image 1) */}
                    {idx === 0 && (
                      <button
                        onClick={() => handleOpenAddCard(stage.id)}
                        className="w-full py-2 bg-white border border-crm-brand-hover hover:bg-crm-brand-soft text-crm-brand-hover rounded text-xs font-bold transition-colors cursor-pointer shadow-2xs text-center"
                      >
                        افزودن کارت
                      </button>
                    )}

                    {/* Render existing cards if any */}
                    {stageCards.map((card) => (
                      <div
                        key={card.id}
                        className="bg-white border border-crm-g200 rounded-lg p-3.5 shadow-2xs hover:shadow-md transition-shadow cursor-pointer space-y-2"
                        onClick={() => handleOpenEditCard(card)}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="text-xs font-bold text-crm-g900 leading-relaxed">
                            {card.title}
                          </h4>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteCard(card.id);
                            }}
                            className="text-crm-g400 hover:text-crm-danger p-0.5"
                            title="حذف"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* Person / Company */}
                        {(card.personName || card.companyName) && (
                          <div className="flex items-center gap-1.5 text-[11px] text-crm-g600">
                            <User className="w-3 h-3 text-crm-g400" />
                            <span>{card.personName}</span>
                            {card.companyName && (
                              <span className="text-crm-g400">({card.companyName})</span>
                            )}
                          </div>
                        )}

                        {/* Deal */}
                        {card.dealTitle && (
                          <div className="flex items-center gap-1.5 text-[11px] text-crm-brand-hover bg-crm-brand-soft px-2 py-0.5 rounded w-fit">
                            <Briefcase className="w-3 h-3" />
                            <span>{card.dealTitle}</span>
                          </div>
                        )}

                        {/* Footer: Date & Assignee */}
                        <div className="flex items-center justify-between text-[10px] text-crm-g400 pt-1 border-t border-crm-g100">
                          <span>{card.createdAt}</span>
                          <span>{card.owner}</span>
                        </div>
                      </div>
                    ))}

                    {/* Dashed placeholder with '+' icon (Image 1) */}
                    <button
                      onClick={() => handleOpenAddCard(stage.id)}
                      className="w-full h-12 border-2 border-dashed border-crm-g300 hover:border-crm-brand hover:bg-crm-g50/50 rounded flex items-center justify-center text-crm-g400 hover:text-crm-brand-hover transition-colors cursor-pointer"
                      title="افزودن کارت به این مرحله"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bottom Educational Illustration (Images 1 & 5) */}
          <div className="my-8 mx-auto flex flex-col items-center">
            <div
              onClick={() => setIsVideoModalOpen(true)}
              className="bg-white border border-crm-g200 rounded-xl shadow-sm p-4 px-8 flex flex-col items-center cursor-pointer hover:shadow-md transition-all group"
            >
              <h3 className="font-bold text-xs text-crm-g800 mb-1">مدیریت ساده کارها و فرایندها</h3>
              <div className="flex items-center gap-1 mb-3">
                <span className="text-[11px] text-crm-g500">به کمک بخش</span>
                <span className="text-[11px] bg-crm-brand-soft text-crm-brand-hover px-2 py-0.5 rounded font-bold">
                  کارت‌های دیدار
                </span>
              </div>

              {/* Graphic Mockup with Play Button (Images 1 & 5) */}
              <div className="relative w-48 h-16 bg-crm-g50 rounded border border-crm-g200 flex items-center justify-center overflow-hidden">
                <div className="flex items-center gap-2 opacity-50">
                  <div className="w-14 h-8 bg-white border border-crm-g200 rounded" />
                  <div className="w-14 h-8 bg-white border border-crm-brand-line rounded border-dashed" />
                  <div className="w-14 h-8 bg-white border border-crm-g200 rounded" />
                </div>
                {/* Play Video Icon */}
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="w-8 h-8 rounded-full bg-crm-brand-hover text-white flex items-center justify-center shadow-md group-hover:scale-110 transition-transform">
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* LIST VIEW (Image 2) */
        <div className="flex-1 p-6 overflow-auto">
          <div className="bg-white border border-crm-g200 rounded-lg overflow-hidden shadow-2xs">
            <table className="w-full text-xs text-right">
              <thead>
                <tr className="bg-crm-g50 border-b border-crm-g200 text-crm-g600 font-bold">
                  <th className="p-3.5">عنوان</th>
                  <th className="p-3.5">شخص</th>
                  <th className="p-3.5">شرکت</th>
                  <th className="p-3.5">معامله</th>
                  <th className="p-3.5">
                    <div className="flex items-center gap-1">
                      <span>تاریخ ثبت</span>
                      <span className="text-[10px] text-crm-g400">⇅</span>
                    </div>
                  </th>
                  <th className="p-3.5">
                    <div className="flex items-center gap-1">
                      <span>تاریخ فعالیت بعدی</span>
                      <span className="text-[10px] text-crm-g400">⇅</span>
                    </div>
                  </th>
                  <th className="p-3.5">
                    <div className="flex items-center gap-1">
                      <span>تعداد فعالیت‌ها</span>
                      <span className="text-[10px] text-crm-g400">⇅</span>
                    </div>
                  </th>
                  <th className="p-3.5 w-10">
                    <MoreVertical className="w-3.5 h-3.5 text-crm-g400" />
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredCards.length === 0 ? (
                  /* Empty State (Image 2) */
                  <tr>
                    <td colSpan={8} className="py-20 text-center">
                      <div className="flex flex-col items-center justify-center space-y-3">
                        <div className="w-12 h-12 rounded-full bg-crm-g100 flex items-center justify-center text-crm-g400">
                          <Mail className="w-6 h-6 stroke-[1.5]" />
                        </div>
                        <p className="text-xs text-crm-g700">
                          دیتایی یافت نشد! از صحت <span className="font-bold">فیلترها</span> اطمینان حاصل کنید.
                        </p>
                        <button
                          onClick={() => {
                            setListStageFilter('all');
                            showToast('فیلترها به حالت پیش‌فرض برگشتند.');
                          }}
                          className="flex items-center gap-1 text-crm-danger hover:text-crm-danger text-xs font-semibold cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>بازگشت به فیلتر پیش‌فرض</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  /* Cards Data Rows */
                  filteredCards.map((card) => (
                    <tr
                      key={card.id}
                      onClick={() => handleOpenEditCard(card)}
                      className="border-b border-crm-g100 hover:bg-crm-g50/70 transition-colors cursor-pointer"
                    >
                      <td className="p-3.5 font-bold text-crm-g900">{card.title}</td>
                      <td className="p-3.5 text-crm-g700">{card.personName || '-'}</td>
                      <td className="p-3.5 text-crm-g700">{card.companyName || '-'}</td>
                      <td className="p-3.5 text-crm-brand-hover font-medium">
                        {card.dealTitle ? (
                          <span className="hover:underline">{card.dealTitle}</span>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className="p-3.5 font-mono text-crm-g600">{card.createdAt}</td>
                      <td className="p-3.5 font-mono text-crm-g600">
                        {card.nextActivityDate || '-'}
                      </td>
                      <td className="p-3.5 font-mono text-crm-g600">
                        {toPersianDigits(card.activitiesCount)}
                      </td>
                      <td className="p-3.5">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteCard(card.id);
                          }}
                          className="text-crm-g400 hover:text-crm-danger p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= MODAL: ADD / EDIT CARD ================= */}
      <AddCardModal
        isOpen={isAddCardModalOpen}
        onClose={() => setIsAddCardModalOpen(false)}
        pipeline={pipeline}
        deals={deals}
        onSaveCard={handleSaveCardData}
        initialCard={editingCard}
        defaultStageId={selectedStageForAdd}
        staffUsers={staffUsers}
      />

      {/* ================= VIDEO EXPLAINER MODAL ================= */}
      {isVideoModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-crm-g900/60 backdrop-blur-xs p-4"
          dir="rtl"
        >
          <div className="bg-white rounded-xl shadow-2xl border border-crm-g200 w-full max-w-lg overflow-hidden text-right p-6 space-y-4 animate-in fade-in zoom-in-98">
            <div className="flex items-center justify-between border-b border-crm-g200 pb-3">
              <h3 className="font-bold text-sm text-crm-g900">
                راهنمای ویدیویی کارت‌های صنعت‌پیش CRM
              </h3>
              <button
                onClick={() => setIsVideoModalOpen(false)}
                className="text-crm-g400 hover:text-crm-g600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-crm-g600 leading-relaxed">
              بخش کارت‌ها در CRM به شما اجازه می‌دهد وظایف، فرآیندهای تیمی و پروژه‌ها را به
              صورت ستون‌های کانبان پیگیری و مدیریت نمایید و آنها را مستقیماً به معاملات و مخاطبان
              متصل کنید.
            </p>
            <div className="h-44 bg-crm-g900 rounded-lg flex items-center justify-center text-white flex-col space-y-2">
              <Play className="w-10 h-10 text-crm-brand fill-crm-brand" />
              <span className="text-xs text-crm-g300">ویدیوی آموزشی مدیریت کارت‌ها</span>
            </div>
            <div className="flex justify-end">
              <button
                onClick={() => setIsVideoModalOpen(false)}
                className="px-4 py-1.5 bg-crm-brand-hover text-white rounded text-xs font-bold"
              >
                متوجه شدم
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= FILTER DRAWER ================= */}
      {isFilterDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-start bg-crm-g900/40" dir="rtl">
          <div className="w-80 bg-white h-full shadow-2xl p-5 space-y-5 text-xs flex flex-col justify-between animate-in slide-in-from-right duration-200">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-crm-g200 pb-3">
                <h3 className="font-bold text-sm text-crm-g900 flex items-center gap-1.5">
                  <Filter className="w-4 h-4 text-crm-brand-hover" />
                  <span>فیلتر کاریز کارت</span>
                </h3>
                <button
                  onClick={() => setIsFilterDrawerOpen(false)}
                  className="text-crm-g400 hover:text-crm-g600"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div>
                <label className="block font-bold text-crm-g700 mb-1">مرحله کارت</label>
                <select
                  value={listStageFilter}
                  onChange={(e) => setListStageFilter(e.target.value)}
                  className="w-full border border-crm-g300 rounded p-2 focus:outline-none"
                >
                  <option value="all">همه مراحل</option>
                  {pipeline.stages.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-crm-g700 mb-1">بازه زمانی</label>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setTimeframe('all')}
                    className={`flex-1 py-1.5 rounded border text-center font-medium ${
                      timeframe === 'all'
                        ? 'bg-crm-brand-hover text-white border-crm-brand-hover'
                        : 'bg-white text-crm-g700 border-crm-g300'
                    }`}
                  >
                    همه
                  </button>
                  <button
                    onClick={() => setTimeframe('today_overdue')}
                    className={`flex-1 py-1.5 rounded border text-center font-medium ${
                      timeframe === 'today_overdue'
                        ? 'bg-crm-brand-hover text-white border-crm-brand-hover'
                        : 'bg-white text-crm-g700 border-crm-g300'
                    }`}
                  >
                    امروز و گذشته
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-bold text-crm-g700 mb-1">مسئول کارت</label>
                <select
                  value={ownerFilter}
                  onChange={(e) => setOwnerFilter(e.target.value)}
                  className="w-full border border-crm-g300 rounded p-2 focus:outline-none bg-white"
                >
                  <option value="all">همه مسئولین</option>
                  {staffUsers.map((u) => (
                    <option key={u.id} value={u.fullName}>
                      {u.fullName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="pt-3 border-t border-crm-g200 flex items-center gap-2">
              <button
                onClick={() => {
                  setListStageFilter('all');
                  setTimeframe('all');
                  setIsFilterDrawerOpen(false);
                  showToast('فیلترها ریست شدند.');
                }}
                className="flex-1 py-2 border border-crm-g300 text-crm-g700 rounded font-bold hover:bg-crm-g50"
              >
                پاک کردن فیلترها
              </button>
              <button
                onClick={() => {
                  setIsFilterDrawerOpen(false);
                  showToast('فیلترها اعمال شدند.');
                }}
                className="flex-1 py-2 bg-crm-brand-hover text-white rounded font-bold hover:bg-crm-brand-hover"
              >
                اعمال فیلتر
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
