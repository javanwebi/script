import React, { useState, useMemo } from 'react';
import { Search } from 'lucide-react';
import { SettingsTabId } from './types';

interface SettingsSidebarProps {
  activeTab: SettingsTabId;
  canManageWebsitePrices?: boolean;
  onSelectTab: (tab: SettingsTabId) => void;
}

interface MenuItem {
  id: SettingsTabId;
  title: string;
  badge?: string;
  badgeColor?: string;
}

export default function SettingsSidebar({
  activeTab,
  canManageWebsitePrices = false,
  onSelectTab,
}: SettingsSidebarProps) {
  const [searchTerm, setSearchTerm] = useState('');

  const menuItems: MenuItem[] = [
    { id: 'ticketing', title: 'تیکتینگ' },
    { id: 'automation', title: 'اتومیشن', badge: 'جدید', badgeColor: 'bg-[#009688] text-white' },
    { id: 'reservation', title: 'رزرواسیون', badge: 'جدید', badgeColor: 'bg-[#009688] text-white' },
    { id: 'sms', title: 'پیامک ها' },
    { id: 'contacts', title: 'اشخاص و شرکت‌ها' },
    { id: 'lostReasons', title: 'دلایل شکست' },
    { id: 'fields', title: 'فیلدها' },
    { id: 'leadSources', title: 'شیوه آشنایی' },
    { id: 'formBuilder', title: 'فرم ساز' },
    { id: 'activities', title: 'فعالیت ها' },
    { id: 'surveys', title: 'نظرسنجی' },
    { id: 'products', title: 'محصولات و خدمات' },
    ...(canManageWebsitePrices ? [{ id: 'websitePrices' as const, title: 'قیمت‌گذاری سایت' }] : []),
    { id: 'users', title: 'کاربران و امنیت' },
    { id: 'notes', title: 'یادداشت ها' },
    { id: 'baseSettings', title: 'تنظیمات پایه' },
    { id: 'integrations', title: 'اتصال به سرورهای دیگر' },
    { id: 'payment', title: 'تنظیمات پرداخت' },
    { id: 'export', title: 'اکسپورت' },
    { id: 'import', title: 'ایمپورت' },
    { id: 'auditLogs', title: 'سوابق' },
  ];

  const filteredItems = useMemo(() => {
    if (!searchTerm.trim()) return menuItems;
    return menuItems.filter((item) =>
      item.title.toLowerCase().includes(searchTerm.toLowerCase().trim())
    );
  }, [menuItems, searchTerm]);

  return (
    <div
      className="w-56 shrink-0 bg-white border-l border-slate-200 flex flex-col h-full overflow-hidden text-right select-none"
      dir="rtl"
    >
      {/* Search Bar at Top */}
      <div className="p-3 border-b border-slate-100">
        <div className="relative flex items-center">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="جستجو در تنظیمات"
            className="w-full pl-8 pr-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 border border-slate-200 rounded-md focus:outline-none focus:border-[#009688] transition-colors"
          />
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
        </div>
      </div>

      {/* Menu Items List */}
      <nav className="flex-1 overflow-y-auto py-1 px-1.5 space-y-0.5 custom-scrollbar text-xs">
        {filteredItems.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`w-full flex items-center justify-between px-3 py-2 rounded text-right transition-colors cursor-pointer ${
                isActive
                  ? 'text-[#009688] font-bold bg-teal-50/70'
                  : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <span className="truncate">{item.title}</span>

              {item.badge && (
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.2 rounded ${
                    item.badgeColor || 'bg-[#009688] text-white'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}

        {filteredItems.length === 0 && (
          <div className="text-center py-6 text-slate-400 text-xs">
            موردی یافت نشد
          </div>
        )}
      </nav>
    </div>
  );
}
