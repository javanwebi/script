import { useState, useMemo, useRef, useEffect, ChangeEvent, FormEvent } from 'react';
import {
  FileSpreadsheet,
  Upload,
  Download,
  Plus,
  Search,
  RefreshCw,
  Check,
  X,
  Trash2,
  Edit3,
  Layers,
  ArrowLeftRight,
  CheckCircle2,
  AlertCircle,
  Loader2,
  SlidersHorizontal,
} from 'lucide-react';
import { ContactItem, PriceList, PriceListItem, SepidarAuthorityStatus, SepidarProduct } from '../types';
import { crmApi } from '../services/crmApi';
import {
  downloadSamplePriceListTemplate,
  exportPriceListsToExcel,
  parseExcelOrCsvFile,
  ParsedExcelWorkbook,
} from '../utils/excel';
import { formatIRR, toPersianDigits } from '../utils/persian';

interface PriceListsViewProps {
  priceLists: PriceList[];
  items: PriceListItem[];
  contacts: ContactItem[];
  onRefreshBootstrap: () => Promise<void>;
  onOpenIntegrations: () => void;
  onShowToast: (msg: string, type?: 'success' | 'error') => void;
  sepidarAuthority: SepidarAuthorityStatus;
}

export default function PriceListsView({
  priceLists,
  items,
  contacts,
  onRefreshBootstrap,
  onOpenIntegrations,
  onShowToast,
  sepidarAuthority,
}: PriceListsViewProps) {
  const [selectedListId, setSelectedListId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    basePrice: number;
    stockQuantity: number;
    prices: Record<string, number>;
  } | null>(null);
  const [isSavingItem, setIsSavingItem] = useState(false);

  // Add Product Modal
  const [isAddProductOpen, setIsAddProductOpen] = useState(false);
  const [newSku, setNewSku] = useState('');
  const [newAccCode, setNewAccCode] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('حوله و منسوجات یکبار مصرف');
  const [newUnit, setNewUnit] = useState('بسته');
  const [newStock, setNewStock] = useState('100');
  const [newBasePrice, setNewBasePrice] = useState('');

  // Add Price List Modal
  const [isAddListOpen, setIsAddListOpen] = useState(false);
  const [newListCode, setNewListCode] = useState('');
  const [newListName, setNewListName] = useState('');
  const [newListDesc, setNewListDesc] = useState('');
  const [newListDiscount, setNewListDiscount] = useState('10');

  // Real Excel Import Modal
  const [isExcelModalOpen, setIsExcelModalOpen] = useState(false);
  const [excelMode, setExcelMode] = useState<'single_list' | 'multi_grade'>('multi_grade');
  const [excelTargetListId, setExcelTargetListId] = useState<string>(
    priceLists[0]?.id || 'pl-grade-a'
  );
  const [parsedWorkbook, setParsedWorkbook] = useState<ParsedExcelWorkbook | null>(null);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [columnMap, setColumnMap] = useState<Record<string, string>>({});
  const [isImportingExcel, setIsImportingExcel] = useState(false);
  const [isSyncingAcc, setIsSyncingAcc] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const selectedPriceList = useMemo(
    () => priceLists.find((p) => p.id === selectedListId) || null,
    [priceLists, selectedListId]
  );

  // Count assigned customers per price list
  const customerCountByList = useMemo(() => {
    const map: Record<string, number> = {};
    for (const pl of priceLists) map[pl.id] = 0;
    for (const c of contacts) {
      if (c.priceListId && map[c.priceListId] !== undefined) {
        map[c.priceListId]++;
      }
    }
    return map;
  }, [priceLists, contacts]);

  const [sepidarProducts, setSepidarProducts] = useState<SepidarProduct[]>([]);
  const [sepidarLoading, setSepidarLoading] = useState(false);
  const [sepidarError, setSepidarError] = useState('');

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

  const startEditingItem = (item: PriceListItem) => {
    setEditingItemId(item.id);
    setEditDraft({
      basePrice: item.basePrice,
      stockQuantity: item.stockQuantity,
      prices: { ...item.prices },
    });
  };

  const handleSaveItemEdit = async (itemId: string) => {
    if (!editDraft) return;
    setIsSavingItem(true);
    try {
      await crmApi.updatePriceListItem(itemId, {
        basePrice: editDraft.basePrice,
        stockQuantity: editDraft.stockQuantity,
        prices: editDraft.prices,
      });
      await onRefreshBootstrap();
      setEditingItemId(null);
      setEditDraft(null);
      onShowToast('قیمت‌ها و موجودی کالا ذخیره و به وب‌هوک سایت sanatpish.com ارسال شد.');
    } catch (err: any) {
      onShowToast(err.message || 'خطا در ذخیره تغییرات کالا');
    } finally {
      setIsSavingItem(false);
    }
  };

  const handleDeleteItem = async (item: PriceListItem) => {
    try {
      await crmApi.deletePriceListItem(item.id);
      await onRefreshBootstrap();
      onShowToast(`کالای «${item.title}» حذف شد.`);
    } catch (err: any) {
      onShowToast(err.message || 'خطا در حذف کالا');
    }
  };

  const handleAddProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!newSku.trim() || !newTitle.trim()) {
      onShowToast('کد کالا (SKU) و عنوان کالا الزامی است.');
      return;
    }
    try {
      await crmApi.createPriceListItem({
        sku: newSku.trim(),
        accountingCode: newAccCode.trim() || undefined,
        title: newTitle.trim(),
        category: newCategory.trim() || 'عمومی',
        unit: newUnit,
        stockQuantity: Number(newStock) || 0,
        basePrice: Number(newBasePrice) || 0,
      });
      await onRefreshBootstrap();
      setIsAddProductOpen(false);
      setNewSku('');
      setNewAccCode('');
      setNewTitle('');
      setNewBasePrice('');
      onShowToast('کالای جدید اضافه و قیمت آن برای تمام لیست‌های A تا E محاسبه شد.');
    } catch (err: any) {
      onShowToast(err.message || 'خطا در ثبت کالا');
    }
  };

  const handleAddPriceList = async (e: FormEvent) => {
    e.preventDefault();
    if (!newListCode.trim() || !newListName.trim()) {
      onShowToast('کد گرید و عنوان لیست قیمت الزامی است.');
      return;
    }
    try {
      await crmApi.createPriceList({
        code: newListCode.trim().toUpperCase(),
        name: newListName.trim(),
        description: newListDesc.trim(),
        discountPercentFromBase: Number(newListDiscount) || 0,
        currency: 'IRR',
      });
      await onRefreshBootstrap();
      setIsAddListOpen(false);
      setNewListCode('');
      setNewListName('');
      setNewListDesc('');
      onShowToast('لیست قیمت جدید ایجاد و برای تمام کالاها فعال شد.');
    } catch (err: any) {
      onShowToast(err.message || 'خطا در ایجاد لیست قیمت');
    }
  };

  // Real Excel upload and auto-mapping
  const handleExcelFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const wb = await parseExcelOrCsvFile(file);
      if (wb.sheets.length === 0 || wb.sheets[0].headers.length === 0) {
        onShowToast('فایل انتخابی خالی است یا سرتیتر معتبر ندارد.');
        return;
      }
      setParsedWorkbook(wb);
      setActiveSheetIdx(0);
      autoMapSheetHeaders(wb.sheets[0].headers);
      onShowToast(`فایل «${file.name}» با ${toPersianDigits(wb.sheets[0].rows.length)} سطر خوانده شد.`);
    } catch {
      onShowToast('خطا در خواندن فایل اکسل. لطفاً فایل با فرمت .xlsx یا .csv معتبر انتخاب کنید.');
    }
  };

  const autoMapSheetHeaders = (headers: string[]) => {
    const map: Record<string, string> = {};
    headers.forEach((h) => {
      const low = h.toLowerCase();
      if (low.includes('sku') || low.includes('کد کالا') || low === 'code') map.sku = h;
      else if (low.includes('حسابداری') || low.includes('accounting')) map.accountingCode = h;
      else if (low.includes('عنوان') || low.includes('نام') || low.includes('title') || low.includes('product')) map.title = h;
      else if (low.includes('دسته') || low.includes('گروه') || low.includes('category')) map.category = h;
      else if (low.includes('واحد') || low.includes('unit')) map.unit = h;
      else if (low.includes('موجودی') || low.includes('انبار') || low.includes('stock')) map.stockQuantity = h;
      else if (low.includes('پایه') || low.includes('base')) map.basePrice = h;
      else if (low.includes('گرید a') || low.includes('grade a') || low === 'a' || low === 'pricea') map.price_A = h;
      else if (low.includes('گرید b') || low.includes('grade b') || low === 'b' || low === 'priceb') map.price_B = h;
      else if (low.includes('گرید c') || low.includes('grade c') || low === 'c' || low === 'pricec') map.price_C = h;
      else if (low.includes('گرید d') || low.includes('grade d') || low === 'd' || low === 'priced') map.price_D = h;
      else if (low.includes('گرید e') || low.includes('grade e') || low === 'e' || low === 'pricee') map.price_E = h;
      else if (low.includes('قیمت') || low.includes('مبلغ') || low.includes('price')) {
        if (!map.price) map.price = h;
      }
    });
    setColumnMap(map);
  };

  const activeSheet = parsedWorkbook?.sheets[activeSheetIdx] || null;

  const handleConfirmExcelImport = async () => {
    if (!activeSheet || !parsedWorkbook) return;
    if (!columnMap.sku && !columnMap.title) {
      onShowToast('حداقل یکی از ستون‌های «کد کالا (SKU)» یا «عنوان کالا» را متصل کنید.');
      return;
    }

    setIsImportingExcel(true);
    try {
      const headerIndex = new Map<string, number>(activeSheet.headers.map((h, i) => [h, i]));
      const getVal = (row: string[], fieldKey: string) => {
        const colName = columnMap[fieldKey];
        if (!colName) return undefined;
        const idx = headerIndex.get(colName);
        return idx !== undefined ? row[idx] : undefined;
      };

      const mappedRows = activeSheet.rows.map((row) => {
        const obj: Record<string, any> = {
          sku: getVal(row, 'sku'),
          accountingCode: getVal(row, 'accountingCode'),
          title: getVal(row, 'title'),
          category: getVal(row, 'category'),
          unit: getVal(row, 'unit'),
          stockQuantity: getVal(row, 'stockQuantity'),
          basePrice: getVal(row, 'basePrice'),
          price: getVal(row, 'price'),
        };
        for (const pl of priceLists) {
          obj[`price_${pl.code}`] = getVal(row, `price_${pl.code}`);
        }
        return obj;
      });

      const result = await crmApi.importPriceListExcel({
        targetPriceListId: excelMode === 'single_list' ? excelTargetListId : undefined,
        mode: excelMode,
        rows: mappedRows,
        fileName: parsedWorkbook.fileName,
      });

      await onRefreshBootstrap();
      setIsExcelModalOpen(false);
      setParsedWorkbook(null);
      onShowToast(
        `ایمپورت اکسل انجام شد: ${toPersianDigits(result.createdCount)} کالای جدید و ${toPersianDigits(
          result.updatedCount
        )} کالا به‌روزرسانی گردید.`
      );
    } catch (err: any) {
      onShowToast(err.message || 'خطا در ایمپورت لیست قیمت');
    } finally {
      setIsImportingExcel(false);
    }
  };

  const handleQuickAccountingSync = async () => {
    setIsSyncingAcc(true);
    try {
      const res = await crmApi.syncAccountingPrices(0);
      await onRefreshBootstrap();
      onShowToast(`همگام‌سازی حسابداری انجام شد (${toPersianDigits(res.updatedCount)} کالا بررسی شد).`);
    } catch (err: any) {
      onShowToast(err.message || 'خطا در همگام‌سازی حسابداری');
    } finally {
      setIsSyncingAcc(false);
    }
  };

  const handleExportExcel = async () => {
    exportPriceListsToExcel(items, priceLists, selectedPriceList || undefined);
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

  useEffect(() => {
    if (!sepidarAuthority.connected) {
      setSepidarProducts([]);
      setSepidarError('');
      return;
    }
    let active = true;
    setSepidarLoading(true);
    setSepidarError('');
    crmApi.getSepidarProducts(searchQuery).then((response) => {
      if (!active) return;
      setSepidarProducts(Array.isArray(response.data?.items) ? response.data.items : []);
    }).catch((error: any) => {
      if (active) {
        setSepidarProducts([]);
        setSepidarError(error?.message || 'دریافت کاتالوگ سپیدار ناموفق بود.');
      }
    }).finally(() => { if (active) setSepidarLoading(false); });
    return () => { active = false; };
  }, [sepidarAuthority.connected, searchQuery]);

  return (
    <div className="flex-1 bg-slate-50 p-4 md:p-6 text-right overflow-y-auto" dir="rtl">
      <div className="max-w-[1400px] mx-auto space-y-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-bold text-slate-900">کاتالوگ و موجودی سپیدار</h1>
            <p className="text-xs text-slate-500 mt-1">مرجع کالا، قیمت و موجودی سپیدار است؛ این صفحه فقط اطلاعات را نمایش می‌دهد.</p>
          </div>
          <div className="flex items-center gap-2">
            <span className={`text-xs rounded-full px-3 py-1.5 ${sepidarAuthority.connected ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
              {sepidarAuthority.connected ? 'متصل به سپیدار · فقط خواندنی' : 'در انتظار API سپیدار'}
            </span>
            <button type="button" onClick={onOpenIntegrations} className="px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white hover:bg-slate-50">وضعیت اتصال</button>
          </div>
        </div>
        {!sepidarAuthority.connected ? (
          <div className="bg-white border border-amber-200 rounded-xl p-5 space-y-2">
            <h2 className="font-bold text-slate-800">اطلاعات محلی و آزمایشی نمایش داده نمی‌شود</h2>
            <p className="text-sm text-slate-600 leading-7">{sepidarAuthority.message}</p>
            <p className="text-xs text-slate-500">پس از دریافت API واقعی، کالاها و موجودی از سپیدار خوانده می‌شوند. قیمت اختصاصی نیز در پرونده هر مشتری با کد حساب سپیدار او نمایش داده خواهد شد.</p>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-3 border-b border-slate-200 flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="absolute right-3 top-2.5 w-4 h-4 text-slate-400"/>
                <input value={searchQuery} onChange={(e)=>setSearchQuery(e.target.value)} placeholder="جستجوی کد یا نام کالا" className="w-full border border-slate-300 rounded-lg pr-9 pl-3 py-2 text-sm"/>
              </div>
              <span className="text-xs text-slate-500">{sepidarProducts.length.toLocaleString('fa-IR')} کالا</span>
            </div>
            {sepidarLoading ? <div className="p-8 text-center text-sm text-slate-500">در حال دریافت اطلاعات از سپیدار…</div>
            : sepidarError ? <div role="alert" className="p-5 text-sm text-rose-700">{sepidarError}</div>
            : sepidarProducts.length === 0 ? <div className="p-8 text-center text-sm text-slate-500">کالایی از سپیدار دریافت نشد.</div>
            : <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead className="bg-slate-50 text-slate-600"><tr><th className="text-right p-3">کد کالا</th><th className="text-right p-3">عنوان</th><th className="text-right p-3">واحد</th><th className="text-right p-3">موجودی</th><th className="text-right p-3">وضعیت قیمت</th></tr></thead>
                <tbody>{sepidarProducts.map((item)=><tr key={item.id} className="border-t border-slate-100">
                  <td className="p-3 font-mono">{item.sku}</td><td className="p-3 font-medium">{item.name}</td><td className="p-3">{item.unit}</td>
                  <td className="p-3 tabular-nums">{item.availableQuantity ?? item.stockQuantity ?? '—'}</td>
                  <td className="p-3 text-xs text-slate-500">قیمت بر اساس کد حساب مشتری از سپیدار</td>
                </tr>)}</tbody>
              </table></div>}
            <div className="p-3 border-t border-slate-200 text-xs text-slate-500">نمایش فقط‌خواندنی؛ هیچ قیمت، کالا یا موجودی از داخل CRM قابل تغییر نیست.</div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex-1 bg-[#f4f6f9] p-5 text-right overflow-y-auto" dir="rtl">
      <div className="max-w-[1440px] mx-auto space-y-5">
        {/* Top Action & Title Row */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <Layers className="w-5 h-5 text-[#009688]" />
              <h1 className="text-base font-bold text-slate-900">
                مدیریت ۵ لیست قیمت و گریدبندی مشتریان (A تا E)
              </h1>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              <span className="font-semibold text-slate-800">ورودی داده:</span> فایل اکسل (.xlsx/.csv) یا همگام‌سازی خودکار از API حسابداری
              <span className="mx-2 text-slate-300">·</span>
              <span className="font-semibold text-slate-800">خروجی داده:</span> اعمال خودکار در پیش‌فاکتور معاملات و پنل اختصاصی سایت sanatpish.com
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setExcelTargetListId(
                  selectedPriceList ? selectedPriceList.id : priceLists[0]?.id || 'pl-grade-a'
                );
                setExcelMode(selectedPriceList ? 'single_list' : 'multi_grade');
                setIsExcelModalOpen(true);
              }}
              className="px-4 py-2 bg-[#00a86b] hover:bg-[#008f5a] text-white rounded-md text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              <span>ایمپورت اکسل لیست قیمت</span>
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              className="px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4 text-slate-500" />
              <span>خروجی اکسل</span>
            </button>

            <button
              type="button"
              onClick={handleQuickAccountingSync}
              disabled={isSyncingAcc}
              className="px-3.5 py-2 bg-white border border-slate-300 hover:border-[#009688] text-slate-700 hover:text-[#009688] rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncingAcc ? 'animate-spin' : ''}`} />
              <span>همگام‌سازی حسابداری</span>
            </button>

            <button
              type="button"
              onClick={onOpenIntegrations}
              className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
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
                ? 'bg-[#1c2841] text-white border-[#1c2841]'
                : 'bg-white border-slate-200 text-slate-800 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold">ماتریس همه گریدها</span>
              <span className="text-xs font-mono tabular-nums opacity-80">
                {toPersianDigits(priceLists.length)} لیست
              </span>
            </div>
            <div
              className={`text-[11px] ${
                selectedListId === 'all' ? 'text-slate-300' : 'text-slate-500'
              }`}
            >
              مقایسه و ویرایش هم‌زمان قیمت کالاها در گریدهای A تا E
            </div>
            <div className="text-[11px] font-mono tabular-nums pt-1 border-t border-current/10">
              {toPersianDigits(items.length)} کالا · {toPersianDigits(contacts.length)} مشتری
            </div>
          </button>

          {priceLists.map((pl) => {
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
                    ? 'bg-teal-50/70 border-[#009688] text-slate-900'
                    : 'bg-white border-slate-200 text-slate-800 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 truncate">
                    گرید {pl.code}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-[#009688] font-semibold">
                    {pl.discountPercentFromBase > 0
                      ? `${toPersianDigits(pl.discountPercentFromBase)}٪-`
                      : 'پایه'}
                  </span>
                </div>
                <div className="text-[11px] text-slate-600 line-clamp-1 font-medium">
                  {pl.name}
                </div>
                <div className="text-[11px] text-slate-500 flex items-center justify-between pt-1 border-t border-slate-100 tabular-nums">
                  <span>{toPersianDigits(assignedCount)} مشتری</span>
                  <span>منبع: {sourceLabel}</span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Table Toolbar */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="p-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-1">
              <div className="relative w-full max-w-xs">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="جستجوی نام کالا، کد SKU یا کد حسابداری..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-md focus:bg-white focus:outline-none focus:border-[#009688]"
                />
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              <span className="text-xs text-slate-500 whitespace-nowrap tabular-nums">
                نمایش {toPersianDigits(filteredItems.length)} از {toPersianDigits(items.length)} کالا
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsAddListOpen(true)}
                className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>افزودن گرید جدید</span>
              </button>

              <button
                type="button"
                onClick={() => setIsAddProductOpen(true)}
                className="px-3.5 py-1.5 bg-[#1c2841] hover:bg-slate-800 text-white rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>افزودن کالا</span>
              </button>
            </div>
          </div>

          {/* Selected Single Price List Info Strip */}
          {selectedPriceList && (
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-slate-900">{selectedPriceList.name}</strong>
                <span aria-hidden="true">·</span>
                <span>{selectedPriceList.description}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {toPersianDigits(customerCountByList[selectedPriceList.id] || 0)} مشتری متصل به این لیست
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setExcelMode('single_list');
                  setExcelTargetListId(selectedPriceList.id);
                  setIsExcelModalOpen(true);
                }}
                className="text-[#009688] hover:underline font-semibold cursor-pointer whitespace-nowrap"
              >
                به‌روزرسانی این لیست با فایل اکسل
              </button>
            </div>
          )}

          {/* Price Matrix / Single List Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                  <th className="py-3 px-3 border-l border-slate-200 whitespace-nowrap">کد کالا / حسابداری</th>
                  <th className="py-3 px-3 border-l border-slate-200 min-w-[220px]">عنوان کالا</th>
                  <th className="py-3 px-3 border-l border-slate-200 text-center whitespace-nowrap">واحد</th>
                  <th className="py-3 px-3 border-l border-slate-200 text-center whitespace-nowrap">موجودی</th>
                  {selectedPriceList ? (
                    <>
                      <th className="py-3 px-3 border-l border-slate-200 text-left whitespace-nowrap">
                        قیمت پایه (ریال)
                      </th>
                      <th className="py-3 px-3 border-l border-slate-200 text-left whitespace-nowrap text-[#009688]">
                        قیمت گرید {selectedPriceList.code} (ریال)
                      </th>
                    </>
                  ) : (
                    priceLists.map((pl) => (
                      <th
                        key={pl.id}
                        className="py-3 px-3 border-l border-slate-200 text-left whitespace-nowrap"
                      >
                        گرید {pl.code}
                      </th>
                    ))
                  )}
                  <th className="py-3 px-3 text-center whitespace-nowrap">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.length === 0 ? (
                  <tr>
                    <td
                      colSpan={selectedPriceList ? 7 : 5 + priceLists.length}
                      className="py-12 text-center text-slate-500"
                    >
                      <div className="space-y-2">
                        <p>هیچ کالایی مطابق جستجوی شما یافت نشد.</p>
                        <button
                          type="button"
                          onClick={() => setIsExcelModalOpen(true)}
                          className="text-[#009688] font-semibold hover:underline cursor-pointer"
                        >
                          ایمپورت کالا و لیست قیمت از فایل اکسل
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((item) => {
                    const isEditing = editingItemId === item.id && editDraft !== null;
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2.5 px-3 border-l border-slate-100 font-mono tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-slate-800">{item.sku}</div>
                          {item.accountingCode && (
                            <div className="text-[11px] text-slate-400">
                              حسابداری: {item.accountingCode}
                            </div>
                          )}
                        </td>

                        <td className="py-2.5 px-3 border-l border-slate-100">
                          <div className="font-semibold text-slate-900">{item.title}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">{item.category}</div>
                        </td>

                        <td className="py-2.5 px-3 border-l border-slate-100 text-center text-slate-600">
                          {item.unit}
                        </td>

                        <td className="py-2.5 px-3 border-l border-slate-100 text-center font-mono tabular-nums">
                          {isEditing ? (
                            <input
                              type="number"
                              value={editDraft.stockQuantity}
                              onChange={(e) =>
                                setEditDraft({
                                  ...editDraft,
                                  stockQuantity: Number(e.target.value) || 0,
                                })
                              }
                              className="w-20 px-2 py-1 border border-[#009688] rounded text-center text-xs"
                              dir="ltr"
                            />
                          ) : (
                            <span
                              className={
                                item.stockQuantity > 20
                                  ? 'text-slate-800 font-medium'
                                  : 'text-amber-700 font-bold'
                              }
                            >
                              {toPersianDigits(item.stockQuantity)}
                            </span>
                          )}
                        </td>

                        {selectedPriceList ? (
                          <>
                            <td
                              className="py-2.5 px-3 border-l border-slate-100 font-mono tabular-nums text-left text-slate-500"
                              dir="ltr"
                            >
                              {isEditing ? (
                                <input
                                  type="number"
                                  value={editDraft.basePrice}
                                  onChange={(e) =>
                                    setEditDraft({
                                      ...editDraft,
                                      basePrice: Number(e.target.value) || 0,
                                    })
                                  }
                                  className="w-28 px-2 py-1 border border-slate-300 rounded text-left text-xs"
                                />
                              ) : (
                                toPersianDigits(formatIRR(item.basePrice))
                              )}
                            </td>
                            <td
                              className="py-2.5 px-3 border-l border-slate-100 font-mono tabular-nums text-left font-bold text-[#00796b]"
                              dir="ltr"
                            >
                              {isEditing ? (
                                <input
                                  type="number"
                                  value={editDraft.prices[selectedPriceList.id] ?? item.basePrice}
                                  onChange={(e) =>
                                    setEditDraft({
                                      ...editDraft,
                                      prices: {
                                        ...editDraft.prices,
                                        [selectedPriceList.id]: Number(e.target.value) || 0,
                                      },
                                    })
                                  }
                                  className="w-28 px-2 py-1 border border-[#009688] rounded text-left text-xs font-bold"
                                />
                              ) : (
                                toPersianDigits(
                                  formatIRR(item.prices[selectedPriceList.id] ?? item.basePrice)
                                )
                              )}
                            </td>
                          </>
                        ) : (
                          priceLists.map((pl) => (
                            <td
                              key={pl.id}
                              className="py-2.5 px-3 border-l border-slate-100 font-mono tabular-nums text-left text-slate-800"
                              dir="ltr"
                            >
                              {isEditing ? (
                                <input
                                  type="number"
                                  value={editDraft.prices[pl.id] ?? item.basePrice}
                                  onChange={(e) =>
                                    setEditDraft({
                                      ...editDraft,
                                      prices: {
                                        ...editDraft.prices,
                                        [pl.id]: Number(e.target.value) || 0,
                                      },
                                    })
                                  }
                                  className="w-24 px-1.5 py-1 border border-[#009688] rounded text-left text-xs"
                                />
                              ) : (
                                toPersianDigits(formatIRR(item.prices[pl.id] ?? item.basePrice))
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
                                className="p-1.5 bg-[#00a86b] text-white rounded hover:bg-[#008f5a] cursor-pointer"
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
                                className="p-1.5 bg-slate-100 text-slate-600 rounded hover:bg-slate-200 cursor-pointer"
                                title="انصراف"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => startEditingItem(item)}
                                className="p-1.5 text-slate-500 hover:text-[#009688] hover:bg-teal-50 rounded transition-colors cursor-pointer"
                                title="ویرایش قیمت و موجودی"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteItem(item)}
                                className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors cursor-pointer"
                                title="حذف کالا"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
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

      {/* ==================== REAL EXCEL IMPORT MODAL ==================== */}
      {isExcelModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden text-right">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-[#00a86b]" />
                <h2 className="text-sm font-bold text-slate-900">
                  ایمپورت واقعی اکسل لیست قیمت (تکی یا ۵ گرید A تا E)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsExcelModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 text-xs">
              {/* Step 1: Import Mode & Template Download */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setExcelMode('multi_grade')}
                  className={`p-3.5 rounded-lg border text-right cursor-pointer transition-colors ${
                    excelMode === 'multi_grade'
                      ? 'border-[#009688] bg-teal-50/50'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="font-bold text-slate-900">ایمپورت هم‌زمان ۵ لیست قیمت (گرید A تا E)</div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    فایل اکسل شما شامل ستون‌های جداگانه برای قیمت هر گرید است.
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setExcelMode('single_list')}
                  className={`p-3.5 rounded-lg border text-right cursor-pointer transition-colors ${
                    excelMode === 'single_list'
                      ? 'border-[#009688] bg-teal-50/50'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="font-bold text-slate-900">ایمپورت برای یک لیست قیمت مشخص</div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    یک لیست قیمت (مثلاً گرید A) انتخاب کرده و ستون قیمت آن را وارد کنید.
                  </div>
                </button>
              </div>

              {excelMode === 'single_list' && (
                <div className="flex flex-col sm:flex-row sm:items-center gap-3 bg-slate-50 p-3 rounded-md border border-slate-200">
                  <label className="font-semibold text-slate-700 whitespace-nowrap">
                    لیست قیمت مقصد:
                  </label>
                  <select
                    value={excelTargetListId}
                    onChange={(e) => setExcelTargetListId(e.target.value)}
                    className="flex-1 bg-white border border-slate-300 rounded px-3 py-1.5 text-xs focus:outline-none focus:border-[#009688]"
                  >
                    {priceLists.map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        گرید {pl.code} — {pl.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* File Picker & Sample Template */}
              <div className="border border-dashed border-slate-300 rounded-lg p-5 bg-slate-50/60 flex flex-col sm:flex-row items-center justify-between gap-4">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleExcelFileSelected}
                  className="hidden"
                />
                <div className="space-y-1">
                  <div className="font-bold text-slate-800">
                    {parsedWorkbook
                      ? `فایل انتخاب‌شده: ${parsedWorkbook.fileName}`
                      : 'فایل اکسل (.xlsx یا .csv) خود را انتخاب کنید'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    تمام ستون‌ها به صورت واقعی خوانده می‌شوند و پس از تایید، قیمت‌ها در دیتابیس و API سایت به‌روز می‌شوند.
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => downloadSamplePriceListTemplate(excelMode, priceLists)}
                    className="px-3 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-md font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>دانلود فایل نمونه</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-4 py-2 bg-[#00a86b] hover:bg-[#008f5a] text-white rounded-md font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>انتخاب فایل اکسل</span>
                  </button>
                </div>
              </div>

              {/* Parsed Sheet Selection + Column Mapping + Live Preview */}
              {activeSheet && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-700">شیت انتخابی:</span>
                      <select
                        value={activeSheetIdx}
                        onChange={(e) => {
                          const idx = Number(e.target.value);
                          setActiveSheetIdx(idx);
                          if (parsedWorkbook?.sheets[idx]) {
                            autoMapSheetHeaders(parsedWorkbook.sheets[idx].headers);
                          }
                        }}
                        className="border border-slate-300 rounded px-2.5 py-1 bg-white"
                      >
                        {parsedWorkbook?.sheets.map((s, idx) => (
                          <option key={s.name} value={idx}>
                            {s.name} ({toPersianDigits(s.rows.length)} ردیف)
                          </option>
                        ))}
                      </select>
                    </div>
                    <span className="text-emerald-700 font-semibold flex items-center gap-1">
                      <CheckCircle2 className="w-4 h-4" />
                      {toPersianDigits(activeSheet.headers.length)} ستون و{' '}
                      {toPersianDigits(activeSheet.rows.length)} ردیف واقعی شناسایی شد
                    </span>
                  </div>

                  {/* Field Mapping Grid */}
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
                    <div className="font-bold text-slate-800">
                      نگاشت ستون‌های فایل اکسل به فیلدهای سیستم (ورودی اکسل ← ستون دیتابیس):
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                      {[
                        { key: 'sku', label: 'کد کالا (SKU) *' },
                        { key: 'title', label: 'عنوان کالا *' },
                        { key: 'accountingCode', label: 'کد حسابداری کالا' },
                        { key: 'unit', label: 'واحد اندازه‌گیری' },
                        { key: 'stockQuantity', label: 'موجودی انبار' },
                        { key: 'category', label: 'دسته‌بندی' },
                        ...(excelMode === 'single_list'
                          ? [{ key: 'price', label: 'ستون قیمت این گرید *' }]
                          : [
                              { key: 'basePrice', label: 'قیمت پایه' },
                              ...priceLists.map((pl) => ({
                                key: `price_${pl.code}`,
                                label: `قیمت گرید ${pl.code}`,
                              })),
                            ]),
                      ].map((field) => (
                        <div key={field.key} className="space-y-1">
                          <label className="block text-[11px] font-semibold text-slate-700">
                            {field.label}
                          </label>
                          <select
                            value={columnMap[field.key] || ''}
                            onChange={(e) =>
                              setColumnMap((prev) => ({
                                ...prev,
                                [field.key]: e.target.value,
                              }))
                            }
                            className="w-full bg-white border border-slate-300 rounded px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#009688]"
                          >
                            <option value="">-- بدون اتصال --</option>
                            {activeSheet.headers.map((h) => (
                              <option key={h} value={h}>
                                {h}
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Preview First 5 Rows */}
                  <div className="border border-slate-200 rounded-lg overflow-x-auto">
                    <table className="w-full text-right border-collapse text-[11px]">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          {activeSheet.headers.map((h) => (
                            <th key={h} className="py-2 px-3 border-l border-slate-200 whitespace-nowrap">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeSheet.rows.slice(0, 5).map((r, rIdx) => (
                          <tr key={rIdx}>
                            {r.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className="py-1.5 px-3 border-l border-slate-100 text-slate-700 whitespace-nowrap font-mono tabular-nums"
                              >
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
              <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-slate-400" />
                <span>کالاهای دارای SKU مشابه به‌روزرسانی و کالاهای جدید به کاتالوگ اضافه می‌شوند.</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsExcelModalOpen(false)}
                  className="px-4 py-2 bg-white border border-slate-300 rounded-md text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="button"
                  disabled={!activeSheet || isImportingExcel}
                  onClick={handleConfirmExcelImport}
                  className="px-5 py-2 bg-[#00a86b] hover:bg-[#008f5a] disabled:opacity-50 text-white rounded-md text-xs font-semibold flex items-center gap-2 cursor-pointer"
                >
                  {isImportingExcel && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>ثبت و ایمپورت نهایی</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== ADD PRODUCT MODAL ==================== */}
      {isAddProductOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleAddProduct}
            className="bg-white border border-slate-200 rounded-lg shadow-2xl w-full max-w-lg overflow-hidden text-right"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">افزودن کالای جدید به لیست‌های قیمت</h2>
              <button
                type="button"
                onClick={() => setIsAddProductOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">کد کالا (SKU) *</label>
                  <input
                    type="text"
                    required
                    value={newSku}
                    onChange={(e) => setNewSku(e.target.value)}
                    placeholder="مثال: SP-800"
                    className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono text-left"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">کد در حسابداری</label>
                  <input
                    type="text"
                    value={newAccCode}
                    onChange={(e) => setNewAccCode(e.target.value)}
                    placeholder="مثال: 105009"
                    className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono text-left"
                    dir="ltr"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">عنوان کالا *</label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="نام دقیق محصول"
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">واحد</label>
                  <select
                    value={newUnit}
                    onChange={(e) => setNewUnit(e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-md bg-white"
                  >
                    <option value="بسته">بسته</option>
                    <option value="کارتن">کارتن</option>
                    <option value="عدد">عدد</option>
                    <option value="رول">رول</option>
                    <option value="کیلوگرم">کیلوگرم</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">موجودی انبار</label>
                  <input
                    type="number"
                    value={newStock}
                    onChange={(e) => setNewStock(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono text-left"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">قیمت پایه (ریال) *</label>
                  <input
                    type="number"
                    required
                    value={newBasePrice}
                    onChange={(e) => setNewBasePrice(e.target.value)}
                    placeholder="15000000"
                    className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono text-left"
                    dir="ltr"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">دسته‌بندی</label>
                <input
                  type="text"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <p className="text-[11px] text-slate-500 bg-slate-50 p-2.5 rounded border border-slate-200">
                پس از ثبت، قیمت این کالا به‌صورت خودکار برای هر ۵ لیست قیمت (A تا E) بر اساس درصد تخفیف هر گرید محاسبه می‌شود و بعداً می‌توانید هر گرید را جداگانه ویرایش کنید.
              </p>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsAddProductOpen(false)}
                className="px-4 py-2 bg-white border border-slate-300 rounded-md text-xs text-slate-700 cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="px-5 py-2 bg-[#00a86b] hover:bg-[#008f5a] text-white rounded-md text-xs font-semibold cursor-pointer"
              >
                ذخیره کالا
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== ADD PRICE LIST MODAL ==================== */}
      {isAddListOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleAddPriceList}
            className="bg-white border border-slate-200 rounded-lg shadow-2xl w-full max-w-md overflow-hidden text-right"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">تعریف لیست قیمت / گرید جدید</h2>
              <button
                type="button"
                onClick={() => setIsAddListOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">کد گرید *</label>
                  <input
                    type="text"
                    required
                    value={newListCode}
                    onChange={(e) => setNewListCode(e.target.value)}
                    placeholder="مثال: F یا VIP"
                    className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono text-left"
                    dir="ltr"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">عنوان لیست قیمت *</label>
                  <input
                    type="text"
                    required
                    value={newListName}
                    onChange={(e) => setNewListName(e.target.value)}
                    placeholder="مثال: لیست قیمت VIP صادراتی"
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  درصد تخفیف اولیه نسبت به قیمت پایه
                </label>
                <input
                  type="number"
                  min="0"
                  max="90"
                  value={newListDiscount}
                  onChange={(e) => setNewListDiscount(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono text-left"
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">توضیحات</label>
                <textarea
                  rows={2}
                  value={newListDesc}
                  onChange={(e) => setNewListDesc(e.target.value)}
                  placeholder="توضیح مخاطب هدف این گرید"
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsAddListOpen(false)}
                className="px-4 py-2 bg-white border border-slate-300 rounded-md text-xs text-slate-700 cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="px-5 py-2 bg-[#00a86b] hover:bg-[#008f5a] text-white rounded-md text-xs font-semibold cursor-pointer"
              >
                ایجاد لیست قیمت
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
