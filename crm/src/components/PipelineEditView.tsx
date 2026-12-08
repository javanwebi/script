import { useState, useRef } from 'react';
import {
  Edit2,
  Info,
  Scale,
  Bell,
  List,
  Plus,
  ChevronLeft,
  ChevronRight,
  Check,
} from 'lucide-react';
import { Pipeline, Stage } from '../types';

interface PipelineEditViewProps {
  pipeline: Pipeline;
  isNewPipeline?: boolean;
  onSave: (updatedPipeline: Pipeline) => void;
  onCancel: () => void;
  onDeletePipeline: (pipelineId: string) => void;
}

export default function PipelineEditView({
  pipeline,
  isNewPipeline = false,
  onSave,
  onCancel,
  onDeletePipeline,
}: PipelineEditViewProps) {
  // Local state for editing the pipeline
  const [pipelineName, setPipelineName] = useState(
    isNewPipeline && pipeline.name === 'کاریز جدید' ? '' : pipeline.name
  );
  const [dealSuccessRate, setDealSuccessRate] = useState(pipeline.dealSuccessRate ?? true);
  const [rottenRateAll, setRottenRateAll] = useState(pipeline.rottenRateAll ?? true);

  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const [stages, setStages] = useState<Stage[]>(
    pipeline.stages.map((s) => ({
      ...s,
      description: s.description || '',
      successRate: s.successRate ?? 100,
      stagnantIndicator: s.stagnantIndicator ?? false,
      rottenIndicator: s.rottenIndicator ?? false,
    }))
  );

  // Scroll left and right handlers for navigation buttons (< and >)
  const handleScroll = (direction: 'left' | 'right') => {
    if (scrollContainerRef.current) {
      const scrollAmount = 320;
      scrollContainerRef.current.scrollBy({
        left: direction === 'left' ? -scrollAmount : scrollAmount,
        behavior: 'smooth',
      });
    }
  };

  // Update a single stage field
  const handleUpdateStage = (stageId: string, field: keyof Stage, value: unknown) => {
    setStages((prev) =>
      prev.map((s) => (s.id === stageId ? { ...s, [field]: value } : s))
    );
  };

  // Add new stage
  const handleAddStage = (insertIndex?: number) => {
    const newStage: Stage = {
      id: `stage-${Date.now()}`,
      title: 'مرحله جدید',
      description: '',
      successRate: 100,
      stagnantIndicator: false,
      rottenIndicator: false,
      order: stages.length + 1,
    };

    if (insertIndex !== undefined && insertIndex >= 0) {
      const updated = [...stages];
      updated.splice(insertIndex, 0, newStage);
      setStages(updated.map((s, idx) => ({ ...s, order: idx + 1 })));
    } else {
      setStages([...stages, newStage]);
    }
  };

  // Delete a stage
  const handleDeleteStage = (stageId: string) => {
    if (stages.length <= 1) {
      alert('کاریز باید حداقل دارای یک مرحله باشد.');
      return;
    }
    setStages((prev) =>
      prev.filter((s) => s.id !== stageId).map((s, idx) => ({ ...s, order: idx + 1 }))
    );
  };

  const handleSave = () => {
    const finalName = pipelineName.trim() || 'کاریز بدون عنوان';
    onSave({
      ...pipeline,
      name: finalName,
      dealSuccessRate,
      rottenRateAll,
      stages,
    });
  };

  return (
    <div className="relative flex-1 flex flex-col bg-[#f4f6f9] select-none text-right">
      {/* Top Action & Setting Bar (Directly matching Image 2 for edit & Image 3 for add!) */}
      <div className="bg-white border-b border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-xs sticky top-0 z-30">
        {/* Right Section: Editable Pipeline Name & Global Toggles */}
        <div className="flex items-center flex-wrap gap-4 sm:gap-6">
          {/* Pipeline Name input with pencil icon */}
          <div className="relative flex items-center border border-slate-300 rounded-md bg-white focus-within:border-teal-500 focus-within:ring-1 focus-within:ring-teal-500 transition-all">
            <input
              type="text"
              value={pipelineName}
              onChange={(e) => setPipelineName(e.target.value)}
              className="text-xs sm:text-sm font-bold text-slate-800 px-3 py-1.5 focus:outline-none w-36 sm:w-48 text-right"
              placeholder="عنوان کاریز"
              autoFocus={isNewPipeline}
            />
            <div className="p-2 text-slate-400 border-r border-slate-200">
              <Edit2 className="w-4 h-4" />
            </div>
          </div>

          {/* Toggle: احتمال موفقیت معامله */}
          <div className="flex items-center gap-2 text-xs text-slate-700">
            <button
              type="button"
              onClick={() => setDealSuccessRate(!dealSuccessRate)}
              className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors cursor-pointer ${
                dealSuccessRate ? 'bg-[#ea580c]' : 'bg-slate-300'
              }`}
            >
              <div
                className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
                  dealSuccessRate ? '-translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
            <span
              className="text-slate-400 hover:text-slate-600 cursor-pointer"
              title="محاسبه احتمال موفقیت وزنی برای معاملات"
            >
              <Info className="w-3.5 h-3.5" />
            </span>
            <span className="font-medium">احتمال موفقیت معامله</span>
          </div>

          {/* Toggle: شاخص فاسد کلی */}
          <div className="flex items-center gap-2 text-xs text-slate-700">
            <button
              type="button"
              onClick={() => setRottenRateAll(!rottenRateAll)}
              className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors cursor-pointer ${
                rottenRateAll ? 'bg-[#ea580c]' : 'bg-slate-300'
              }`}
            >
              <div
                className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
                  rottenRateAll ? '-translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
            <span
              className="text-slate-400 hover:text-slate-600 cursor-pointer"
              title="نمایش معاملات فاسد و گذشته از تاریخ موعد"
            >
              <Info className="w-3.5 h-3.5" />
            </span>
            <span className="font-medium">شاخص فاسد کلی</span>
          </div>
        </div>

        {/* Left Section: Delete (only when editing), Cancel, Save */}
        <div className="flex items-center gap-2">
          {/* Delete Pipeline Button: Only visible when editing existing pipeline (Image 2), hidden on new pipeline (Image 3) */}
          {!isNewPipeline && (
            <button
              onClick={() => {
                if (confirm('آیا از حذف این کاریز و مراحل آن اطمینان دارید؟')) {
                  onDeletePipeline(pipeline.id);
                }
              }}
              className="border border-red-500 text-red-600 hover:bg-red-50 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer"
            >
              حذف کاریز
            </button>
          )}

          {/* Cancel Button */}
          <button
            onClick={onCancel}
            className="border border-slate-300 text-slate-700 hover:bg-slate-100 px-4 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer"
          >
            انصراف
          </button>

          {/* Save Button (Green) */}
          <button
            onClick={handleSave}
            className="bg-[#00a86b] hover:bg-[#00925d] text-white px-5 py-1.5 rounded-md text-xs font-bold shadow-xs hover:shadow transition-all cursor-pointer flex items-center gap-1.5"
          >
            <Check className="w-4 h-4" />
            <span>ذخیره</span>
          </button>
        </div>
      </div>

      {/* Floating horizontal navigation arrow on the Left edge (< as seen in Images 2 & 3) */}
      <button
        onClick={() => handleScroll('left')}
        className="absolute left-2 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full bg-slate-800/70 hover:bg-slate-800 text-white flex items-center justify-center shadow-lg transition-all cursor-pointer opacity-80 hover:opacity-100"
        title="اسکرول به چپ"
      >
        <ChevronLeft className="w-5 h-5" />
      </button>

      {/* Floating horizontal navigation arrow on the Right edge (> as seen in Images 2 & 3) */}
      <button
        onClick={() => handleScroll('right')}
        className="absolute right-2 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full bg-slate-800/70 hover:bg-slate-800 text-white flex items-center justify-center shadow-lg transition-all cursor-pointer opacity-80 hover:opacity-100"
        title="اسکرول به راست"
      >
        <ChevronRight className="w-5 h-5" />
      </button>

      {/* Main Stages Editor Canvas with Horizontal Scroll */}
      <div
        ref={scrollContainerRef}
        className="relative flex-1 p-4 overflow-x-auto scroll-smooth"
      >
        {/* Stages columns list */}
        <div className="flex items-start gap-3 min-w-max pb-12 pt-2">
          {stages.map((stage, index) => {
            const isFirstStage = index === 0;
            const isLastStage = index === stages.length - 1;

            return (
              <div key={stage.id} className="flex items-start">
                <div className="w-[280px] flex-shrink-0 flex flex-col">
                  {/* Chevron Header in Edit Mode */}
                  <div className="relative mb-3 h-10 flex items-center justify-center">
                    <svg
                      className="absolute inset-0 w-full h-full filter drop-shadow-2xs"
                      viewBox="0 0 280 40"
                      preserveAspectRatio="none"
                    >
                      {isFirstStage ? (
                        <path
                          d="M 280,2 L 14,2 L 0,20 L 14,38 L 280,38 Z"
                          fill="#ffffff"
                          stroke="#cbd5e1"
                          strokeWidth="1"
                        />
                      ) : isLastStage ? (
                        <path
                          d="M 280,2 L 266,20 L 280,38 L 0,38 L 0,2 Z"
                          fill="#ffffff"
                          stroke="#cbd5e1"
                          strokeWidth="1"
                        />
                      ) : (
                        <path
                          d="M 280,2 L 266,20 L 280,38 L 14,38 L 0,20 L 14,2 Z"
                          fill="#ffffff"
                          stroke="#cbd5e1"
                          strokeWidth="1"
                        />
                      )}
                    </svg>
                    <span className="relative z-10 px-3 text-xs font-bold text-slate-700 truncate max-w-[220px]">
                      {stage.title}
                    </span>
                  </div>

                  {/* Stage Edit Card (Matching Images 2 & 3 exactly) */}
                  <div className="bg-white rounded-md border border-slate-200 shadow-xs p-3.5 space-y-3.5">
                    {/* عنوان مرحله */}
                    <div>
                      <div className="flex items-center justify-between text-slate-600 mb-1.5 text-xs">
                        <div className="flex items-center gap-1.5 font-bold">
                          <Edit2 className="w-3.5 h-3.5 text-slate-500" />
                          <span>عنوان مرحله</span>
                        </div>
                        <span
                          className="text-slate-400 cursor-pointer"
                          title="نام این مرحله از فرآیند کاریز"
                        >
                          <Info className="w-3.5 h-3.5" />
                        </span>
                      </div>
                      <input
                        type="text"
                        value={stage.title}
                        onChange={(e) => handleUpdateStage(stage.id, 'title', e.target.value)}
                        className="w-full text-xs p-2 border border-slate-300 rounded focus:outline-none focus:border-teal-500 text-right font-medium"
                      />
                    </div>

                    {/* توضیحات مرحله */}
                    <div>
                      <div className="flex items-center justify-between text-slate-600 mb-1.5 text-xs">
                        <div className="flex items-center gap-1.5 font-bold">
                          <List className="w-3.5 h-3.5 text-slate-500" />
                          <span>توضیحات مرحله</span>
                        </div>
                        <span
                          className="text-slate-400 cursor-pointer"
                          title="راهنما و شرح وظایف این مرحله برای کارشناسان فروش"
                        >
                          <Info className="w-3.5 h-3.5" />
                        </span>
                      </div>
                      <textarea
                        rows={3}
                        value={stage.description || ''}
                        onChange={(e) =>
                          handleUpdateStage(stage.id, 'description', e.target.value)
                        }
                        placeholder="توضیحات اختیاری..."
                        className="w-full text-xs p-2 border border-slate-300 rounded focus:outline-none focus:border-teal-500 text-right resize-none"
                      />
                    </div>

                    {/* احتمال موفقیت معامله */}
                    <div>
                      <div className="flex items-center justify-between text-slate-600 mb-1.5 text-xs">
                        <div className="flex items-center gap-1.5 font-bold">
                          <Scale className="w-3.5 h-3.5 text-slate-500" />
                          <span>احتمال موفقیت معامله</span>
                        </div>
                        <span
                          className="text-slate-400 cursor-pointer"
                          title="درصد احتمال بستن موفق معامله در این مرحله"
                        >
                          <Info className="w-3.5 h-3.5" />
                        </span>
                      </div>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={stage.successRate ?? 100}
                        onChange={(e) =>
                          handleUpdateStage(stage.id, 'successRate', Number(e.target.value))
                        }
                        className="w-full text-xs p-2 border border-slate-300 rounded focus:outline-none focus:border-teal-500 text-center font-mono font-bold"
                      />
                    </div>

                    {/* شاخص راکد */}
                    <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-xs text-slate-700">
                      <div className="flex items-center gap-1.5 font-medium">
                        <Bell className="w-3.5 h-3.5 text-slate-400" />
                        <span>شاخص راکد</span>
                        <span
                          className="text-slate-400 cursor-pointer"
                          title="هشدار راکد ماندن معامله در صورت عدم فعالیت پس از مدت مشخص"
                        >
                          <Info className="w-3 h-3" />
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateStage(
                            stage.id,
                            'stagnantIndicator',
                            !stage.stagnantIndicator
                          )
                        }
                        className={`w-9 h-5 flex items-center rounded-full p-0.5 transition-colors cursor-pointer ${
                          stage.stagnantIndicator ? 'bg-[#ea580c]' : 'bg-slate-300'
                        }`}
                      >
                        <div
                          className={`bg-white w-4 h-4 rounded-full shadow-xs transform transition-transform ${
                            stage.stagnantIndicator ? '-translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* شاخص فاسد */}
                    <div className="flex items-center justify-between text-xs text-slate-700">
                      <div className="flex items-center gap-1.5 font-medium">
                        <Bell className="w-3.5 h-3.5 text-slate-400" />
                        <span>شاخص فاسد</span>
                        <span
                          className="text-slate-400 cursor-pointer"
                          title="علامت‌گذاری معامله به عنوان فاسد در صورت گذشت زمان زیاد بدون نتیجه"
                        >
                          <Info className="w-3 h-3" />
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateStage(stage.id, 'rottenIndicator', !stage.rottenIndicator)
                        }
                        className={`w-9 h-5 flex items-center rounded-full p-0.5 transition-colors cursor-pointer ${
                          stage.rottenIndicator ? 'bg-[#ea580c]' : 'bg-slate-300'
                        }`}
                      >
                        <div
                          className={`bg-white w-4 h-4 rounded-full shadow-xs transform transition-transform ${
                            stage.rottenIndicator ? '-translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* حذف مرحله (برای مراحل قابل حذف، مثل مرحله ۳ در تصاویر ۲ و ۳) */}
                    {stages.length > 1 && (
                      <div className="pt-2 border-t border-slate-100 flex justify-center">
                        <button
                          onClick={() => handleDeleteStage(stage.id)}
                          className="w-full border border-red-500 text-red-600 hover:bg-red-50 py-1.5 rounded text-xs font-semibold transition-colors cursor-pointer"
                        >
                          حذف مرحله
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Plus connector between stages to insert a new stage */}
                <div className="h-10 flex items-center justify-center px-1">
                  <button
                    onClick={() => handleAddStage(index + 1)}
                    className="w-6 h-6 rounded-full bg-white border border-slate-300 hover:border-teal-500 text-slate-400 hover:text-teal-600 flex items-center justify-center shadow-xs transition-colors cursor-pointer text-xs"
                    title="افزودن مرحله جدید در این جایگاه"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}

          {/* The Add Stage Box on the left side (Directly matching Images 2 & 3!) */}
          <div className="w-[280px] flex-shrink-0 flex flex-col">
            <div className="h-10 border border-dashed border-slate-300 rounded-t-md bg-white/70 flex items-center justify-center text-xs font-bold text-slate-500 mb-3">
              + افزودن مرحله جدید
            </div>

            <div className="bg-white/80 border border-slate-200 rounded-md p-6 flex flex-col items-center justify-center text-center space-y-4 min-h-[380px]">
              <p className="text-xs text-slate-500 leading-relaxed max-w-[200px]">
                مراحل یک کاریز گام‌های فرآیند فروش شما را نمایش می‌دهد.
              </p>

              <button
                onClick={() => handleAddStage()}
                className="bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 px-4 py-2 rounded-md text-xs font-bold transition-colors cursor-pointer"
              >
                افزودن مرحله جدید
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
