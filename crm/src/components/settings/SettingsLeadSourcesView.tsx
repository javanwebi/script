import { useState, useEffect, FormEvent } from 'react';
import { MoreHorizontal, X, Edit2, Trash2, CheckCircle2 } from 'lucide-react';
import { LeadSourceItem } from './types';
import { CrmSettingsLists } from '../../types';
import { crmApi } from '../../services/crmApi';

interface SettingsLeadSourcesViewProps {
  settingsLists?: CrmSettingsLists;
  onRefreshBootstrap?: () => Promise<void>;
  onShowToast?: (msg: string, type?: 'success' | 'error') => void;
}

export default function SettingsLeadSourcesView({
  settingsLists,
  onRefreshBootstrap,
  onShowToast,
}: SettingsLeadSourcesViewProps) {
  const [sources, setSources] = useState<LeadSourceItem[]>(() =>
    (settingsLists?.leadSources || []).map((s) => ({
      id: s.id,
      title: s.title,
      cost: s.revenue || 0,
      isActive: true,
    }))
  );

  useEffect(() => {
    if (settingsLists?.leadSources) {
      setSources(
        settingsLists.leadSources.map((s) => ({
          id: s.id,
          title: s.title,
          cost: s.revenue || 0,
          isActive: true,
        }))
      );
    }
  }, [settingsLists?.leadSources]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSource, setEditingSource] = useState<LeadSourceItem | null>(null);
  const [sourceTitle, setSourceTitle] = useState('');
  const [activeDropdownId, setActiveDropdownId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    if (onShowToast) {
      onShowToast(msg);
      return;
    }
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const persistSources = async (next: LeadSourceItem[]) => {
    setSources(next);
    try {
      await crmApi.saveSettingsLists({
        leadSources: next.map((s) => ({
          id: s.id,
          title: s.title,
          deals: 0,
          revenue: s.cost || 0,
        })),
      });
      await onRefreshBootstrap?.();
    } catch (err: any) {
      onShowToast?.(err?.message || 'خطا در ذخیره شیوه‌های آشنایی', 'error');
    }
  };

  const handleOpenAddModal = () => {
    setEditingSource(null);
    setSourceTitle('');
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (item: LeadSourceItem) => {
    setEditingSource(item);
    setSourceTitle(item.title);
    setActiveDropdownId(null);
    setIsModalOpen(true);
  };

  const handleSaveSource = async (e: FormEvent) => {
    e.preventDefault();
    if (!sourceTitle.trim()) {
      showToast('لطفاً عنوان شیوه آشنایی را وارد نمایید.');
      return;
    }

    if (editingSource) {
      const next = sources.map((s) =>
        s.id === editingSource.id ? { ...s, title: sourceTitle.trim() } : s
      );
      await persistSources(next);
      showToast('شیوه آشنایی با موفقیت ویرایش و ذخیره شد.');
    } else {
      const newItem: LeadSourceItem = {
        id: `ls-${Date.now()}`,
        title: sourceTitle.trim(),
        cost: 0,
        isActive: true,
      };
      await persistSources([...sources, newItem]);
      showToast('شیوه آشنایی جدید با موفقیت ذخیره شد.');
    }

    setIsModalOpen(false);
    setEditingSource(null);
    setSourceTitle('');
  };

  const handleDeleteSource = async (id: string) => {
    setActiveDropdownId(null);
    const next = sources.filter((s) => s.id !== id);
    await persistSources(next);
    showToast('شیوه آشنایی حذف شد.');
  };

  const handleToggleActive = (id: string) => {
    setSources((prev) =>
      prev.map((s) => {
        if (s.id === id) {
          const nextState = !s.isActive;
          showToast(nextState ? 'شیوه آشنایی فعال شد.' : 'شیوه آشنایی غیرفعال شد.');
          return { ...s, isActive: nextState };
        }
        return s;
      })
    );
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

      {/* Top Header matching Image 5 */}
      <div className="bg-white border-b border-slate-200 px-6 py-3 flex items-center justify-between shadow-2xs">
        <div className="flex items-center gap-8 text-xs font-bold text-slate-800">
          {/* Subtle breadcrumb / title space */}
        </div>

        {/* Button top-left: ایجاد شیوه آشنایی جدید */}
        <div>
          <button
            type="button"
            onClick={handleOpenAddModal}
            className="bg-[#00897b] hover:bg-[#00796b] text-white px-3.5 py-1.5 rounded-xs text-xs font-bold transition-colors cursor-pointer"
          >
            ایجاد شیوه آشنایی جدید
          </button>
        </div>
      </div>

      {/* Main Content: Table matching Image 5 */}
      <div className="flex-1 p-6">
        <div className="bg-white border border-slate-200 rounded-none overflow-visible shadow-2xs">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-700 bg-white">
                <th className="p-3.5 font-bold w-1/3">عنوان</th>
                <th className="p-3.5 font-bold text-center w-1/4">هزینه</th>
                <th className="p-3.5 font-bold text-center w-1/4">فعال | غیرفعال</th>
                <th className="p-3.5 font-bold w-20 text-center"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sources.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50 transition-colors">
                  {/* Title */}
                  <td className="p-3.5 font-medium text-slate-800">{s.title}</td>

                  {/* Cost - matching Image 5 e.g. "0 IRR" */}
                  <td className="p-3.5 text-center font-mono text-slate-600" dir="ltr">
                    {s.cost} IRR
                  </td>

                  {/* Toggle Switch */}
                  <td className="p-3.5 text-center">
                    <button
                      type="button"
                      onClick={() => handleToggleActive(s.id)}
                      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                        s.isActive ? 'bg-[#009688]' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                          s.isActive ? '-translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </td>

                  {/* Actions 3-dots */}
                  <td className="p-3.5 text-center relative">
                    <button
                      type="button"
                      onClick={() =>
                        setActiveDropdownId(
                          activeDropdownId === s.id ? null : s.id
                        )
                      }
                      className="p-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100 cursor-pointer"
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>

                    {activeDropdownId === s.id && (
                      <div className="absolute left-6 top-10 w-28 bg-white rounded-md shadow-lg border border-slate-200 py-1 z-30 text-right text-xs">
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(s)}
                          className="w-full px-3 py-1.5 hover:bg-slate-50 flex items-center justify-between text-slate-700 cursor-pointer"
                        >
                          <span>ویرایش</span>
                          <Edit2 className="w-3 h-3 text-slate-400" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSource(s.id)}
                          className="w-full px-3 py-1.5 hover:bg-rose-50 flex items-center justify-between text-rose-600 cursor-pointer"
                        >
                          <span>حذف</span>
                          <Trash2 className="w-3 h-3 text-rose-400" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: ایجاد شیوه آشنایی جدید - Matching Image 6 */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-2xs p-4 animate-in fade-in">
          <div className="bg-white w-full max-w-lg shadow-2xl rounded-none overflow-hidden flex flex-col text-right font-sans text-xs">
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-800">
                {editingSource ? 'ویرایش شیوه آشنایی' : 'ایجاد شیوه آشنایی جدید'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <form onSubmit={handleSaveSource} className="flex-1 flex flex-col">
              <div className="p-6 space-y-4">
                <div>
                  <label className="block text-slate-700 text-xs mb-1.5">
                    عنوان
                  </label>
                  <input
                    type="text"
                    value={sourceTitle}
                    onChange={(e) => setSourceTitle(e.target.value)}
                    placeholder=""
                    className="w-full px-3 py-2 border border-slate-300 rounded-none bg-white text-slate-800 text-xs focus:outline-none focus:border-[#009688]"
                    autoFocus
                  />
                </div>
              </div>

              {/* Footer Buttons: 50/50 Split */}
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
