import { useState, useEffect, FormEvent } from 'react';
import { Plus, MoreHorizontal, X, Check, Edit2, Trash2, CheckCircle2 } from 'lucide-react';
import { ContactSegment, ContactSettingsConfig } from './types';
import { CrmSettingsLists } from '../../types';
import { crmApi } from '../../services/crmApi';
import { toPersianDigits } from '../../utils/persian';

const COLOR_PALETTE = [
  '#f28b82', // coral / pink (default from screenshot)
  '#000000', // black
  '#009688', // teal
  '#0288d1', // blue
  '#7b1fa2', // purple
  '#fbc02d', // amber
  '#388e3c', // green
  '#e64a19', // deep orange
  '#546e7a', // blue gray
];

const DEFAULT_SEGMENTS: ContactSegment[] = [
  {
    id: 'seg-1',
    title: 'نوع مخاطب',
    color: '#f28b82',
    showInContactForm: true,
    showInDealForm: true,
    showInCardForm: true,
    count: 2,
  },
];

interface SettingsContactsViewProps {
  settingsLists?: CrmSettingsLists;
  onRefreshBootstrap?: () => Promise<void>;
}

export default function SettingsContactsView({
  settingsLists,
  onRefreshBootstrap,
}: SettingsContactsViewProps) {
  const [subTab, setSubTab] = useState<'segment' | 'contactSettings'>('segment');

  // Segments (گروه‌بندی)
  const [segments, setSegments] = useState<ContactSegment[]>(
    () => settingsLists?.contactSegments || DEFAULT_SEGMENTS
  );

  // Settings config (تنظیمات)
  const [settingsConfig, setSettingsConfig] = useState<ContactSettingsConfig>(
    () => settingsLists?.contactConfig || { allowDuplicateContact: false }
  );

  useEffect(() => {
    if (settingsLists?.contactSegments) {
      setSegments(settingsLists.contactSegments);
    }
    if (settingsLists?.contactConfig) {
      setSettingsConfig(settingsLists.contactConfig);
    }
  }, [settingsLists]);

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSegment, setEditingSegment] = useState<ContactSegment | null>(null);
  const [formData, setFormData] = useState({
    title: '',
    color: '#000000',
    showInContactForm: true,
    showInDealForm: true,
    showInCardForm: true,
  });
  const [showColorPicker, setShowColorPicker] = useState(false);

  // Dropdown for segment pill
  const [activeDropdownId, setActiveDropdownId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const persistSegments = async (nextSegments: ContactSegment[], msg: string) => {
    setSegments(nextSegments);
    try {
      await crmApi.saveSettingsLists({ contactSegments: nextSegments });
      await onRefreshBootstrap?.();
      showToast(msg);
    } catch {
      showToast('خطا در ذخیره گروه‌بندی در سرور');
    }
  };

  const handleOpenAddModal = () => {
    setEditingSegment(null);
    setFormData({
      title: '',
      color: '#000000',
      showInContactForm: true,
      showInDealForm: true,
      showInCardForm: true,
    });
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (seg: ContactSegment) => {
    setEditingSegment(seg);
    setFormData({
      title: seg.title,
      color: seg.color,
      showInContactForm: seg.showInContactForm,
      showInDealForm: seg.showInDealForm,
      showInCardForm: seg.showInCardForm,
    });
    setActiveDropdownId(null);
    setIsModalOpen(true);
  };

  const handleSaveSegment = async (e: FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim()) {
      showToast('لطفاً عنوان گروه‌بندی را وارد نمایید.');
      return;
    }

    if (editingSegment) {
      const next = segments.map((s) =>
        s.id === editingSegment.id
          ? {
              ...s,
              title: formData.title.trim(),
              color: formData.color,
              showInContactForm: formData.showInContactForm,
              showInDealForm: formData.showInDealForm,
              showInCardForm: formData.showInCardForm,
            }
          : s
      );
      await persistSegments(next, 'گروه‌بندی با موفقیت در دیتابیس ویرایش شد.');
    } else {
      const newSeg: ContactSegment = {
        id: `seg-${Date.now()}`,
        title: formData.title.trim(),
        color: formData.color,
        showInContactForm: formData.showInContactForm,
        showInDealForm: formData.showInDealForm,
        showInCardForm: formData.showInCardForm,
        count: 0,
      };
      await persistSegments([...segments, newSeg], 'گروه‌بندی جدید با موفقیت در دیتابیس ذخیره شد.');
    }

    setIsModalOpen(false);
    setEditingSegment(null);
  };

  const handleDeleteSegment = async (id: string) => {
    setActiveDropdownId(null);
    const next = segments.filter((s) => s.id !== id);
    await persistSegments(next, 'گروه‌بندی حذف شد.');
  };

  return (
    <div className="flex-1 flex flex-col bg-[#f8fafc] text-right font-sans min-h-screen select-none" dir="rtl">
      {/* Toast */}
      {toastMessage && (
        <div className="fixed bottom-6 left-6 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-lg shadow-xl text-xs font-bold flex items-center gap-2 animate-in fade-in slide-in-from-bottom-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Top Tabs Bar - Matching Image 1 and Image 3 */}
      <div className="bg-white border-b border-slate-200 px-6 pt-3 flex items-center justify-between shadow-2xs">
        <div className="flex items-center gap-8 text-xs font-bold">
          {/* Tab: گروه‌بندی */}
          <button
            type="button"
            onClick={() => setSubTab('segment')}
            className={`pb-3 px-1 transition-colors cursor-pointer relative ${
              subTab === 'segment'
                ? 'text-slate-900 font-black'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <span>گروه‌بندی</span>
            {subTab === 'segment' && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#009688] rounded-full" />
            )}
          </button>

          {/* Tab: تنظیمات */}
          <button
            type="button"
            onClick={() => setSubTab('contactSettings')}
            className={`pb-3 px-1 transition-colors cursor-pointer relative ${
              subTab === 'contactSettings'
                ? 'text-slate-900 font-black'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <span>تنظیمات</span>
            {subTab === 'contactSettings' && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#009688] rounded-full" />
            )}
          </button>
        </div>

        {/* Action Button & Tags on Left - Shown when subTab is 'segment' */}
        {subTab === 'segment' && (
          <div className="flex items-center gap-3 pb-2.5">
            {/* Existing Segment Pills matching Image 1 */}
            {segments.map((seg) => (
              <div
                key={seg.id}
                className="relative flex items-center border border-slate-200 bg-white rounded px-2.5 py-1 text-xs text-slate-700 shadow-2xs"
              >
                {/* 3-dots action menu */}
                <button
                  type="button"
                  onClick={() =>
                    setActiveDropdownId(activeDropdownId === seg.id ? null : seg.id)
                  }
                  className="p-0.5 hover:bg-slate-100 rounded text-slate-400 hover:text-slate-700 ml-2 cursor-pointer"
                >
                  <MoreHorizontal className="w-3.5 h-3.5" />
                </button>

                {/* Dropdown Menu */}
                {activeDropdownId === seg.id && (
                  <div className="absolute top-full left-0 mt-1 w-28 bg-white rounded-md shadow-lg border border-slate-200 py-1 z-30 text-right text-xs">
                    <button
                      type="button"
                      onClick={() => handleOpenEditModal(seg)}
                      className="w-full px-3 py-1.5 hover:bg-slate-50 flex items-center justify-between text-slate-700 cursor-pointer"
                    >
                      <span>ویرایش</span>
                      <Edit2 className="w-3 h-3 text-slate-400" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSegment(seg.id)}
                      className="w-full px-3 py-1.5 hover:bg-rose-50 flex items-center justify-between text-rose-600 cursor-pointer"
                    >
                      <span>حذف</span>
                      <Trash2 className="w-3 h-3 text-rose-400" />
                    </button>
                  </div>
                )}

                {/* Tag label with count and color circle dot */}
                <span className="font-medium text-slate-800 ml-2">
                  {seg.title} ({toPersianDigits(seg.count)})
                </span>
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ backgroundColor: seg.color }}
                />
              </div>
            ))}

            {/* + افزودن گروه بندی جدید button matching Image 1 */}
            <button
              type="button"
              onClick={handleOpenAddModal}
              className="flex items-center gap-1.5 border border-[#009688] text-[#009688] hover:bg-teal-50 px-3 py-1 rounded text-xs font-bold transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>افزودن گروه بندی جدید</span>
            </button>
          </div>
        )}
      </div>

      {/* Main Content Area */}
      <div className="flex-1 p-6">
        {subTab === 'segment' ? (
          // Content for گروه‌بندی
          <div className="max-w-4xl mx-auto">
            {segments.length === 0 && (
              <div className="bg-white border border-slate-200 rounded-lg p-12 text-center text-slate-400 text-xs">
                هنوز گروه‌بندی‌ای تعریف نشده است. با کلیک بر روی «افزودن گروه بندی جدید» اولین گروه را بسازید.
              </div>
            )}
          </div>
        ) : (
          // Content for تنظیمات - Matching Image 3
          <div className="max-w-4xl mx-auto pt-4">
            <label className="flex items-center gap-3 cursor-pointer text-slate-800 text-xs font-medium">
              <input
                type="checkbox"
                checked={settingsConfig.allowDuplicateContact}
                onChange={async (e) => {
                  const nextCfg = { allowDuplicateContact: e.target.checked };
                  setSettingsConfig(nextCfg);
                  try {
                    await crmApi.saveSettingsLists({ contactConfig: nextCfg });
                    await onRefreshBootstrap?.();
                  } catch {
                    // ignore
                  }
                  showToast(
                    e.target.checked
                      ? 'اجازه ثبت شخص تکراری در سرور فعال شد.'
                      : 'ثبت شخص تکراری در سرور غیرفعال شد.'
                  );
                }}
                className="w-4 h-4 rounded border-slate-300 text-[#009688] focus:ring-[#009688] cursor-pointer"
              />
              <span>اجازه ثبت شخص تکراری داده شود</span>
            </label>
          </div>
        )}
      </div>

      {/* Modal: گروه‌بندی ها - Matching Image 2 */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-2xs p-4 animate-in fade-in">
          <div className="bg-white w-full max-w-lg shadow-2xl rounded-none overflow-hidden flex flex-col text-right font-sans text-xs">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-800">گروه‌بندی ها</h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <form onSubmit={handleSaveSegment} className="flex-1 flex flex-col">
              <div className="p-6 space-y-5">
                {/* Title */}
                <div>
                  <label className="block text-slate-700 text-xs mb-1.5">
                    عنوان
                  </label>
                  <input
                    type="text"
                    value={formData.title}
                    onChange={(e) =>
                      setFormData({ ...formData, title: e.target.value })
                    }
                    placeholder=""
                    className="w-full px-3 py-2 border border-slate-300 rounded-none bg-white text-slate-800 text-xs focus:outline-none focus:border-[#009688]"
                    autoFocus
                  />
                </div>

                {/* Background color */}
                <div className="relative flex items-center justify-between pt-1 pb-2 border-b border-slate-100">
                  <span className="text-slate-700 text-xs">رنگ پس زمینه</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowColorPicker(!showColorPicker)}
                      className="w-6 h-6 rounded-none border border-slate-300 shadow-2xs cursor-pointer transition-transform hover:scale-105"
                      style={{ backgroundColor: formData.color }}
                      title="انتخاب رنگ"
                    />
                  </div>

                  {/* Color Palette Popover */}
                  {showColorPicker && (
                    <div className="absolute left-0 top-10 bg-white border border-slate-200 shadow-lg p-2 flex gap-1.5 z-40">
                      {COLOR_PALETTE.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => {
                            setFormData({ ...formData, color: c });
                            setShowColorPicker(false);
                          }}
                          className={`w-5 h-5 cursor-pointer border ${
                            formData.color === c
                              ? 'border-slate-800 ring-2 ring-slate-400'
                              : 'border-transparent'
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                  )}
                </div>

                {/* Checkboxes matching Image 2 */}
                <div className="space-y-4 pt-2">
                  <label className="flex items-center gap-3 cursor-pointer text-slate-700">
                    <input
                      type="checkbox"
                      checked={formData.showInContactForm}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          showInContactForm: e.target.checked,
                        })
                      }
                      className="w-4 h-4 rounded-none accent-[#009688] cursor-pointer"
                    />
                    <span>نمایش این گروه در لیست گروهبندی فرم درج شخص</span>
                  </label>

                  <label className="flex items-center gap-3 cursor-pointer text-slate-700">
                    <input
                      type="checkbox"
                      checked={formData.showInDealForm}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          showInDealForm: e.target.checked,
                        })
                      }
                      className="w-4 h-4 rounded-none accent-[#009688] cursor-pointer"
                    />
                    <span>نمایش این گروه در لیست گروهبندی فرم درج معامله</span>
                  </label>

                  <label className="flex items-center gap-3 cursor-pointer text-slate-700">
                    <input
                      type="checkbox"
                      checked={formData.showInCardForm}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          showInCardForm: e.target.checked,
                        })
                      }
                      className="w-4 h-4 rounded-none accent-[#009688] cursor-pointer"
                    />
                    <span>نمایش این گروه در لیست گروهبندی فرم درج کارت</span>
                  </label>
                </div>
              </div>

              {/* Modal Footer - Exactly matching Image 2 50/50 split */}
              <div className="flex w-full mt-auto">
                <button
                  type="submit"
                  className="w-1/2 bg-[#00a65a] hover:bg-[#008d4c] text-white py-3 text-center font-bold text-xs cursor-pointer transition-colors"
                >
                  ذخیره
                </button>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="w-1/2 bg-[#6c757d] hover:bg-[#5a6268] text-white py-3 text-center font-bold text-xs cursor-pointer transition-colors"
                >
                  انصراف
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
