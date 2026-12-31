import React, { useState } from 'react';
import {
  Plus,
  AlertTriangle,
  Smile,
  MoreVertical,
  Calendar,
  Phone,
  Clock,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Trash2,
  X
} from 'lucide-react';
import { Deal, Stage } from '../types';
import { toPersianDigits, formatIRR } from '../utils/persian';

interface PipelineBoardProps {
  stages: Stage[];
  deals: Deal[];
  onDealClick: (deal: Deal) => void;
  onQuickAddDeal: (stageId: string, title?: string, customerName?: string) => void;
  onMoveDeal: (dealId: string, targetStageId: string) => void;
  onOpenActivityModal: (deal: Deal) => void;
  onDeleteDeal: (dealId: string) => void;
}

export default function PipelineBoard({
  stages,
  deals,
  onDealClick,
  onQuickAddDeal,
  onMoveDeal,
  onOpenActivityModal,
  onDeleteDeal,
}: PipelineBoardProps) {
  // Inline quick add state for any column
  const [activeQuickAddStage, setActiveQuickAddStage] = useState<string | null>(null);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickCustomer, setQuickCustomer] = useState('');
  const [draggedDealId, setDraggedDealId] = useState<string | null>(null);
  const [dealActionMenuId, setDealActionMenuId] = useState<string | null>(null);

  const handleQuickAddSubmit = (stageId: string) => {
    if (!quickTitle.trim()) return;
    onQuickAddDeal(stageId, quickTitle.trim(), quickCustomer.trim() || quickTitle.trim());
    setQuickTitle('');
    setQuickCustomer('');
    setActiveQuickAddStage(null);
  };

  // Drag & drop handlers
  const handleDragStart = (e: React.DragEvent, dealId: string) => {
    e.dataTransfer.setData('text/plain', dealId);
    setDraggedDealId(dealId);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = (e: React.DragEvent, targetStageId: string) => {
    e.preventDefault();
    const dealId = e.dataTransfer.getData('text/plain') || draggedDealId;
    if (dealId) {
      onMoveDeal(dealId, targetStageId);
    }
    setDraggedDealId(null);
  };

  return (
    <div className="flex-1 overflow-x-auto p-4 select-none">
      {/* Stages Row */}
      <div className="flex items-start gap-3 min-w-max pb-6">
        {stages.map((stage, index) => {
          const stageDeals = deals.filter((d) => d.stageId === stage.id);
          const totalAmount = stageDeals.reduce((sum, d) => sum + (d.amount || 0), 0);
          const isFirstStage = index === 0;
          const isLastStage = index === stages.length - 1;

          return (
            <div
              key={stage.id}
              className="w-[280px] flex-shrink-0 flex flex-col transition-all"
              onDragOver={handleDragOver}
              onDrop={(e) => handleDrop(e, stage.id)}
            >
              {/* Chevron Arrow Header (Matching Didar CRM's RTL arrow progression) */}
              <div className="relative mb-3 h-11 flex items-center justify-center">
                {/* SVG Chevron Arrow Frame */}
                <svg
                  className="absolute inset-0 w-full h-full filter drop-shadow-xs"
                  viewBox="0 0 280 44"
                  preserveAspectRatio="none"
                >
                  {isFirstStage ? (
                    // Rightmost stage: flat on right (x=280), pointed arrow on left (x=0)
                    <path
                      d="M 280,2 L 14,2 L 0,22 L 14,42 L 280,42 Z"
                      fill="#ffffff"
                      stroke="#d1d5db"
                      strokeWidth="1"
                    />
                  ) : isLastStage ? (
                    // Leftmost stage: indented arrow on right (x=280), flat on left (x=0)
                    <path
                      d="M 280,2 L 266,22 L 280,42 L 0,42 L 0,2 Z"
                      fill="#ffffff"
                      stroke="#d1d5db"
                      strokeWidth="1"
                    />
                  ) : (
                    // Middle stages: indented on right (x=280), pointed on left (x=0)
                    <path
                      d="M 280,2 L 266,22 L 280,42 L 14,42 L 0,22 L 14,2 Z"
                      fill="#ffffff"
                      stroke="#d1d5db"
                      strokeWidth="1"
                    />
                  )}
                </svg>

                {/* Header text content */}
                <div className="relative z-10 px-4 text-center flex items-center justify-center gap-1.5 text-xs text-crm-g800 font-bold">
                  <span>{stage.title}</span>
                  <span className="text-[11px] font-normal text-crm-g500">
                    ({toPersianDigits(stageDeals.length)} عدد ، {formatIRR(totalAmount)})
                  </span>
                </div>
              </div>

              {/* Stage Body */}
              <div className="flex flex-col gap-2.5 min-h-[300px]">
                {/* For Stage 1 or when requested: Quick Add Deal button with green border */}
                {isFirstStage && (
                  <button
                    onClick={() => {
                      if (activeQuickAddStage === stage.id) {
                        setActiveQuickAddStage(null);
                      } else {
                        setActiveQuickAddStage(stage.id);
                      }
                    }}
                    className="w-full bg-white hover:bg-crm-success-soft/40 border border-[#2F7D57] text-[#2F7D57] hover:text-[#0b8b62] py-2 px-3 rounded-md text-xs font-semibold text-center transition-all shadow-2xs hover:shadow-xs flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>افزودن سریع معامله</span>
                  </button>
                )}

                {/* Inline Quick Add Form if opened */}
                {activeQuickAddStage === stage.id && (
                  <div className="bg-white p-3 rounded-md border border-crm-success shadow-md animate-in fade-in">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-crm-g800">
                        معامله جدید ({stage.title})
                      </span>
                      <button
                        onClick={() => setActiveQuickAddStage(null)}
                        className="text-crm-g400 hover:text-crm-g600"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <input
                      type="text"
                      placeholder="عنوان معامله (مثال: خرید نرم‌افزار دیدار)"
                      value={quickTitle}
                      onChange={(e) => setQuickTitle(e.target.value)}
                      className="w-full text-xs p-2 border border-crm-g300 rounded mb-2 focus:outline-none focus:border-crm-success"
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleQuickAddSubmit(stage.id);
                        if (e.key === 'Escape') setActiveQuickAddStage(null);
                      }}
                    />
                    <input
                      type="text"
                      placeholder="نام شخص یا شرکت (اختیاری)"
                      value={quickCustomer}
                      onChange={(e) => setQuickCustomer(e.target.value)}
                      className="w-full text-xs p-2 border border-crm-g300 rounded mb-2.5 focus:outline-none focus:border-crm-success"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleQuickAddSubmit(stage.id);
                        if (e.key === 'Escape') setActiveQuickAddStage(null);
                      }}
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => setActiveQuickAddStage(null)}
                        className="text-xs text-crm-g500 hover:text-crm-g700 px-2 py-1"
                      >
                        انصراف
                      </button>
                      <button
                        onClick={() => handleQuickAddSubmit(stage.id)}
                        className="bg-[#2F7D57] hover:bg-[#0b8b62] text-white text-xs px-3 py-1.5 rounded font-medium shadow-xs"
                      >
                        ثبت سریع
                      </button>
                    </div>
                  </div>
                )}

                {/* Deal Cards */}
                {stageDeals.map((deal) => (
                  <div
                    key={deal.id}
                    draggable
                    onDragStart={(e) => handleDragStart(e, deal.id)}
                    className="bg-white rounded-md border border-crm-g200 hover:border-crm-g300 shadow-2xs hover:shadow-md transition-all p-3 text-right cursor-pointer relative group"
                    onClick={() => onDealClick(deal)}
                  >
                    {/* Top Row: Deal Title + Quick Action Menu */}
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <h4 className="text-[13px] font-bold text-crm-g800 leading-tight flex-1 hover:text-crm-brand-hover transition-colors">
                        {deal.title}
                      </h4>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setDealActionMenuId(dealActionMenuId === deal.id ? null : deal.id);
                        }}
                        className="opacity-0 group-hover:opacity-100 p-1 text-crm-g400 hover:text-crm-g600 rounded transition-opacity"
                        title="عملیات معامله"
                      >
                        <MoreVertical className="w-3.5 h-3.5" />
                      </button>

                      {/* Dropdown Menu */}
                      {dealActionMenuId === deal.id && (
                        <div
                          className="absolute left-2 top-8 w-44 bg-white rounded-md shadow-xl border border-crm-g200 z-30 py-1 text-xs text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            onClick={() => {
                              onOpenActivityModal(deal);
                              setDealActionMenuId(null);
                            }}
                            className="w-full px-3 py-1.5 hover:bg-crm-g50 flex items-center gap-2 text-crm-g700"
                          >
                            <Calendar className="w-3.5 h-3.5 text-crm-warning" />
                            <span>ثبت فعالیت جدید</span>
                          </button>
                          <div className="border-t border-crm-g100 my-1" />
                          <div className="px-3 py-1 text-[10px] text-crm-g400">انتقال به مرحله:</div>
                          {stages.map((s) => (
                            <button
                              key={s.id}
                              disabled={s.id === deal.stageId}
                              onClick={() => {
                                onMoveDeal(deal.id, s.id);
                                setDealActionMenuId(null);
                              }}
                              className={`w-full px-3 py-1 text-[11px] text-right flex items-center justify-between ${
                                s.id === deal.stageId
                                  ? 'text-crm-brand-hover font-bold bg-crm-brand-soft/50'
                                  : 'text-crm-g600 hover:bg-crm-g50'
                              }`}
                            >
                              <span>{s.title}</span>
                              {s.id === deal.stageId && <CheckCircle2 className="w-3 h-3" />}
                            </button>
                          ))}
                          <div className="border-t border-crm-g100 my-1" />
                          <button
                            onClick={() => {
                              onDeleteDeal(deal.id);
                              setDealActionMenuId(null);
                            }}
                            className="w-full px-3 py-1.5 hover:bg-crm-danger-soft flex items-center gap-2 text-crm-danger"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>حذف معامله</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Customer Row with Avatar */}
                    <div className="flex items-center gap-1.5 text-xs text-crm-g600 mb-2.5">
                      <div className="w-5 h-5 rounded-full bg-[#fde68a] text-[#92400e] flex items-center justify-center flex-shrink-0 border border-crm-warning">
                        <Smile className="w-3.5 h-3.5" />
                      </div>
                      <span className="truncate">با {deal.customerName}</span>
                    </div>

                    {/* Bottom Row: Amount & Warning Icon */}
                    <div className="flex items-center justify-between pt-1 text-xs">
                      {/* Price / Amount */}
                      <span className="font-semibold text-crm-g800 text-[11px] tracking-wide">
                        {formatIRR(deal.amount)}
                      </span>

                      {/* Warning Triangle or Next Activity Indicator */}
                      {deal.hasWarning ? (
                        <div
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenActivityModal(deal);
                          }}
                          className="flex items-center gap-1 text-crm-warning hover:text-crm-warning cursor-pointer p-0.5"
                          title="فعالیتی برای این معامله ثبت نشده است! برای افزودن فعالیت کلیک کنید."
                        >
                          <AlertTriangle className="w-4 h-4 fill-crm-warning text-crm-warning" />
                        </div>
                      ) : deal.nextActivity ? (
                        <div
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenActivityModal(deal);
                          }}
                          className="flex items-center gap-1 text-crm-brand-hover hover:text-crm-brand-hover text-[10px] bg-crm-brand-soft px-1.5 py-0.5 rounded border border-crm-brand-line cursor-pointer"
                          title={deal.nextActivity.title}
                        >
                          <Clock className="w-3 h-3" />
                          <span className="truncate max-w-[80px]">
                            {deal.nextActivity.dueDate}
                          </span>
                        </div>
                      ) : null}
                    </div>
                  </div>
                ))}

                {/* Dashed Add Deal Button Box (Directly matches the screenshot!) */}
                <button
                  onClick={() => {
                    if (activeQuickAddStage === stage.id) {
                      setActiveQuickAddStage(null);
                    } else {
                      setActiveQuickAddStage(stage.id);
                    }
                  }}
                  className="w-full border border-dashed border-crm-g300 hover:border-crm-brand rounded-md py-2.5 flex items-center justify-center text-crm-g400 hover:text-crm-brand-hover bg-white/60 hover:bg-white transition-all cursor-pointer shadow-2xs group"
                  title="افزودن معامله به این مرحله"
                >
                  <Plus className="w-4 h-4 group-hover:scale-110 transition-transform" />
                </button>

                {/* Footer stage deal counter (e.g. نمایش ۱ از ۱ معامله این مرحله) */}
                <div className="text-center text-[11px] text-crm-g400 pt-1">
                  نمایش {toPersianDigits(stageDeals.length)} از {toPersianDigits(stageDeals.length)} معامله این مرحله
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
