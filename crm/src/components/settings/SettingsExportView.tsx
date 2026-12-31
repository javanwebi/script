import { useState } from 'react';
import {
  Building2,
  Smile,
  DollarSign,
  Layers,
  Download,
  FileSpreadsheet,
  Loader2,
} from 'lucide-react';
import { ContactItem, Deal, ExportLog, PriceList, PriceListItem } from '../../types';
import {
  exportContactsToExcel,
  exportDealsToExcel,
  exportPriceListsToExcel,
} from '../../utils/excel';
import { crmApi } from '../../services/crmApi';
import { toPersianDigits } from '../../utils/persian';

interface SettingsExportViewProps {
  contacts?: ContactItem[];
  priceLists?: PriceList[];
  priceListItems?: PriceListItem[];
  deals?: Deal[];
  exportLogs?: ExportLog[];
  onRefreshBootstrap?: () => Promise<void>;
  onShowToast?: (msg: string, type?: 'success' | 'error') => void;
}

type ExportTarget = 'contacts' | 'companies' | 'price_lists' | 'deals';

export default function SettingsExportView({
  contacts = [],
  priceLists = [],
  priceListItems = [],
  deals = [],
  exportLogs = [],
  onRefreshBootstrap,
  onShowToast,
}: SettingsExportViewProps) {
  const [selectedEntity, setSelectedEntity] = useState<ExportTarget>('contacts');
  const [isExporting, setIsExporting] = useState(false);

  const entityOptions: {
    type: ExportTarget;
    title: string;
    count: number;
    icon: typeof Smile;
  }[] = [
    { type: 'contacts', title: 'همه مشتریان (اشخاص و شرکت‌ها)', count: contacts.length, icon: Smile },
    {
      type: 'companies',
      title: 'فقط شرکت‌ها',
      count: contacts.filter((c) => c.type === 'company').length,
      icon: Building2,
    },
    {
      type: 'price_lists',
      title: 'ماتریس ۵ لیست قیمت (A تا E)',
      count: priceListItems.length,
      icon: Layers,
    },
    { type: 'deals', title: 'معاملات و سفارش‌ها', count: deals.length, icon: DollarSign },
  ];

  const handleExport = async (target: ExportTarget = selectedEntity) => {
    setIsExporting(true);
    try {
      let count = 0;
      let fileName = '';
      if (target === 'contacts') {
        exportContactsToExcel(contacts, priceLists);
        count = contacts.length;
        fileName = 'خروجی_مشتریان_صنعت_پیش.xlsx';
      } else if (target === 'companies') {
        const companies = contacts.filter((c) => c.type === 'company');
        exportContactsToExcel(companies, priceLists);
        count = companies.length;
        fileName = 'خروجی_شرکت‌ها_صنعت_پیش.xlsx';
      } else if (target === 'price_lists') {
        exportPriceListsToExcel(priceListItems, priceLists);
        count = priceListItems.length;
        fileName = 'ماتریس_۵_لیست_قیمت_صنعت_پیش.xlsx';
      } else {
        exportDealsToExcel(deals);
        count = deals.length;
        fileName = 'خروجی_معاملات_صنعت_پیش.xlsx';
      }

      await crmApi.logExport(target, count, fileName);
      if (onRefreshBootstrap) await onRefreshBootstrap();
      if (onShowToast) {
        onShowToast(`فایل اکسل «${fileName}» (${toPersianDigits(count)} ردیف) دانلود شد.`);
      }
    } catch (err: any) {
      if (onShowToast) onShowToast(err?.message || 'خطا در خروجی اکسل', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="flex-1 bg-[#F6F6F7] p-6 text-right font-sans overflow-y-auto" dir="rtl">
      <div className="max-w-6xl mx-auto space-y-6">
        <div>
          <h1 className="text-xl font-bold text-[#E56B1E]">اکسپورت واقعی به اکسل (.xlsx)</h1>
          <p className="text-xs text-crm-g500 mt-1">
            دریافت خروجی واقعی و راست‌به‌چپ (RTL) از دیتابیس فعلی CRM با پشتیبانی کامل فارسی
          </p>
        </div>

        <div className="bg-white border border-crm-g200 rounded-lg p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {entityOptions.map((opt) => {
              const Icon = opt.icon;
              const isSelected = selectedEntity === opt.type;
              return (
                <button
                  key={opt.type}
                  type="button"
                  onClick={() => setSelectedEntity(opt.type)}
                  className={`p-4 rounded-lg border text-right transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-crm-brand-soft/70 border-crm-brand-hover text-crm-brand-hover'
                      : 'bg-white border-crm-g200 text-crm-g700 hover:bg-crm-g50'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <Icon className={`w-5 h-5 ${isSelected ? 'text-crm-brand-hover' : 'text-crm-g500'}`} />
                    <span className="font-mono text-xs font-bold tabular-nums text-crm-g600">
                      {toPersianDigits(opt.count)} ردیف
                    </span>
                  </div>
                  <div className="font-bold text-xs">{opt.title}</div>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-crm-g100">
            <div className="text-xs text-crm-g500 flex items-center gap-1.5">
              <FileSpreadsheet className="w-4 h-4 text-crm-success" />
              <span>فایل خروجی با فرمت استاندارد Microsoft Excel (.xlsx) تولید و دانلود می‌شود.</span>
            </div>
            <button
              type="button"
              disabled={isExporting}
              onClick={() => handleExport(selectedEntity)}
              className="px-5 py-2.5 bg-[#00a65a] hover:bg-[#008d4c] disabled:opacity-60 text-white rounded text-xs font-bold flex items-center gap-2 cursor-pointer"
            >
              {isExporting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>دانلود فایل اکسل</span>
            </button>
          </div>
        </div>

        {/* Real Export Logs */}
        <div className="space-y-3">
          <h2 className="text-base font-bold text-crm-g800">تاریخچه اکسپورت‌های واقعی</h2>
          <div className="bg-white border border-crm-g200 rounded-lg overflow-hidden">
            <table className="w-full text-right border-collapse text-xs">
              <thead>
                <tr className="border-b border-crm-g200 bg-crm-g50 text-crm-g700 font-bold">
                  <th className="py-3 px-4">زمان اکسپورت</th>
                  <th className="py-3 px-4">نام فایل</th>
                  <th className="py-3 px-4 text-center">تعداد ردیف</th>
                  <th className="py-3 px-4 text-center">مسئول</th>
                  <th className="py-3 px-4 text-center">دانلود مجدد</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-crm-g100">
                {exportLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-crm-g400">
                      هنوز خروجی اکسلی ثبت نشده است.
                    </td>
                  </tr>
                ) : (
                  exportLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-crm-g50/70">
                      <td className="py-3 px-4 text-crm-g600 text-[11px]">
                        {log.date}
                      </td>
                      <td className="py-3 px-4 font-medium text-crm-g800">{log.fileName}</td>
                      <td className="py-3 px-4 text-center font-mono tabular-nums font-bold">
                        {toPersianDigits(log.count)}
                      </td>
                      <td className="py-3 px-4 text-center text-crm-g600">{log.author}</td>
                      <td className="py-3 px-4 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            handleExport(
                              (log.entityType as ExportTarget) === 'deals'
                                ? 'deals'
                                : (log.entityType as ExportTarget) === 'price_lists'
                                ? 'price_lists'
                                : (log.entityType as ExportTarget) === 'companies'
                                ? 'companies'
                                : 'contacts'
                            )
                          }
                          className="px-3 py-1 bg-crm-success-soft hover:bg-crm-success-soft text-crm-success border border-crm-success-soft rounded text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" />
                          <span>دانلود جدید</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
