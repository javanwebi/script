import React, { useState } from 'react';
import { X, Zap, Sparkles, Plus, Check, Info } from 'lucide-react';
import { SMSAutomationRule, Pipeline, SMSLine, SMSTemplate } from '../types';

interface AddSMSAutomationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (rule: SMSAutomationRule) => void;
  pipelines: Pipeline[];
  lines: SMSLine[];
  templates: SMSTemplate[];
}

export default function AddSMSAutomationModal({
  isOpen,
  onClose,
  onSave,
  pipelines,
  lines,
  templates,
}: AddSMSAutomationModalProps) {
  const [title, setTitle] = useState('');
  const [selectedPipelineId, setSelectedPipelineId] = useState(pipelines[0]?.id || 'pipeline-sms');
  const [selectedStageId, setSelectedStageId] = useState('');
  const [senderNumber, setSenderNumber] = useState(lines[0]?.number || '۰۲۱۹۱۰۰۲۸۳۰');
  const [sendTo, setSendTo] = useState<'buyer' | 'owner' | 'custom'>('buyer');
  const [message, setMessage] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');

  // Selected pipeline's stages
  const currentPipeline = pipelines.find((p) => p.id === selectedPipelineId) || pipelines[0];
  const stages = currentPipeline?.stages || [];

  // Update initial stage when pipeline changes
  React.useEffect(() => {
    if (stages.length > 0 && !selectedStageId) {
      setSelectedStageId(stages[0].id);
    }
  }, [stages, selectedStageId]);

  if (!isOpen) return null;

  const handleInsertVariable = (variableTag: string) => {
    setMessage((prev) => prev + variableTag);
  };

  const handleSelectTemplate = (tplId: string) => {
    setSelectedTemplateId(tplId);
    if (!tplId) return;
    const tpl = templates.find((t) => t.id === tplId);
    if (tpl) {
      setMessage(tpl.message);
      if (!title) {
        setTitle(`ارسال خودکار: ${tpl.title}`);
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) {
      alert('لطفاً عنوان قانون و متن پیامک را وارد کنید.');
      return;
    }

    const matchedStage = stages.find((s) => s.id === selectedStageId);
    const newRule: SMSAutomationRule = {
      id: `auto-${Date.now()}`,
      title: title.trim(),
      pipelineId: currentPipeline?.id || 'pipeline-sms',
      pipelineName: currentPipeline?.name || 'کاریز',
      stageId: selectedStageId || stages[0]?.id || 'lead',
      stageName: matchedStage?.title || 'مرحله کاریز',
      templateId: selectedTemplateId || undefined,
      message: message.trim(),
      senderNumber,
      isActive: true,
      sendTo,
    };

    onSave(newRule);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-crm-g900/60 backdrop-blur-xs transition-opacity animate-in fade-in duration-200">
      <div
        className="bg-white rounded-2xl shadow-2xl border border-crm-g200 w-full max-w-xl overflow-hidden flex flex-col text-right"
        dir="rtl"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-crm-g100 flex items-center justify-between bg-crm-g50/70">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-crm-info-soft border border-crm-info-soft flex items-center justify-center text-crm-info shadow-2xs">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-crm-g800">
                افزودن قانون اتوماسیون پیامکی در کاریز
              </h3>
              <p className="text-xs text-crm-g500 mt-0.5">
                تعریف محرک خودکار برای ارسال آنی پیامک هنگام تغییر وضعیت معامله در کاریز
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-crm-g400 hover:text-crm-g600 hover:bg-crm-g100 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
          {/* Title */}
          <div className="space-y-1">
            <label className="font-bold text-crm-g700">عنوان قانون اتوماسیون:*</label>
            <input
              type="text"
              placeholder="مثال: پیامک خوش‌آمدگویی و صدور فاکتور در کاریز سایت"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full text-xs px-3 py-2 border border-crm-g200 rounded-lg focus:outline-none focus:border-crm-brand-hover"
              required
            />
          </div>

          {/* Trigger Condition: Pipeline & Stage */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-bold text-crm-g700">کاریز مربوطه:*</label>
              <select
                value={selectedPipelineId}
                onChange={(e) => {
                  setSelectedPipelineId(e.target.value);
                  const p = pipelines.find((pipe) => pipe.id === e.target.value);
                  if (p?.stages && p.stages.length > 0) {
                    setSelectedStageId(p.stages[0].id);
                  }
                }}
                className="w-full text-xs px-3 py-2 border border-crm-g200 rounded-lg focus:outline-none focus:border-crm-brand-hover bg-white"
              >
                {pipelines.map((pipe) => (
                  <option key={pipe.id} value={pipe.id}>
                    {pipe.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-bold text-crm-g700">مرحله کاریز فعال‌کننده (Trigger):*</label>
              <select
                value={selectedStageId}
                onChange={(e) => setSelectedStageId(e.target.value)}
                className="w-full text-xs px-3 py-2 border border-crm-g200 rounded-lg focus:outline-none focus:border-crm-brand-hover bg-white"
              >
                {stages.map((stage) => (
                  <option key={stage.id} value={stage.id}>
                    ورود به مرحله: {stage.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Sender & Recipient */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-bold text-crm-g700">خط ارسال‌کننده:</label>
              <select
                value={senderNumber}
                onChange={(e) => setSenderNumber(e.target.value)}
                className="w-full text-xs px-3 py-2 border border-crm-g200 rounded-lg focus:outline-none focus:border-crm-brand-hover bg-white"
              >
                {lines.map((l) => (
                  <option key={l.id} value={l.number}>
                    {l.number} ({l.name})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-bold text-crm-g700">گیرنده پیامک:</label>
              <select
                value={sendTo}
                onChange={(e) => setSendTo(e.target.value as any)}
                className="w-full text-xs px-3 py-2 border border-crm-g200 rounded-lg focus:outline-none focus:border-crm-brand-hover bg-white"
              >
                <option value="buyer">خریدار / مخاطب معامله</option>
                <option value="owner">مسئول معامله در دیدار</option>
              </select>
            </div>
          </div>

          {/* Choose from Template */}
          <div className="space-y-1">
            <label className="font-bold text-crm-g700 flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-crm-brand-hover" />
              <span>انتخاب از قالب‌های آماده (اختیاری):</span>
            </label>
            <select
              value={selectedTemplateId}
              onChange={(e) => handleSelectTemplate(e.target.value)}
              className="w-full text-xs px-3 py-2 border border-crm-g200 rounded-lg focus:outline-none focus:border-crm-brand-hover bg-white"
            >
              <option value="">-- متن اختصاصی خود را بنویسید --</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} ({t.category})
                </option>
              ))}
            </select>
          </div>

          {/* Dynamic Tags */}
          <div className="space-y-1">
            <span className="text-[11px] font-medium text-crm-g500">درج متغیر هوشمند:</span>
            <div className="flex flex-wrap gap-1">
              {[
                { tag: '{نام_مخاطب}', label: 'نام مخاطب' },
                { tag: '{نام_شرکت}', label: 'نام شرکت' },
                { tag: '{نام_مسئول}', label: 'مسئول معامله' },
                { tag: '{لینک_اختصاصی}', label: 'لینک پرداخت / فاکتور' },
                { tag: '{کد_پیگیری}', label: 'کد پیگیری' },
              ].map((v) => (
                <button
                  key={v.tag}
                  type="button"
                  onClick={() => handleInsertVariable(v.tag)}
                  className="text-[11px] bg-crm-g100 hover:bg-crm-brand-soft hover:text-crm-brand-hover text-crm-g700 px-2 py-1 rounded-md transition-colors border border-crm-g200 cursor-pointer"
                >
                  + {v.label}
                </button>
              ))}
            </div>
          </div>

          {/* Message Text */}
          <div className="space-y-1">
            <label className="font-bold text-crm-g700">متن پیامک اتوماسیون:*</label>
            <textarea
              rows={4}
              placeholder="متن پیامک را همراه با متغیرهای پویا اینجا بنویسید..."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full text-xs p-3 border border-crm-g200 rounded-xl focus:outline-none focus:border-crm-brand-hover leading-relaxed"
              required
            />
          </div>

          {/* Footer Action */}
          <div className="pt-3 border-t border-crm-g100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-crm-g600 hover:bg-crm-g100 rounded-xl transition-colors cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              className="px-6 py-2 text-xs font-bold text-white bg-crm-brand-hover hover:bg-crm-brand-hover rounded-xl shadow-xs transition-all cursor-pointer flex items-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>ذخیره و فعال‌سازی قانون</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
