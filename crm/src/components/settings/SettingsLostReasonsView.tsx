import { useState, useEffect, FormEvent } from 'react';
import { MoreHorizontal, X, Edit2, Trash2, CheckCircle2 } from 'lucide-react';
import { LostReasonItem } from './types';
import { CrmSettingsLists } from '../../types';
import { crmApi } from '../../services/crmApi';

interface SettingsLostReasonsViewProps {
  settingsLists?: CrmSettingsLists;
  onRefreshBootstrap?: () => Promise<void>;
  onShowToast?: (msg: string, type?: 'success' | 'error') => void;
}

export default function SettingsLostReasonsView({
  settingsLists,
  onRefreshBootstrap,
  onShowToast,
}: SettingsLostReasonsViewProps) {
  const [reasons, setReasons] = useState<LostReasonItem[]>(() =>
    (settingsLists?.lostReasons || []).map((r) => ({
      id: r.id,
      title: r.title,
      isActive: !r.isDefault ? true : true,
    }))
  );

  useEffect(() => {
    if (settingsLists?.lostReasons) {
      setReasons(
        settingsLists.lostReasons.map((r) => ({
          id: r.id,
          title: r.title,
          isActive: true,
        }))
      );
    }
  }, [settingsLists?.lostReasons]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingReason, setEditingReason] = useState<LostReasonItem | null>(null);
  const [reasonTitle, setReasonTitle] = useState('');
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

  const persistReasons = async (next: LostReasonItem[]) => {
    setReasons(next);
    try {
      await crmApi.saveSettingsLists({
        lostReasons: next.map((r) => ({
          id: r.id,
          title: r.title,
          count: 0,
          isDefault: false,
        })),
      });
      await onRefreshBootstrap?.();
    } catch (err: any) {
      onShowToast?.(err?.message || 'خطا در ذخیره دلایل شکست', 'error');
    }
  };

  const handleOpenAddModal = () => {
    setEditingReason(null);
    setReasonTitle('');
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (item: LostReasonItem) => {
    setEditingReason(item);
    setReasonTitle(item.title);
    setActiveDropdownId(null);
    setIsModalOpen(true);
  };

  const handleSaveReason = async (e: FormEvent) => {
    e.preventDefault();
    if (!reasonTitle.trim()) {
      showToast('لطفاً عنوان دلیل شکست را وارد نمایید.');
      return;
    }

    if (editingReason) {
      const next = reasons.map((r) =>
        r.id === editingReason.id ? { ...r, title: reasonTitle.trim() } : r
      );
      await persistReasons(next);
      showToast('دلیل شکست با موفقیت ویرایش و ذخیره شد.');
    } else {
      const newItem: LostReasonItem = {
        id: `lr-${Date.now()}`,
        title: reasonTitle.trim(),
        isActive: true,
      };
      await persistReasons([...reasons, newItem]);
      showToast('دلیل شکست جدید با موفقیت ذخیره شد.');
    }

    setIsModalOpen(false);
    setEditingReason(null);
    setReasonTitle('');
  };

  const handleDeleteReason = async (id: string) => {
    setActiveDropdownId(null);
    const next = reasons.filter((r) => r.id !== id);
    await persistReasons(next);
    showToast('دلیل شکست حذف شد.');
  };

  const handleToggleActive = (id: string) => {
    setReasons((prev) =>
      prev.map((r) => {
        if (r.id === id) {
          const nextState = !r.isActive;
          showToast(nextState ? 'دلیل شکست فعال شد.' : 'دلیل شکست غیرفعال شد.');
          return { ...r, isActive: nextState };
        }
        return r;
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

      {/* Top Header matching Image 4 */}
      <div className="bg-white border-b border-slate-200 px-6 pt-3 flex items-center justify-between shadow-2xs">
        <div className="flex items-center gap-8 text-xs font-bold">
          {/* Tab: دلایل شکست معامله */}
          <div className="pb-3 px-1 relative text-slate-900 font-black">
            <span>دلایل شکست معامله</span>
            <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#009688] rounded-full" />
          </div>
        </div>

        {/* Button top-left: ایجاد دلیل شکست جدید */}
        <div className="pb-2.5">
          <button
            type="button"
            onClick={handleOpenAddModal}
            className="bg-[#00897b] hover:bg-[#00796b] text-white px-3.5 py-1.5 rounded-xs text-xs font-bold transition-colors cursor-pointer"
          >
            ایجاد دلیل شکست جدید
          </button>
        </div>
      </div>

      {/* Main Content: Table matching Image 4 */}
      <div className="flex-1 p-6">
        <div className="bg-white border border-slate-200 rounded-none overflow-visible shadow-2xs">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-700 bg-white">
                <th className="p-3.5 font-bold w-1/2">عنوان</th>
                <th className="p-3.5 font-bold text-center w-1/3">فعال | غیرفعال</th>
                <th className="p-3.5 font-bold w-20 text-center"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reasons.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50 transition-colors">
                  {/* Title */}
                  <td className="p-3.5 font-medium text-slate-800">{r.title}</td>

                  {/* Toggle Switch */}
                  <td className="p-3.5 text-center">
                    <button
                      type="button"
                      onClick={() => handleToggleActive(r.id)}
                      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                        r.isActive ? 'bg-[#009688]' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                          r.isActive ? '-translate-x-4' : 'translate-x-0'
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
                          activeDropdownId === r.id ? null : r.id
                        )
                      }
                      className="p-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100 cursor-pointer"
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>

                    {activeDropdownId === r.id && (
                      <div className="absolute left-6 top-10 w-28 bg-white rounded-md shadow-lg border border-slate-200 py-1 z-30 text-right text-xs">
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(r)}
                          className="w-full px-3 py-1.5 hover:bg-slate-50 flex items-center justify-between text-slate-700 cursor-pointer"
                        >
                          <span>ویرایش</span>
                          <Edit2 className="w-3 h-3 text-slate-400" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteReason(r.id)}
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

      {/* Modal: ایجاد/ویرایش دلیل شکست معامله - Matching Image 4 */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-2xs p-4 animate-in fade-in">
          <div className="bg-white w-full max-w-lg shadow-2xl rounded-none overflow-hidden flex flex-col text-right font-sans text-xs">
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-800">
                ایجاد/ویرایش دلیل شکست معامله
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
            <form onSubmit={handleSaveReason} className="flex-1 flex flex-col">
              <div className="p-6 space-y-4">
                <div>
                  <label className="block text-slate-700 text-xs mb-1.5">
                    دلیل شکست
                  </label>
                  <input
                    type="text"
                    value={reasonTitle}
                    onChange={(e) => setReasonTitle(e.target.value)}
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
