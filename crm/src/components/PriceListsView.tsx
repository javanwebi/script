import SepidyarV1OperationalDataPanel, { SepidyarV1OperationalDataDisclosure } from './SepidyarV1OperationalDataPanel';
import { useState, useMemo, useEffect } from 'react';
import {
  Download,
  Search,
  Check,
  X,
  Edit3,
  Layers,
  ArrowLeftRight,
  Loader2,
} from 'lucide-react';
import { ContactItem, PriceList, PriceListItem } from '../types';
import { crmApi } from '../services/crmApi';
import {
  exportPriceListsToExcel,
} from '../utils/excel';
import { formatIRR, toPersianDigits } from '../utils/persian';

interface PriceListsViewProps {
  priceLists: PriceList[];
  items: PriceListItem[];
  contacts: ContactItem[];
  onRefreshBootstrap: () => Promise<void>;
  onOpenIntegrations: () => void;
  onShowToast: (msg: string, type?: 'success' | 'error') => void;
}

export default function PriceListsView({
  priceLists,
  items,
  contacts,
  onRefreshBootstrap,
  onOpenIntegrations,
  onShowToast,
}: PriceListsViewProps) {
  const [selectedListId, setSelectedListId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{ prices: Record<string, number> } | null>(null);
  const [isSavingItem, setIsSavingItem] = useState(false);
  const [catalogMapping,setCatalogMapping]=useState<{status:string;syncEnabled:boolean;referenceProducts:number;sourceRowCount:number|null;snapshotRowCount?:number|null;priceListItems:number;skuMatches:Record<string,number>;sourceSkuMatches:Record<string,number>;uniquelyMapped:number;unmapped:number;ambiguous:number;readAt:string|null;lastSuccessAt:string|null;officialPrices:string}|null>(null);
  const [catalogMappingError,setCatalogMappingError]=useState('');
  const activePriceLists=useMemo(()=>priceLists.filter(list=>['A','B','C','D','E'].includes(list.code)),[priceLists]);
  useEffect(()=>{
    const controller=new AbortController();
    crmApi.sepidyarV1CatalogMapping(controller.signal).then(result=>{
      if(!controller.signal.aborted)setCatalogMapping(result.data);
    }).catch(error=>{
      if(!controller.signal.aborted)setCatalogMappingError(error?.message||'وضعیت تطبیق کاتالوگ دریافت نشد.');
    });
    return()=>controller.abort();
  },[]);


  const selectedPriceList = useMemo(
    () => activePriceLists.find((p) => p.id === selectedListId) || null,
    [activePriceLists, selectedListId]
  );

  // Count assigned customers per price list
  const customerCountByList = useMemo(() => {
    const map: Record<string, number> = {};
    for (const pl of activePriceLists) map[pl.id] = 0;
    for (const c of contacts) {
      if (c.priceListId && map[c.priceListId] !== undefined) {
        map[c.priceListId]++;
      }
    }
    return map;
  }, [activePriceLists, contacts]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.title.toLowerCase().includes(q) ||
        it.sku.toLowerCase().includes(q) ||
        (it.accountingCode && it.accountingCode.toLowerCase().includes(q)) ||
        it.category.toLowerCase().includes(q)
    );
  }, [items, searchQuery]);

  const isCatalogPriceEditable=(item:PriceListItem)=>catalogMapping?.status==='fresh'&&catalogMapping?.skuMatches?.[item.sku]===1;

  const startEditingItem = (item: PriceListItem) => {
    if(!isCatalogPriceEditable(item)){onShowToast('ویرایش گرید فقط برای کالایی مجاز است که با کد یکتای سپیدار تطبیق شده باشد.','error');return;}
    setEditingItemId(item.id);
    const allowedIds=new Set(activePriceLists.map(list=>list.id));
    setEditDraft({ prices: Object.fromEntries(Object.entries(item.prices).filter(([id])=>allowedIds.has(id))) });
  };

  const handleSaveItemEdit = async (itemId: string) => {
    if (!editDraft) return;
    const item=items.find(row=>row.id===itemId);
    if(!item||!isCatalogPriceEditable(item)){onShowToast('تطبیق یکتای کد کالا با سپیدار تأیید نیست؛ ذخیره قیمت متوقف شد.','error');return;}
    setIsSavingItem(true);
    try {
      await crmApi.updatePriceListItem(itemId, {
        prices: editDraft.prices,
      });
      await onRefreshBootstrap();
      setEditingItemId(null);
      setEditDraft(null);
      onShowToast('قیمت گرید داخلی CRM به‌روزرسانی شد؛ اطلاعات مرجع کالا و موجودی تغییر نکرد.');
    } catch (err: any) {
      onShowToast(err.message || 'خطا در ذخیره تغییرات کالا');
    } finally {
      setIsSavingItem(false);
    }
  };

  const handleExportExcel = async () => {
    exportPriceListsToExcel(items, activePriceLists, selectedPriceList || undefined);
    await crmApi
      .logExport(
        'price_list',
        items.length,
        selectedPriceList
          ? `لیست_قیمت_گرید_${selectedPriceList.code}.xlsx`
          : 'ماتریس_۵_لیست_قیمت.xlsx'
      )
      .catch(() => {});
    onShowToast('فایل اکسل لیست قیمت با موفقیت دانلود شد.');
  };

  return (
    <div className="flex-1 bg-[#F6F6F7] p-5 text-right overflow-y-auto" dir="rtl">
      <div className="max-w-[1440px] mx-auto space-y-5">
        <section className="rounded-xl border border-crm-g200 bg-white p-3 space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-bold text-crm-g900">مرجع یکپارچه کالا و انبار سپیدیار</h2><span className="text-[11px] text-crm-g500">داده مرجع فقط‌خواندنی · بدون ورود مجدد کالا</span></div><div className="grid gap-3 xl:grid-cols-2"><SepidyarV1OperationalDataPanel resource="products" /><SepidyarV1OperationalDataPanel resource="stockSummary" /></div><div className="grid gap-2 sm:grid-cols-3"><SepidyarV1OperationalDataDisclosure resource="warehouses" /><SepidyarV1OperationalDataDisclosure resource="units" /><SepidyarV1OperationalDataDisclosure resource="saleTypes" /><SepidyarV1OperationalDataDisclosure resource="currencies" /></div></section>
        <section className="rounded-xl border border-crm-g200 bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><h2 className="text-sm font-bold text-crm-g900">سلامت اتصال کاتالوگ و گرید قیمت</h2><p className="text-[11px] text-crm-g500 mt-1">تطبیق فقط با برابری دقیق کد SKU داخلی و کد کالای سپیدار؛ بدون تطبیق بر اساس نام یا حدس.</p></div>
            <span className="rounded-full border border-crm-g200 px-3 py-1 text-[11px] font-semibold">{catalogMapping?.status==='fresh'?'منبع تازه و کامل':catalogMapping?.status==='disabled'?'همگام‌سازی خاموش':catalogMapping?.status==='stale'?'منبع قدیمی یا ناقص':catalogMapping?.status==='not_configured'?'اتصال پیکربندی نشده':catalogMapping?.status==='not_selected'?'منبع کالا انتخاب نشده':'در حال بررسی'}</span>
          </div>
          {catalogMappingError&&<p role="alert" className="text-xs text-crm-danger">{catalogMappingError}</p>}
          {catalogMapping&&<div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-2">
            {[
              ['کالاهای مرجع سپیدار',catalogMapping.referenceProducts],
              ['ردیف آخرین Sync',catalogMapping.sourceRowCount??'—'],
              ['ردیف snapshot',catalogMapping.snapshotRowCount??'—'],
              ['اقلام قیمت داخلی',catalogMapping.priceListItems],
              ['تطبیق یکتای SKU',catalogMapping.uniquelyMapped],
              ['بدون تطبیق',catalogMapping.unmapped],
              ['تطبیق مبهم',catalogMapping.ambiguous],
            ].map(([label,value])=><div key={String(label)} className="rounded-lg border border-crm-g200 bg-crm-g50 p-3"><div className="text-[11px] text-crm-g500">{label}</div><div className="mt-1 text-lg font-bold tabular-nums text-crm-g900">{toPersianDigits(Number(value).toLocaleString('en-US'))}</div></div>)}
          </div>}
          {catalogMapping&&<p className="text-xs leading-6 text-crm-g600">
            {catalogMapping.status==='disabled'?'همگام‌سازی غیرفعال است؛ آمار زیر فقط آخرین داده ذخیره‌شده است و برای فروش قطعی یا رزرو قابل اتکا نیست.':catalogMapping.status==='fresh'?'تعداد ردیف‌های آخرین دریافت با مرجع کالا برابر است.': 'تا ثبت snapshot کامل و تازه، موجودی و تطبیق کالا برای عملیات قطعی قابل اتکا نیست.'}{(catalogMapping.sourceRowCount!==null&&catalogMapping.sourceRowCount!==catalogMapping.referenceProducts)||(catalogMapping.snapshotRowCount!==null&&catalogMapping.snapshotRowCount!==undefined&&catalogMapping.snapshotRowCount!==catalogMapping.referenceProducts)?' تعداد آخرین Sync یا snapshot با تعداد ردیف‌های مرجع متفاوت است؛ این مغایرت باید قبل از فعال‌سازی عملیات رفع شود.':''}
            {' '}قیمت‌های رسمی A تا E از منابع فعال و تأییدشده سپیدار دریافت نشده‌اند؛ گریدهای A تا E در این صفحه فقط قیمت‌های داخلی CRM هستند.
          </p>}
          {!catalogMapping&&!catalogMappingError&&<p role="status" className="text-xs text-crm-g500">در حال بررسی وضعیت منبع کالا…</p>}
        </section>

        {/* Top Action & Title Row */}
        <div className="bg-white border border-crm-g200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <Layers className="w-5 h-5 text-[#E56B1E]" />
              <h1 className="text-base font-bold text-crm-g900">
                گریدهای تجاری داخلی CRM (A تا E)
              </h1>
            </div>
            <p className="text-xs text-crm-g600 leading-relaxed">
              <span className="font-semibold text-crm-g800">مرجع کالا:</span> سپیدار V1، فقط‌خواندنی
              <span className="mx-2 text-crm-g300">·</span>
              <span className="font-semibold text-crm-g800">قیمت گرید:</span> فقط مقدار معتبر همان گرید؛ بدون جایگزینی از گرید یا قیمت پایه دیگر
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="rounded-lg border border-crm-warning-soft bg-crm-warning-soft px-3 py-2 text-[11px] text-crm-warning">گریدهای A تا E قیمت رسمی سپیدار نیستند؛ تا تأیید نگاشت منبع، مقدار ثبت‌نشده نمایش داده می‌شود.</div>
            <button
              type="button"
              onClick={handleExportExcel}
              className="px-3.5 py-2 bg-white border border-crm-g300 hover:bg-crm-g50 text-crm-g700 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4 text-crm-g500" />
              <span>خروجی اکسل</span>
            </button>



            <button
              type="button"
              onClick={onOpenIntegrations}
              className="px-3 py-2 bg-crm-g100 hover:bg-crm-g200 text-crm-g700 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>تنظیمات API</span>
            </button>
          </div>
        </div>

        {/* Price List Selector Cards (A, B, C, D, E + All Matrix) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          {/* Matrix Overview Card */}
          <button
            type="button"
            onClick={() => setSelectedListId('all')}
            className={`text-right p-3.5 rounded-lg border transition-all cursor-pointer flex flex-col justify-between gap-2 ${
              selectedListId === 'all'
                ? 'bg-[#2E2F33] text-white border-[#2E2F33]'
                : 'bg-white border-crm-g200 text-crm-g800 hover:border-crm-g300'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold">ماتریس همه گریدها</span>
              <span className="text-xs font-mono tabular-nums opacity-80">
                {toPersianDigits(activePriceLists.length)} لیست
              </span>
            </div>
            <div
              className={`text-[11px] ${
                selectedListId === 'all' ? 'text-crm-g300' : 'text-crm-g500'
              }`}
            >
              مقایسه و ویرایش هم‌زمان قیمت کالاها در گریدهای A تا E
            </div>
            <div className="text-[11px] font-mono tabular-nums pt-1 border-t border-current/10">
              {toPersianDigits(items.length)} کالا · {toPersianDigits(contacts.length)} مشتری
            </div>
          </button>

          {activePriceLists.map((pl) => {
            const isSelected = selectedListId === pl.id;
            const assignedCount = customerCountByList[pl.id] || 0;
            const sourceLabel =
              pl.lastSource === 'accounting_api'
                ? 'API حسابداری'
                : pl.lastSource === 'excel'
                ? 'فایل اکسل'
                : 'دستی';

            return (
              <button
                key={pl.id}
                type="button"
                onClick={() => setSelectedListId(pl.id)}
                className={`text-right p-3.5 rounded-lg border transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                  isSelected
                    ? 'bg-crm-brand-soft/70 border-[#E56B1E] text-crm-g900'
                    : 'bg-white border-crm-g200 text-crm-g800 hover:border-crm-g300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-crm-g900 truncate">
                    گرید {pl.code}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-[#E56B1E] font-semibold">
                    قیمت مستقل
                  </span>
                </div>
                <div className="text-[11px] text-crm-g600 line-clamp-1 font-medium">
                  {pl.name}
                </div>
                <div className="text-[11px] text-crm-g500 flex items-center justify-between pt-1 border-t border-crm-g100 tabular-nums">
                  <span>{toPersianDigits(assignedCount)} مشتری</span>
                  <span>منبع: {sourceLabel}</span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Table Toolbar */}
        <div className="bg-white border border-crm-g200 rounded-lg overflow-hidden">
          <div className="p-3.5 border-b border-crm-g200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-1">
              <div className="relative w-full max-w-xs">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="جستجوی نام کالا، کد SKU یا کد حسابداری..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-crm-g50 border border-crm-g300 rounded-md focus:bg-white focus:outline-none focus:border-[#E56B1E]"
                />
                <Search className="w-3.5 h-3.5 text-crm-g400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              <span className="text-xs text-crm-g500 whitespace-nowrap tabular-nums">
                نمایش {toPersianDigits(filteredItems.length)} از {toPersianDigits(items.length)} کالا
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">

            </div>
          </div>

          {/* Selected Single Price List Info Strip */}
          {selectedPriceList && (
            <div className="px-4 py-2.5 bg-crm-g50 border-b border-crm-g200 flex flex-wrap items-center justify-between gap-2 text-xs text-crm-g600">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-crm-g900">{selectedPriceList.name}</strong>
                <span aria-hidden="true">·</span>
                <span>{selectedPriceList.description}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {toPersianDigits(customerCountByList[selectedPriceList.id] || 0)} مشتری متصل به این لیست
                </span>
              </div>

            </div>
          )}

          {/* Price Matrix / Single List Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse text-xs">
              <thead>
                <tr className="bg-crm-g50 border-b border-crm-g200 text-crm-g600 font-bold">
                  <th className="py-3 px-3 border-l border-crm-g200 whitespace-nowrap">کد کالا / حسابداری</th>
                  <th className="py-3 px-3 border-l border-crm-g200 min-w-[220px]">عنوان کالا</th>
                  <th className="py-3 px-3 border-l border-crm-g200 text-center whitespace-nowrap">واحد</th>
                  <th className="py-3 px-3 border-l border-crm-g200 text-center whitespace-nowrap">موجودی رسمی</th>
                  {selectedPriceList ? (
                    <>
                      <th className="py-3 px-3 border-l border-crm-g200 text-left whitespace-nowrap">
                        قیمت پایه رسمی سپیدار (دریافت نشده)
                      </th>
                      <th className="py-3 px-3 border-l border-crm-g200 text-left whitespace-nowrap text-[#E56B1E]">
                        قیمت گرید {selectedPriceList.code} (ریال)
                      </th>
                    </>
                  ) : (
                    activePriceLists.map((pl) => (
                      <th
                        key={pl.id}
                        className="py-3 px-3 border-l border-crm-g200 text-left whitespace-nowrap"
                      >
                        گرید {pl.code}
                      </th>
                    ))
                  )}
                  <th className="py-3 px-3 text-center whitespace-nowrap">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-crm-g100">
                {filteredItems.length === 0 ? (
                  <tr>
                    <td
                      colSpan={selectedPriceList ? 7 : 5 + activePriceLists.length}
                      className="py-12 text-center text-crm-g500"
                    >
                      <div className="space-y-2">
                        <p>هیچ کالایی مطابق جستجوی شما یافت نشد.</p>
                        <p className="text-xs text-crm-g500">تا زمان تطبیق کد کالا با شناسه مرجع سپیدار، کالای جدید از این صفحه ساخته یا وارد نمی‌شود.</p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((item) => {
                    const isEditing = editingItemId === item.id && editDraft !== null;
                    return (
                      <tr key={item.id} className="hover:bg-crm-g50/70 transition-colors">
                        <td className="py-2.5 px-3 border-l border-crm-g100 font-mono tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-crm-g800">{item.sku}</div>
                          {item.accountingCode && (
                            <div className="text-[11px] text-crm-g400">
                              حسابداری: {item.accountingCode}
                            </div>
                          )}
                        </td>

                        <td className="py-2.5 px-3 border-l border-crm-g100">
                          <div className="font-semibold text-crm-g900">{item.title}</div>
                          <div className="text-[11px] text-crm-g500 mt-0.5">{item.category}</div>
                        </td>

                        <td className="py-2.5 px-3 border-l border-crm-g100 text-center text-crm-g600">
                          {item.unit}
                        </td>

                        <td className="py-2.5 px-3 border-l border-crm-g100 text-center text-[11px] text-crm-g500">
                          موجودی رسمی در کارتابل انبار
                        </td>

                        {selectedPriceList ? (
                          <>
                            <td className="py-2.5 px-3 border-l border-crm-g100 text-left text-crm-g500" dir="ltr">—</td>
                            <td
                              className="py-2.5 px-3 border-l border-crm-g100 font-mono tabular-nums text-left font-bold text-[#CC5C15]"
                              dir="ltr"
                            >
                              {isEditing ? (
                                <input
                                  type="number"
                                  value={editDraft.prices[selectedPriceList.id] ?? ''}
                                  onChange={(e) =>
                                    setEditDraft({
                                      ...editDraft,
                                      prices: {
                                        ...editDraft.prices,
                                        [selectedPriceList.id]: Number(e.target.value) || 0,
                                      },
                                    })
                                  }
                                  className="w-28 px-2 py-1 border border-[#E56B1E] rounded text-left text-xs font-bold"
                                />
                              ) : (
                                item.prices[selectedPriceList.id] !== undefined && Number.isFinite(Number(item.prices[selectedPriceList.id])) && Number(item.prices[selectedPriceList.id]) > 0
                                  ? toPersianDigits(formatIRR(item.prices[selectedPriceList.id]))
                                  : '—'
                              )}
                            </td>
                          </>
                        ) : (
                          activePriceLists.map((pl) => (
                            <td
                              key={pl.id}
                              className="py-2.5 px-3 border-l border-crm-g100 font-mono tabular-nums text-left text-crm-g800"
                              dir="ltr"
                            >
                              {isEditing ? (
                                <input
                                  type="number"
                                  value={editDraft.prices[pl.id] ?? ''}
                                  onChange={(e) =>
                                    setEditDraft({
                                      ...editDraft,
                                      prices: {
                                        ...editDraft.prices,
                                        [pl.id]: Number(e.target.value) || 0,
                                      },
                                    })
                                  }
                                  className="w-24 px-1.5 py-1 border border-[#E56B1E] rounded text-left text-xs"
                                />
                              ) : (
                                item.prices[pl.id] !== undefined && Number.isFinite(Number(item.prices[pl.id])) && Number(item.prices[pl.id]) > 0 ? toPersianDigits(formatIRR(item.prices[pl.id])) : '—'
                              )}
                            </td>
                          ))
                        )}

                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          {isEditing ? (
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleSaveItemEdit(item.id)}
                                disabled={isSavingItem}
                                className="p-1.5 bg-[#2F7D57] text-white rounded hover:bg-[#2F7D57] cursor-pointer"
                                title="ذخیره تغییرات"
                              >
                                {isSavingItem ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Check className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingItemId(null);
                                  setEditDraft(null);
                                }}
                                className="p-1.5 bg-crm-g100 text-crm-g600 rounded hover:bg-crm-g200 cursor-pointer"
                                title="انصراف"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : isCatalogPriceEditable(item) ? (
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => startEditingItem(item)}
                                className="p-1.5 text-crm-g500 hover:text-[#E56B1E] hover:bg-crm-brand-soft rounded transition-colors cursor-pointer"
                                title="ویرایش قیمت گرید داخلی؛ کد کالا با سپیدار یکتا تطبیق شده"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : <span className="text-[10px] text-crm-warning">تطبیق یکتای سپیدار لازم است</span>}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>


    </div>
  );
}
