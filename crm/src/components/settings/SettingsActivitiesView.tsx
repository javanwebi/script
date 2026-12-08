import { useState, FormEvent } from 'react';
import {
  MoreHorizontal,
  X,
  Edit2,
  Trash2,
  CheckCircle2,
  Info,
  PhoneCall,
  Phone,
  Coffee,
  MessageSquare,
  FileCheck,
  Truck,
  Banknote,
  Utensils,
  Flag,
  FileText,
  Building2,
  Download,
  Monitor,
  Key,
  BookOpen,
  Smartphone,
  Briefcase,
  CreditCard,
  ShoppingCart,
  Bell,
  Lightbulb,
  Smile,
  MessageCircle,
  Camera,
  PhoneForwarded,
  Mail,
  GraduationCap,
  PlayCircle,
  Printer,
  Mouse,
  Book,
  ShoppingBag,
  CheckSquare,
  Calendar,
  Gavel,
  Presentation,
  Clock,
  Timer,
  Plane,
  Wrench,
} from 'lucide-react';
import { ActivityTypeItem } from './types';
import { toPersianDigits } from '../../utils/persian';

// Available icons matching Image 8
const AVAILABLE_ICONS = [
  { id: 'utensils', icon: Utensils, label: 'پذیرایی' },
  { id: 'flag', icon: Flag, label: 'پرچم' },
  { id: 'file-text', icon: FileText, label: 'سند' },
  { id: 'building', icon: Building2, label: 'شرکت' },
  { id: 'download', icon: Download, label: 'دریافت' },
  { id: 'truck', icon: Truck, label: 'ارسال کالا' },
  { id: 'monitor', icon: Monitor, label: 'رایانه' },
  { id: 'banknote', icon: Banknote, label: 'مالی' },
  { id: 'key', icon: Key, label: 'کلید' },
  { id: 'book-open', icon: BookOpen, label: 'کاتالوگ' },
  { id: 'smartphone', icon: Smartphone, label: 'موبایل' },
  { id: 'briefcase', icon: Briefcase, label: 'کیف کار' },

  { id: 'credit-card', icon: CreditCard, label: 'کارت' },
  { id: 'shopping-cart', icon: ShoppingCart, label: 'خرید' },
  { id: 'bell', icon: Bell, label: 'اعلان' },
  { id: 'lightbulb', icon: Lightbulb, label: 'ایده' },
  { id: 'smile', icon: Smile, label: 'رضایت' },
  { id: 'message-square', icon: MessageSquare, label: 'پیام' },
  { id: 'message-circle', icon: MessageCircle, label: 'چت' },
  { id: 'camera', icon: Camera, label: 'دوربین' },
  { id: 'phone-call', icon: PhoneCall, label: 'تماس ورودی' },
  { id: 'phone-forwarded', icon: PhoneForwarded, label: 'تماس خروجی' },
  { id: 'mail', icon: Mail, label: 'ایمیل' },
  { id: 'graduation-cap', icon: GraduationCap, label: 'آموزش' },

  { id: 'play-circle', icon: PlayCircle, label: 'ویدیو' },
  { id: 'printer', icon: Printer, label: 'چاپ' },
  { id: 'mouse', icon: Mouse, label: 'ماوس' },
  { id: 'book', icon: Book, label: 'کتابچه' },
  { id: 'shopping-bag', icon: ShoppingBag, label: 'خرید کالا' },
  { id: 'check-square', icon: CheckSquare, label: 'تکمیل' },
  { id: 'calendar', icon: Calendar, label: 'تقویم' },
  { id: 'gavel', icon: Gavel, label: 'حقوقی' },
  { id: 'presentation', icon: Presentation, label: 'ارائه' },
  { id: 'clock', icon: Clock, label: 'ساعت' },
  { id: 'timer', icon: Timer, label: 'تایمر' },
  { id: 'coffee', icon: Coffee, label: 'جلسه' },

  { id: 'plane', icon: Plane, label: 'سفر' },
  { id: 'wrench', icon: Wrench, label: 'خدمات فنی' },
];

const DEFAULT_ACTIVITY_TYPES: ActivityTypeItem[] = [
  {
    id: 'act-1',
    title: '۱ - تماس ورودی',
    icon: 'phone-call',
    defaultDurationMinutes: 5,
    isActive: true,
    showInActivityForm: true,
  },
  {
    id: 'act-2',
    title: '۲ - تماس',
    icon: 'phone-forwarded',
    defaultDurationMinutes: 5,
    isActive: true,
    showInActivityForm: true,
  },
  {
    id: 'act-3',
    title: '۳ - جلسه',
    icon: 'coffee',
    defaultDurationMinutes: 120,
    isActive: true,
    showInActivityForm: true,
  },
  {
    id: 'act-4',
    title: '۴ - ارسال پیام',
    icon: 'message-square',
    defaultDurationMinutes: 5,
    isActive: true,
    showInActivityForm: true,
  },
  {
    id: 'act-5',
    title: '۵ - ارسال پیش فاکتور',
    icon: 'check-square',
    defaultDurationMinutes: 0,
    isActive: true,
    showInActivityForm: true,
  },
  {
    id: 'act-6',
    title: '۶ - ارسال کالا',
    icon: 'truck',
    defaultDurationMinutes: 0,
    isActive: true,
    showInActivityForm: true,
  },
  {
    id: 'act-7',
    title: '۷ - پیگیری مالی',
    icon: 'banknote',
    defaultDurationMinutes: 0,
    isActive: true,
    showInActivityForm: true,
  },
];

interface SettingsActivitiesViewProps {
  settingsLists?: import('../../types').CrmSettingsLists;
  onRefreshBootstrap?: () => Promise<void>;
}

export default function SettingsActivitiesView({
  settingsLists,
  onRefreshBootstrap,
}: SettingsActivitiesViewProps) {
  const [activities, setActivities] = useState<ActivityTypeItem[]>(
    () => settingsLists?.activityTypes || DEFAULT_ACTIVITY_TYPES
  );

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingActivity, setEditingActivity] = useState<ActivityTypeItem | null>(null);
  const [formData, setFormData] = useState({
    title: '',
    icon: 'phone-call',
    defaultDurationMinutes: 5,
    showInActivityForm: true,
  });

  const [activeDropdownId, setActiveDropdownId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const persistActivities = async (nextList: ActivityTypeItem[], msg: string) => {
    setActivities(nextList);
    try {
      const { crmApi } = await import('../../services/crmApi');
      await crmApi.saveSettingsLists({ activityTypes: nextList });
      await onRefreshBootstrap?.();
      showToast(msg);
    } catch {
      showToast('خطا در ذخیره انواع فعالیت در سرور');
    }
  };

  const handleOpenAddModal = () => {
    setEditingActivity(null);
    setFormData({
      title: '',
      icon: 'phone-call',
      defaultDurationMinutes: 5,
      showInActivityForm: true,
    });
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (item: ActivityTypeItem) => {
    setEditingActivity(item);
    setFormData({
      title: item.title,
      icon: item.icon,
      defaultDurationMinutes: item.defaultDurationMinutes,
      showInActivityForm: item.showInActivityForm,
    });
    setActiveDropdownId(null);
    setIsModalOpen(true);
  };

  const handleSaveActivity = async (e: FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim()) {
      showToast('لطفاً عنوان فعالیت را وارد نمایید.');
      return;
    }

    if (editingActivity) {
      const next = activities.map((act) =>
        act.id === editingActivity.id
          ? {
              ...act,
              title: formData.title.trim(),
              icon: formData.icon,
              defaultDurationMinutes: Number(formData.defaultDurationMinutes) || 0,
              showInActivityForm: formData.showInActivityForm,
            }
          : act
      );
      await persistActivities(next, 'نوع فعالیت با موفقیت در دیتابیس ویرایش شد.');
    } else {
      const newItem: ActivityTypeItem = {
        id: `act-${Date.now()}`,
        title: formData.title.trim(),
        icon: formData.icon,
        defaultDurationMinutes: Number(formData.defaultDurationMinutes) || 0,
        isActive: true,
        showInActivityForm: formData.showInActivityForm,
      };
      await persistActivities([...activities, newItem], 'نوع فعالیت جدید در دیتابیس ذخیره شد.');
    }

    setIsModalOpen(false);
    setEditingActivity(null);
  };

  const handleDeleteActivity = async (id: string) => {
    setActiveDropdownId(null);
    const next = activities.filter((a) => a.id !== id);
    await persistActivities(next, 'نوع فعالیت حذف شد.');
  };

  const handleToggleActive = async (id: string) => {
    let nextState = true;
    const next = activities.map((a) => {
      if (a.id === id) {
        nextState = !a.isActive;
        return { ...a, isActive: nextState };
      }
      return a;
    });
    await persistActivities(next, nextState ? 'فعالیت در سرور فعال شد.' : 'فعالیت غیرفعال شد.');
  };

  const renderIcon = (iconId: string) => {
    const found = AVAILABLE_ICONS.find((i) => i.id === iconId);
    if (found) {
      const Comp = found.icon;
      return <Comp className="w-4 h-4 text-slate-600" />;
    }
    return <Phone className="w-4 h-4 text-slate-600" />;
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

      {/* Top Header matching Image 7 */}
      <div className="bg-white border-b border-slate-200 px-6 py-3 flex items-center justify-between shadow-2xs">
        <div className="flex items-center gap-8 text-xs font-bold text-slate-800">
          {/* Subtle placeholder */}
        </div>

        {/* Button top-left: ایجاد نوع فعالیت جدید */}
        <div>
          <button
            type="button"
            onClick={handleOpenAddModal}
            className="bg-[#00897b] hover:bg-[#00796b] text-white px-3.5 py-1.5 rounded-xs text-xs font-bold transition-colors cursor-pointer"
          >
            ایجاد نوع فعالیت جدید
          </button>
        </div>
      </div>

      {/* Main Content: Table matching Image 7 */}
      <div className="flex-1 p-6">
        <div className="bg-white border border-slate-200 rounded-none overflow-visible shadow-2xs">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-700 bg-white">
                <th className="p-3.5 font-bold w-1/4">عنوان</th>
                <th className="p-3.5 font-bold text-center w-28">
                  <span className="inline-flex items-center gap-1">
                    آیکون نمایشی
                    <Info className="w-3 h-3 text-slate-400" />
                  </span>
                </th>
                <th className="p-3.5 font-bold text-center w-36">
                  <span className="inline-flex items-center gap-1">
                    مدت زمان پیش فرض
                    <Info className="w-3 h-3 text-slate-400" />
                  </span>
                </th>
                <th className="p-3.5 font-bold text-center w-32">
                  <span className="inline-flex items-center gap-1">
                    فعال | غیرفعال
                    <Info className="w-3 h-3 text-slate-400" />
                  </span>
                </th>
                <th className="p-3.5 font-bold text-center w-44">
                  <span className="inline-flex items-center gap-1">
                    نمایش در فرم ایجاد فعالیت
                    <Info className="w-3 h-3 text-slate-400" />
                  </span>
                </th>
                <th className="p-3.5 font-bold w-16 text-center"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activities.map((a) => (
                <tr key={a.id} className="hover:bg-slate-50 transition-colors">
                  {/* Title */}
                  <td className="p-3.5 font-medium text-slate-800">{a.title}</td>

                  {/* Icon preview */}
                  <td className="p-3.5 text-center">
                    <div className="inline-flex items-center justify-center p-1.5 bg-slate-50 rounded">
                      {renderIcon(a.icon)}
                    </div>
                  </td>

                  {/* Default Duration */}
                  <td className="p-3.5 text-center text-slate-700">
                    {toPersianDigits(a.defaultDurationMinutes)} دقیقه
                  </td>

                  {/* Toggle Switch */}
                  <td className="p-3.5 text-center">
                    <button
                      type="button"
                      onClick={() => handleToggleActive(a.id)}
                      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                        a.isActive ? 'bg-[#009688]' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                          a.isActive ? '-translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </td>

                  {/* Show in form */}
                  <td className="p-3.5 text-center text-slate-700">
                    {a.showInActivityForm ? 'بله' : 'خیر'}
                  </td>

                  {/* Actions 3-dots */}
                  <td className="p-3.5 text-center relative">
                    <button
                      type="button"
                      onClick={() =>
                        setActiveDropdownId(
                          activeDropdownId === a.id ? null : a.id
                        )
                      }
                      className="p-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100 cursor-pointer"
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>

                    {activeDropdownId === a.id && (
                      <div className="absolute left-6 top-10 w-28 bg-white rounded-md shadow-lg border border-slate-200 py-1 z-30 text-right text-xs">
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(a)}
                          className="w-full px-3 py-1.5 hover:bg-slate-50 flex items-center justify-between text-slate-700 cursor-pointer"
                        >
                          <span>ویرایش</span>
                          <Edit2 className="w-3 h-3 text-slate-400" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteActivity(a.id)}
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

      {/* Modal: انواع فعالیت - Matching Image 8 */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-2xs p-4 animate-in fade-in">
          <div className="bg-white w-full max-w-xl shadow-2xl rounded-none overflow-hidden flex flex-col text-right font-sans text-xs">
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-800">انواع فعالیت</h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <form onSubmit={handleSaveActivity} className="flex-1 flex flex-col">
              <div className="p-6 space-y-4">
                {/* Icon Grid Picker matching Image 8 */}
                <div className="border border-slate-200 p-3 bg-white">
                  <div className="grid grid-cols-12 gap-1.5">
                    {AVAILABLE_ICONS.map((item) => {
                      const IconComp = item.icon;
                      const isSelected = formData.icon === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setFormData({ ...formData, icon: item.id })}
                          title={item.label}
                          className={`h-9 flex items-center justify-center rounded-none border transition-all cursor-pointer ${
                            isSelected
                              ? 'border-[#009688] bg-teal-50 text-[#009688] ring-1 ring-[#009688]'
                              : 'border-slate-200 hover:border-slate-300 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <IconComp className="w-4 h-4" />
                        </button>
                      );
                    })}
                  </div>
                </div>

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

                {/* Minutes */}
                <div>
                  <label className="block text-slate-700 text-xs mb-1.5">
                    حدودا چند دقیقه زمان می‌گیرد؟
                  </label>
                  <input
                    type="number"
                    value={formData.defaultDurationMinutes}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        defaultDurationMinutes: parseInt(e.target.value, 10) || 0,
                      })
                    }
                    placeholder=""
                    className="w-full px-3 py-2 border border-slate-300 rounded-none bg-white text-slate-800 text-xs focus:outline-none focus:border-[#009688]"
                  />
                </div>

                {/* Checkbox */}
                <div className="pt-2">
                  <label className="flex items-center gap-3 cursor-pointer text-slate-700">
                    <input
                      type="checkbox"
                      checked={formData.showInActivityForm}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          showInActivityForm: e.target.checked,
                        })
                      }
                      className="w-4 h-4 rounded-none accent-[#009688] cursor-pointer"
                    />
                    <span>در فرم برنامه ریزی فعالیت نمایش داده شود</span>
                  </label>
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
