import { useState, useMemo } from 'react';
import { Search } from 'lucide-react';
import { SettingsTabId } from './types';
import { canViewSettingsTab } from '../../navigation';
import type { EffectiveAuthInfo } from '../../types';

interface SettingsSidebarProps {
  activeTab: SettingsTabId;
  onSelectTab: (tab: SettingsTabId) => void;
  effectiveAuth?: EffectiveAuthInfo;
}

interface MenuItem {
  id: SettingsTabId;
  title: string;
  badge?: string;
  badgeColor?: string;
}

export default function SettingsSidebar({
  activeTab,
  onSelectTab,
  effectiveAuth,
}: SettingsSidebarProps) {
  const [searchTerm, setSearchTerm] = useState('');

  const menuItems: MenuItem[] = [
    { id: 'ticketing', title: 'تیکتینگ' },
    { id: 'automation', title: 'اتومیشن' },
    { id: 'reservation', title: 'رزرواسیون' },
    { id: 'sms', title: 'پیامک ها' },
    { id: 'contacts', title: 'اشخاص و شرکت‌ها' },
    { id: 'lostReasons', title: 'دلایل شکست' },
    { id: 'fields', title: 'فیلدها' },
    { id: 'leadSources', title: 'شیوه آشنایی' },
    { id: 'formBuilder', title: 'فرم ساز' },
    { id: 'activities', title: 'فعالیت ها' },
    { id: 'surveys', title: 'نظرسنجی' },
    { id: 'products', title: 'محصولات و خدمات' },
    { id: 'notes', title: 'یادداشت ها' },
    { id: 'baseSettings', title: 'تنظیمات پایه' },
    { id: 'payment', title: 'تنظیمات پرداخت' },
    { id: 'export', title: 'اکسپورت' },
    { id: 'import', title: 'ایمپورت' },
    { id: 'auditLogs', title: 'سوابق' },
  ];

  const permittedItems = menuItems.filter(item => canViewSettingsTab(effectiveAuth, item.id));
  const filteredItems = useMemo(() => {
    if (!searchTerm.trim()) return permittedItems;
    return permittedItems.filter((item) =>
      item.title.toLowerCase().includes(searchTerm.toLowerCase().trim())
    );
  }, [permittedItems, searchTerm]);

  return (
    <div
      className="w-full md:w-52 shrink-0 bg-crm-surface border-b md:border-b-0 md:border-l border-crm-line flex flex-col md:h-full overflow-hidden text-right"
      dir="rtl"
    >
      <div className="md:hidden px-4 py-3">
        <label className="block text-xs text-crm-ink-muted mb-1" htmlFor="settings-section">بخش تنظیمات</label>
        <select id="settings-section" className="input-crm w-full" value={activeTab} onChange={event=>onSelectTab(event.target.value as SettingsTabId)}>
          {permittedItems.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
      </div>
      {/* Search Bar at Top */}
      <div className="hidden md:block p-3 border-b border-crm-g100">
        <div className="relative flex items-center">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="جستجو در تنظیمات"
            className="w-full pl-8 pr-3 py-1.5 text-xs text-crm-g800 placeholder:text-crm-g400 border border-crm-g200 rounded-md focus:outline-none focus:border-[#E56B1E] transition-colors"
          />
          <Search className="w-3.5 h-3.5 text-crm-g400 absolute left-2.5 pointer-events-none" />
        </div>
      </div>

      {/* Menu Items List */}
      <nav className="hidden md:block flex-1 overflow-y-auto py-1 px-1.5 space-y-0.5 custom-scrollbar text-xs">
        {filteredItems.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)} aria-current={isActive?'page':undefined}
              className={`w-full flex items-center justify-between px-3 py-2 rounded text-right transition-colors cursor-pointer ${
                isActive
                  ? 'text-crm-ink-strong font-bold bg-crm-canvas border-r-2 border-crm-brand'
                  : 'text-crm-g700 hover:bg-crm-g50 hover:text-crm-g900'
              }`}
            >
              <span className="truncate">{item.title}</span>

              {item.badge && (
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.2 rounded ${
                    item.badgeColor || 'bg-[#E56B1E] text-white'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}

        {filteredItems.length === 0 && (
          <div className="text-center py-6 text-crm-g400 text-xs">
            موردی یافت نشد
          </div>
        )}
      </nav>
    </div>
  );
}
