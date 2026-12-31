import { useState, useRef, ChangeEvent, DragEvent } from 'react';
import {
  Download,
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  X,
  Smile,
  Layers,
  Loader2,
  AlertCircle,
  GitMerge,
  Copy,
  FileDown,
} from 'lucide-react';
import { ImportLog, PriceList } from '../../types';
import {
  parseExcelOrCsvFile,
  ParsedExcelWorkbook,
  downloadSampleContactsTemplate,
  downloadSamplePriceListTemplate,
} from '../../utils/excel';
import { crmApi } from '../../services/crmApi';
import { toPersianDigits } from '../../utils/persian';

interface SettingsImportViewProps {
  priceLists?: PriceList[];
  importLogs?: ImportLog[];
  onRefreshBootstrap?: () => Promise<void>;
  onShowToast?: (msg: string, type?: 'success' | 'error') => void;
}

type ImportMode = 'contacts' | 'price_list_single' | 'price_list_multi';

interface TargetFieldOption {
  key: string;
  label: string;
  required?: boolean;
}

const CONTACT_TARGET_FIELDS: TargetFieldOption[] = [
  { key: 'name', label: 'نام و نام خانوادگی / نام مشتری', required: true },
  { key: 'companyName', label: 'نام شرکت' },
  { key: 'mobile', label: 'شماره موبایل' },
  { key: 'phone', label: 'تلفن ثابت' },
  { key: 'customerCode', label: 'کد مشتری' },
  { key: 'accountingCode', label: 'کد تفضیلی حسابداری' },
  { key: 'city', label: 'شهر' },
  { key: 'fieldOfActivity', label: 'زمینه فعالیت' },
  { key: 'gradeCode', label: 'گرید لیست قیمت (A تا E)' },
  { key: 'paymentMethods', label: 'روش پرداخت (نقدی/اعتباری/چکی)' },
  { key: 'creditLimit', label: 'سقف اعتبار' },
  { key: 'checkLimit', label: 'سقف چک' },
  { key: 'email', label: 'ایمیل' },
  { key: 'owner', label: 'مسئول مشتری' },
];

const PRICE_SINGLE_FIELDS: TargetFieldOption[] = [
  { key: 'sku', label: 'کد کالا (SKU)', required: true },
  { key: 'title', label: 'عنوان کالا', required: true },
  { key: 'price', label: 'قیمت این لیست', required: true },
  { key: 'accountingCode', label: 'کد کالا در حسابداری' },
  { key: 'category', label: 'دسته‌بندی' },
  { key: 'unit', label: 'واحد' },
  { key: 'stockQuantity', label: 'موجودی انبار' },
];

function guessContactField(header: string): string {
  const h = header.trim().toLowerCase();
  if (h.includes('نام') && !h.includes('شرکت')) return 'name';
  if (h.includes('شرکت') || h.includes('company')) return 'companyName';
  if (h.includes('موبایل') || h.includes('همراه') || h.includes('mobile')) return 'mobile';
  if (h.includes('تلفن') || h.includes('phone')) return 'phone';
  if (h.includes('تفضیل') || h.includes('حسابدار')) return 'accountingCode';
  if (h.includes('کد') || h.includes('code')) return 'customerCode';
  if (h.includes('شهر') || h.includes('city')) return 'city';
  if (h.includes('فعالیت') || h.includes('صنف')) return 'fieldOfActivity';
  if (h.includes('گرید') || h.includes('لیست قیمت') || h.includes('grade')) return 'gradeCode';
  if (h.includes('پرداخت') || h.includes('تسویه') || h.includes('payment')) return 'paymentMethods';
  if (h.includes('اعتبار') || h.includes('credit')) return 'creditLimit';
  if (h.includes('چک') || h.includes('check')) return 'checkLimit';
  if (h.includes('ایمیل') || h.includes('email')) return 'email';
  if (h.includes('مسئول') || h.includes('owner')) return 'owner';
  return '';
}

function guessPriceField(header: string, mode: ImportMode, priceLists: PriceList[]): string {
  const h = header.trim().toLowerCase();
  if (h.includes('sku') || (h.includes('کد') && !h.includes('حسابدار'))) return 'sku';
  if (h.includes('حسابدار') || h.includes('accounting')) return 'accountingCode';
  if (h.includes('عنوان') || h.includes('نام') || h.includes('title')) return 'title';
  if (h.includes('دسته') || h.includes('گروه') || h.includes('category')) return 'category';
  if (h.includes('واحد') || h.includes('unit')) return 'unit';
  if (h.includes('موجودی') || h.includes('تعداد') || h.includes('stock')) return 'stockQuantity';
  if (mode === 'price_list_multi') {
    if (h.includes('پایه') || h.includes('base')) return 'basePrice';
    for (const pl of priceLists) {
      const codeLow = pl.code.toLowerCase();
      if (
        h.includes(`گرید ${codeLow}`) ||
        h.includes(`grade ${codeLow}`) ||
        h === codeLow ||
        h.includes(`لیست ${codeLow}`)
      ) {
        return `grade_${pl.code}`;
      }
    }
    return '';
  }
  if (h.includes('قیمت') || h.includes('مبلغ') || h.includes('price')) return 'price';
  return '';
}

export default function SettingsImportView({
  priceLists = [],
  importLogs = [],
  onRefreshBootstrap,
  onShowToast,
}: SettingsImportViewProps) {
  const [wizardStep, setWizardStep] = useState<0 | 1 | 2 | 3>(0);
  const [importMode, setImportMode] = useState<ImportMode>('contacts');
  const [targetPriceListId, setTargetPriceListId] = useState<string>(priceLists[0]?.id || '');
  const [defaultCustomerPriceListId, setDefaultCustomerPriceListId] = useState<string>(
    priceLists[priceLists.length - 1]?.id || priceLists[0]?.id || ''
  );

  const [workbook, setWorkbook] = useState<ParsedExcelWorkbook | null>(null);
  const [selectedSheetIndex, setSelectedSheetIndex] = useState<number>(0);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  const [duplicateStrategy, setDuplicateStrategy] = useState<'merge' | 'duplicate'>('merge');
  const [isParsing, setIsParsing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeSheet = workbook?.sheets[selectedSheetIndex];

  const notify = (msg: string, type: 'success' | 'error' = 'success') => {
    if (onShowToast) onShowToast(msg, type);
  };

  const priceMultiFields: TargetFieldOption[] = [
    { key: 'sku', label: 'کد کالا (SKU)', required: true },
    { key: 'title', label: 'عنوان کالا', required: true },
    { key: 'accountingCode', label: 'کد کالا در حسابداری' },
    { key: 'category', label: 'دسته‌بندی' },
    { key: 'unit', label: 'واحد' },
    { key: 'stockQuantity', label: 'موجودی انبار' },
    { key: 'basePrice', label: 'قیمت پایه (لیست اصلی)' },
    ...priceLists.map((pl) => ({
      key: `grade_${pl.code}`,
      label: `قیمت گرید ${pl.code} (${pl.name})`,
    })),
  ];

  const availableFields =
    importMode === 'contacts'
      ? CONTACT_TARGET_FIELDS
      : importMode === 'price_list_single'
      ? PRICE_SINGLE_FIELDS
      : priceMultiFields;

  const autoMapSheetHeaders = (headers: string[], mode: ImportMode) => {
    const nextMap: Record<string, string> = {};
    for (const h of headers) {
      nextMap[h] =
        mode === 'contacts' ? guessContactField(h) : guessPriceField(h, mode, priceLists);
    }
    setColumnMapping(nextMap);
  };

  const processUploadedFile = async (file: File) => {
    setParseError(null);
    setIsParsing(true);
    try {
      const parsed = await parseExcelOrCsvFile(file);
      if (!parsed.sheets.length || !parsed.sheets[0].headers.length) {
        setParseError('فایل انتخاب‌شده خالی است یا ستون معتبری در آن یافت نشد.');
        return;
      }
      setWorkbook(parsed);
      setSelectedSheetIndex(0);
      autoMapSheetHeaders(parsed.sheets[0].headers, importMode);
      notify(`فایل «${file.name}» با ${toPersianDigits(parsed.sheets[0].rows.length)} ردیف خوانده شد.`);
    } catch (err: any) {
      setParseError(err?.message || 'خطا در خواندن فایل اکسل. فرمت xlsx، xls یا csv را بررسی کنید.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void processUploadedFile(file);
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file) void processUploadedFile(file);
  };

  const handleSheetSwitch = (index: number) => {
    setSelectedSheetIndex(index);
    const sh = workbook?.sheets[index];
    if (sh) autoMapSheetHeaders(sh.headers, importMode);
  };

  const handleExecuteImport = async () => {
    if (!workbook || !activeSheet) return;
    setIsImporting(true);
    try {
      const mappedRows = activeSheet.rows.map((cells) => {
        const obj: Record<string, any> = {};
        activeSheet.headers.forEach((header, idx) => {
          const targetKey = columnMapping[header];
          if (targetKey) {
            obj[targetKey] = cells[idx] ?? '';
          }
        });
        return obj;
      });

      if (importMode === 'contacts') {
        const res = await crmApi.importContacts({
          rows: mappedRows,
          duplicateStrategy,
          fileName: workbook.fileName,
          defaultPriceListId: defaultCustomerPriceListId || undefined,
        });
        if (onRefreshBootstrap) await onRefreshBootstrap();
        notify(
          `ایمپورت مشتریان انجام شد: ${toPersianDigits(res.createdCount)} جدید و ${toPersianDigits(
            res.updatedCount
          )} به‌روزرسانی.`
        );
      } else {
        const res = await crmApi.importPriceListExcel({
          targetPriceListId:
            importMode === 'price_list_single'
              ? targetPriceListId || priceLists[0]?.id
              : undefined,
          mode: importMode === 'price_list_multi' ? 'multi_grade' : 'single_list',
          rows: mappedRows,
          fileName: workbook.fileName,
        });
        if (onRefreshBootstrap) await onRefreshBootstrap();
        notify(
          `ایمپورت لیست قیمت انجام شد: ${toPersianDigits(res.createdCount)} کالای جدید و ${toPersianDigits(
            res.updatedCount
          )} کالا به‌روزرسانی شد.`
        );
      }

      setWizardStep(0);
      setWorkbook(null);
      setColumnMapping({});
    } catch (err: any) {
      notify(err?.message || 'خطا در اجرای ایمپورت', 'error');
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="flex-1 bg-[#F6F6F7] p-6 text-right font-sans overflow-y-auto" dir="rtl">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-[#E56B1E]">ایمپورت واقعی اکسل (مشتریان و لیست‌های قیمت)</h1>
            <p className="text-xs text-crm-g500 mt-1">
              ورودی فایل‌های واقعی .xlsx / .xls / .csv با تشخیص ستون‌ها، ذخیره دائمی در دیتابیس و ثبت تاریخچه
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => downloadSampleContactsTemplate()}
              className="px-3 py-2 bg-white border border-crm-g300 hover:bg-crm-g50 text-crm-g700 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5 text-crm-brand-hover" />
              <span>دانلود نمونه اکسل مشتریان</span>
            </button>
            <button
              type="button"
              onClick={() => downloadSamplePriceListTemplate('multi_grade', priceLists)}
              className="px-3 py-2 bg-white border border-crm-g300 hover:bg-crm-g50 text-crm-g700 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5 text-crm-brand-hover" />
              <span>دانلود نمونه اکسل ۵ گرید قیمت</span>
            </button>
          </div>
        </div>

        {/* VIEW 0: Start & Real History */}
        {wizardStep === 0 && (
          <>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-white border border-crm-g200 rounded-lg p-5 flex flex-col justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="w-9 h-9 rounded-lg bg-crm-brand-soft text-crm-brand-hover flex items-center justify-center">
                    <Smile className="w-5 h-5" />
                  </div>
                  <h2 className="font-bold text-sm text-crm-g900">ایمپورت مشتریان با گرید و شرایط پرداخت</h2>
                  <p className="text-xs text-crm-g500 leading-relaxed">
                    ورود گروهی اشخاص و شرکت‌ها، کد تفضیلی حسابداری، گرید قیمت (A تا E) و روش‌های پرداخت نقدی/اعتباری/چکی.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setImportMode('contacts');
                    setWorkbook(null);
                    setWizardStep(1);
                  }}
                  className="w-full py-2 bg-[#00a65a] hover:bg-[#008d4c] text-white rounded text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>شروع ایمپورت مشتریان</span>
                </button>
              </div>

              <div className="bg-white border border-crm-g200 rounded-lg p-5 flex flex-col justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="w-9 h-9 rounded-lg bg-crm-info-soft text-crm-info flex items-center justify-center">
                    <Layers className="w-5 h-5" />
                  </div>
                  <h2 className="font-bold text-sm text-crm-g900">ایمپورت یک لیست قیمت مشخص</h2>
                  <p className="text-xs text-crm-g500 leading-relaxed">
                    آپلود فایل اکسل برای یک گرید انتخابی (مثلاً فقط لیست قیمت A یا B) و به‌روزرسانی قیمت‌ها بر اساس SKU.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setImportMode('price_list_single');
                    setTargetPriceListId(priceLists[0]?.id || '');
                    setWorkbook(null);
                    setWizardStep(1);
                  }}
                  className="w-full py-2 bg-[#2563eb] hover:bg-[#1d4ed8] text-white rounded text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>شروع ایمپورت لیست قیمت تکی</span>
                </button>
              </div>

              <div className="bg-white border border-crm-g200 rounded-lg p-5 flex flex-col justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="w-9 h-9 rounded-lg bg-crm-info-soft text-crm-info flex items-center justify-center">
                    <FileSpreadsheet className="w-5 h-5" />
                  </div>
                  <h2 className="font-bold text-sm text-crm-g900">ایمپورت ماتریس ۵ لیست قیمت (A تا E)</h2>
                  <p className="text-xs text-crm-g500 leading-relaxed">
                    آپلود یک فایل اکسل جامع شامل تمام ستون‌های گرید A تا E و موجودی انبار در یک مرحله.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setImportMode('price_list_multi');
                    setWorkbook(null);
                    setWizardStep(1);
                  }}
                  className="w-full py-2 bg-[#E56B1E] hover:bg-[#CC5C15] text-white rounded text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>شروع ایمپورت چندگریده</span>
                </button>
              </div>
            </div>

            {/* Real History Table */}
            <div className="space-y-3">
              <h2 className="text-base font-bold text-crm-g800">تاریخچه ایمپورت‌های انجام‌شده</h2>
              <div className="bg-white border border-crm-g200 rounded-lg overflow-hidden">
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-crm-g200 bg-crm-g50 text-crm-g700 font-bold">
                      <th className="py-3 px-4">زمان</th>
                      <th className="py-3 px-4">نام فایل</th>
                      <th className="py-3 px-4 text-center">نوع</th>
                      <th className="py-3 px-4 text-center">کل ردیف‌ها</th>
                      <th className="py-3 px-4 text-center">جدید / ویرایش</th>
                      <th className="py-3 px-4 text-center">وضعیت</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-crm-g100">
                    {importLogs.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-crm-g400">
                          هنوز فایل اکسلی ایمپورت نشده است. از کارت‌های بالا یکی را انتخاب کنید.
                        </td>
                      </tr>
                    ) : (
                      importLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-crm-g50/70">
                          <td className="py-3 px-4 text-crm-g600 text-[11px]">
                            {log.date}
                          </td>
                          <td className="py-3 px-4 font-medium text-crm-g800">{log.fileName}</td>
                          <td className="py-3 px-4 text-center">
                            {log.entityType === 'contacts' ? 'مشتریان' : 'لیست قیمت'}
                          </td>
                          <td className="py-3 px-4 text-center font-mono tabular-nums font-bold">
                            {toPersianDigits(log.rowCount)}
                          </td>
                          <td className="py-3 px-4 text-center font-mono tabular-nums text-crm-g600">
                            {toPersianDigits(log.createdCount)} جدید / {toPersianDigits(log.updatedCount)} آپدیت
                          </td>
                          <td className="py-3 px-4 text-center">
                            <span className="text-crm-success font-bold">انجام شده</span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* WIZARD STEPS 1-3 */}
        {wizardStep > 0 && (
          <div className="space-y-5">
            <div className="bg-white border border-crm-g200 rounded-lg overflow-hidden flex items-center text-xs">
              {[
                { step: 1, title: '۱. بارگذاری فایل اکسل و پیش‌نمایش' },
                { step: 2, title: '۲. تطبیق ستون‌های فایل با فیلدهای CRM' },
                { step: 3, title: '۳. تنظیمات تکرار و اجرای نهایی' },
              ].map((st) => (
                <div
                  key={st.step}
                  className={`flex-1 py-3 px-4 text-center border-l last:border-l-0 border-crm-g200 ${
                    wizardStep === st.step
                      ? 'bg-crm-brand-soft/70 text-crm-brand-hover font-bold border-b-2 border-b-crm-brand'
                      : wizardStep > st.step
                      ? 'text-crm-success font-medium'
                      : 'text-crm-g400'
                  }`}
                >
                  {st.title}
                </div>
              ))}
            </div>

            {wizardStep === 1 && (
              <div className="bg-white border border-crm-g200 rounded-lg p-6 space-y-5">
                {importMode === 'price_list_single' && (
                  <div className="max-w-md space-y-1.5">
                    <label className="block text-xs font-bold text-crm-g700">
                      انتخاب لیست قیمت مقصد برای به‌روزرسانی:
                    </label>
                    <select
                      value={targetPriceListId}
                      onChange={(e) => setTargetPriceListId(e.target.value)}
                      className="w-full border border-crm-g300 rounded px-3 py-2 text-xs bg-white"
                    >
                      {priceLists.map((pl) => (
                        <option key={pl.id} value={pl.id}>
                          گرید {pl.code} — {pl.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {importMode === 'contacts' && priceLists.length > 0 && (
                  <div className="max-w-md space-y-1.5">
                    <label className="block text-xs font-bold text-crm-g700">
                      گرید پیش‌فرض (برای ردیف‌هایی که ستون گرید ندارند):
                    </label>
                    <select
                      value={defaultCustomerPriceListId}
                      onChange={(e) => setDefaultCustomerPriceListId(e.target.value)}
                      className="w-full border border-crm-g300 rounded px-3 py-2 text-xs bg-white"
                    >
                      {priceLists.map((pl) => (
                        <option key={pl.id} value={pl.id}>
                          گرید {pl.code} — {pl.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileChange}
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                />

                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-crm-g300 hover:border-crm-brand rounded-lg p-8 text-center cursor-pointer transition-colors bg-crm-g50/50"
                >
                  {isParsing ? (
                    <div className="flex flex-col items-center gap-2 text-crm-g600 text-xs">
                      <Loader2 className="w-7 h-7 animate-spin text-crm-brand-hover" />
                      <span>در حال خواندن فایل اکسل...</span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-2">
                      <FileSpreadsheet className="w-9 h-9 text-crm-brand-hover" />
                      <div className="text-sm font-bold text-crm-g800">
                        فایل اکسل (.xlsx / .xls / .csv) را اینجا رها کنید یا کلیک نمایید
                      </div>
                      <div className="text-xs text-crm-g500">
                        {workbook
                          ? `فایل انتخاب‌شده: ${workbook.fileName}`
                          : 'ردیف اول به عنوان نام ستون‌ها خوانده می‌شود'}
                      </div>
                    </div>
                  )}
                </div>

                {parseError && (
                  <div className="bg-crm-danger-soft border border-crm-danger-soft rounded p-3 text-xs text-crm-danger flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{parseError}</span>
                  </div>
                )}

                {workbook && activeSheet && (
                  <div className="space-y-4">
                    {workbook.sheets.length > 1 && (
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-bold text-crm-g700">انتخاب شیت (Sheet):</span>
                        <select
                          value={selectedSheetIndex}
                          onChange={(e) => handleSheetSwitch(Number(e.target.value))}
                          className="border border-crm-g300 rounded px-3 py-1.5 bg-white"
                        >
                          {workbook.sheets.map((sh, idx) => (
                            <option key={sh.name} value={idx}>
                              {sh.name} ({toPersianDigits(sh.rows.length)} ردیف)
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="text-xs text-crm-g700 font-medium">
                      تعداد <strong>{toPersianDigits(activeSheet.headers.length)}</strong> ستون و{' '}
                      <strong>{toPersianDigits(activeSheet.rows.length)}</strong> ردیف داده شناسایی شد (پیش‌نمایش ۵ ردیف اول):
                    </div>

                    <div className="border border-crm-g200 rounded overflow-x-auto">
                      <table className="w-full text-right border-collapse text-xs">
                        <thead>
                          <tr className="bg-crm-g50 border-b border-crm-g200">
                            {activeSheet.headers.map((h) => (
                              <th key={h} className="py-2 px-3 border-l border-crm-g200 font-bold text-crm-g700 whitespace-nowrap">
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-crm-g100">
                          {activeSheet.rows.slice(0, 5).map((row, rIdx) => (
                            <tr key={rIdx}>
                              {row.map((cell, cIdx) => (
                                <td key={cIdx} className="py-2 px-3 border-l border-crm-g100 text-crm-g700 whitespace-nowrap">
                                  {cell || '—'}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-3 pt-2">
                  <button
                    type="button"
                    disabled={!workbook || !activeSheet || activeSheet.rows.length === 0}
                    onClick={() => setWizardStep(2)}
                    className="px-5 py-2 bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-50 text-white rounded text-xs font-bold cursor-pointer"
                  >
                    مرحله بعد (تطبیق ستون‌ها)
                  </button>
                  <button
                    type="button"
                    onClick={() => setWizardStep(0)}
                    className="px-5 py-2 bg-white border border-crm-g300 hover:bg-crm-g50 text-crm-g700 rounded text-xs font-medium cursor-pointer"
                  >
                    انصراف
                  </button>
                </div>
              </div>
            )}

            {wizardStep === 2 && activeSheet && (
              <div className="bg-white border border-crm-g200 rounded-lg p-6 space-y-4">
                <div className="text-xs text-crm-g600">
                  برای هر ستون فایل اکسل خود، فیلد متناظر در CRM را انتخاب کنید (ستون‌های بدون انتخاب نادیده گرفته می‌شوند):
                </div>

                <div className="space-y-2.5">
                  {activeSheet.headers.map((header, idx) => (
                    <div
                      key={header}
                      className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center p-3 border border-crm-g200 rounded bg-crm-g50/50 text-xs"
                    >
                      <div className="md:col-span-5">
                        <div className="font-bold text-crm-g800">{header}</div>
                        <div className="text-[11px] text-crm-g500 truncate mt-0.5">
                          نمونه ردیف اول: {activeSheet.rows[0]?.[idx] || '—'}
                        </div>
                      </div>
                      <div className="md:col-span-7">
                        <select
                          value={columnMapping[header] || ''}
                          onChange={(e) =>
                            setColumnMapping((prev) => ({ ...prev, [header]: e.target.value }))
                          }
                          className="w-full border border-crm-g300 rounded px-3 py-2 bg-white text-xs text-crm-g800"
                        >
                          <option value="">-- ایمپورت نشود (نادیده گرفتن) --</option>
                          {availableFields.map((f) => (
                            <option key={f.key} value={f.key}>
                              {f.label} {f.required ? '(اجباری)' : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-crm-g200">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setWizardStep(3)}
                      className="px-5 py-2 bg-[#2563eb] hover:bg-[#1d4ed8] text-white rounded text-xs font-bold cursor-pointer"
                    >
                      مرحله بعد
                    </button>
                    <button
                      type="button"
                      onClick={() => setWizardStep(0)}
                      className="px-5 py-2 bg-white border border-crm-g300 text-crm-g700 rounded text-xs cursor-pointer"
                    >
                      انصراف
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setWizardStep(1)}
                    className="px-5 py-2 bg-white border border-crm-g300 text-crm-g700 rounded text-xs cursor-pointer"
                  >
                    مرحله قبل
                  </button>
                </div>
              </div>
            )}

            {wizardStep === 3 && activeSheet && (
              <div className="bg-white border border-crm-g200 rounded-lg p-6 space-y-6">
                {importMode === 'contacts' && (
                  <div className="space-y-3">
                    <h3 className="text-sm font-bold text-crm-g800">
                      نحوه برخورد با مشتریان تکراری (تطبیق با شماره موبایل یا کد مشتری):
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <button
                        type="button"
                        onClick={() => setDuplicateStrategy('merge')}
                        className={`p-4 rounded-lg border-2 text-right transition-colors cursor-pointer ${
                          duplicateStrategy === 'merge'
                            ? 'border-crm-brand-hover bg-crm-brand-soft/40'
                            : 'border-crm-g200 hover:border-crm-g300'
                        }`}
                      >
                        <div className="flex items-center gap-2 font-bold text-xs text-crm-g900">
                          <GitMerge className="w-4 h-4 text-crm-brand-hover" />
                          <span>ادغام و به‌روزرسانی مشتری موجود (پیشنهادی)</span>
                        </div>
                        <p className="text-[11px] text-crm-g500 mt-1">
                          اگر موبایل یا کد مشتری وجود داشت، اطلاعات و گرید او آپدیت می‌شود.
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setDuplicateStrategy('duplicate')}
                        className={`p-4 rounded-lg border-2 text-right transition-colors cursor-pointer ${
                          duplicateStrategy === 'duplicate'
                            ? 'border-crm-brand-hover bg-crm-brand-soft/40'
                            : 'border-crm-g200 hover:border-crm-g300'
                        }`}
                      >
                        <div className="flex items-center gap-2 font-bold text-xs text-crm-g900">
                          <Copy className="w-4 h-4 text-crm-g600" />
                          <span>ثبت به عنوان رکورد جدید</span>
                        </div>
                        <p className="text-[11px] text-crm-g500 mt-1">
                          تمامی ردیف‌های اکسل به صورت مشتری جدید ثبت می‌شوند.
                        </p>
                      </button>
                    </div>
                  </div>
                )}

                <div className="bg-crm-g50 border border-crm-g200 rounded p-4 text-xs space-y-1">
                  <div>
                    <strong>فایل آماده ایمپورت:</strong> {workbook?.fileName}
                  </div>
                  <div>
                    <strong>تعداد ردیف‌ها:</strong> {toPersianDigits(activeSheet.rows.length)} ردیف
                  </div>
                  <div>
                    <strong>ستون‌های متصل‌شده:</strong>{' '}
                    {toPersianDigits(Object.values(columnMapping).filter(Boolean).length)} ستون
                  </div>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-crm-g200">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={isImporting}
                      onClick={handleExecuteImport}
                      className="px-6 py-2.5 bg-[#00a65a] hover:bg-[#008d4c] disabled:opacity-60 text-white rounded text-xs font-bold flex items-center gap-2 cursor-pointer"
                    >
                      {isImporting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      <span>تایید و اجرای ایمپورت واقعی</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setWizardStep(0)}
                      className="px-5 py-2 bg-white border border-crm-g300 text-crm-g700 rounded text-xs cursor-pointer"
                    >
                      انصراف
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setWizardStep(2)}
                    className="px-5 py-2 bg-white border border-crm-g300 text-crm-g700 rounded text-xs cursor-pointer"
                  >
                    مرحله قبل
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
