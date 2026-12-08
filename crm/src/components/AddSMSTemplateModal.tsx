import React, { useState } from 'react';
import { X, Sparkles, Plus, Tag, Check, Info } from 'lucide-react';
import { SMSTemplate } from '../types';
import { toPersianDigits } from '../utils/persian';

interface AddSMSTemplateModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (template: SMSTemplate) => void;
  initialTemplate?: SMSTemplate | null;
}

export default function AddSMSTemplateModal({
  isOpen,
  onClose,
  onSave,
  initialTemplate,
}: AddSMSTemplateModalProps) {
  const [title, setTitle] = useState(initialTemplate?.title || '');
  const [category, setCategory] = useState(initialTemplate?.category || 'فروش و مالی');
  const [message, setMessage] = useState(initialTemplate?.message || '');
  const [tagsInput, setTagsInput] = useState(initialTemplate?.tags?.join('، ') || '');

  React.useEffect(() => {
    if (initialTemplate) {
      setTitle(initialTemplate.title);
      setCategory(initialTemplate.category);
      setMessage(initialTemplate.message);
      setTagsInput(initialTemplate.tags?.join('، ') || '');
    } else {
      setTitle('');
      setCategory('فروش و مالی');
      setMessage('');
      setTagsInput('');
    }
  }, [initialTemplate, isOpen]);

  if (!isOpen) return null;

  const charCount = message.length;
  const partsCount = charCount <= 70 ? 1 : Math.ceil((charCount - 70) / 67) + 1;

  const handleInsertVariable = (variableTag: string) => {
    setMessage((prev) => prev + variableTag);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) {
      alert('لطفاً عنوان و متن قالب را وارد کنید.');
      return;
    }

    const tags = tagsInput
      .split(/[،,]/)
      .map((t) => t.trim())
      .filter(Boolean);

    const newTemplate: SMSTemplate = {
      id: initialTemplate?.id || `tpl-${Date.now()}`,
      title: title.trim(),
      category,
      message: message.trim(),
      charactersCount: charCount,
      partsCount,
      tags: tags.length > 0 ? tags : ['قالب پیامک'],
      usageCount: initialTemplate?.usageCount || 0,
    };

    onSave(newTemplate);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs transition-opacity animate-in fade-in duration-200">
      <div
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl overflow-hidden flex flex-col text-right"
        dir="rtl"
      >
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-100 flex items-center justify-center text-teal-700 shadow-2xs">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-800">
                {initialTemplate ? 'ویرایش قالب پیامک' : 'افزودن قالب پیامک جدید'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                تعریف متن آماده همراه با متغیرهای هوشمند جهت استفاده سریع در ارسال‌ها
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-bold text-slate-700">عنوان قالب:*</label>
              <input
                type="text"
                placeholder="مثال: یادآوری جلسه و مشاوره"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full text-xs px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                required
              />
            </div>
            <div className="space-y-1">
              <label className="font-bold text-slate-700">دسته‌بندی:</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full text-xs px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600 bg-white"
              >
                <option value="شروع ارتباط">شروع ارتباط (ورودی)</option>
                <option value="فروش و مالی">فروش و مالی</option>
                <option value="پیگیری">پیگیری و تماس</option>
                <option value="مناسبت‌ها">مناسبت‌ها و تبریک</option>
                <option value="پشتیبانی">پشتیبانی و رضایت‌سنجی</option>
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <span className="text-[11px] font-medium text-slate-500">درج متغیر پویا:</span>
            <div className="flex flex-wrap gap-1">
              {[
                { tag: '{نام_مخاطب}', label: 'نام مخاطب' },
                { tag: '{نام_شرکت}', label: 'نام شرکت' },
                { tag: '{نام_مسئول}', label: 'مسئول فروش' },
                { tag: '{لینک_اختصاصی}', label: 'لینک اختصاصی' },
                { tag: '{کد_پیگیری}', label: 'کد پیگیری' },
              ].map((v) => (
                <button
                  key={v.tag}
                  type="button"
                  onClick={() => handleInsertVariable(v.tag)}
                  className="text-[11px] bg-slate-100 hover:bg-teal-50 hover:text-teal-800 text-slate-700 px-2 py-1 rounded-md transition-colors border border-slate-200 cursor-pointer"
                >
                  + {v.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="font-bold text-slate-700">متن الگو:*</label>
              <div className="flex items-center gap-2 font-mono text-[11px] text-slate-500">
                <span>{toPersianDigits(charCount)} کاراکتر</span>
                <span className="bg-teal-50 text-teal-800 font-bold px-1.5 py-0.5 rounded border border-teal-200">
                  {toPersianDigits(partsCount)} پارت
                </span>
              </div>
            </div>
            <textarea
              rows={5}
              placeholder="متن قالب را با متغیرها اینجا بنویسید..."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full text-xs p-3 border border-slate-200 rounded-xl focus:outline-none focus:border-teal-600 leading-relaxed"
              required
            />
          </div>

          <div className="space-y-1">
            <label className="font-bold text-slate-700">برچسب‌ها (با کاما جدا کنید):</label>
            <input
              type="text"
              placeholder="مثال: فروش، پیش فاکتور، پیگیری"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              className="w-full text-xs px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              className="px-5 py-2 font-bold text-white bg-teal-700 hover:bg-teal-800 rounded-xl shadow-xs transition-all cursor-pointer flex items-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>{initialTemplate ? 'بروزرسانی قالب' : 'ذخیره قالب پیامک'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
