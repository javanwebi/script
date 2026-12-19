import { ContactItem, DailyTaskItem, Deal, PriceList, PriceListItem, ProformaItem } from '../types';

async function loadXlsx() {
  return import('xlsx');
}

export interface ParsedExcelSheet {
  name: string;
  headers: string[];
  rows: string[][];
}

export interface ParsedExcelWorkbook {
  fileName: string;
  sheets: ParsedExcelSheet[];
}

export async function parseExcelOrCsvFile(file: File): Promise<ParsedExcelWorkbook> {
  const XLSX = await loadXlsx();
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', codepage: 65001 });

  const sheets: ParsedExcelSheet[] = workbook.SheetNames.map((sheetName) => {
    const ws = workbook.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json<any[]>(ws, {
      header: 1,
      defval: '',
      raw: false,
    });

    const nonEmpty = matrix.filter(
      (row) => Array.isArray(row) && row.some((cell) => String(cell ?? '').trim() !== '')
    );

    if (nonEmpty.length === 0) {
      return { name: sheetName, headers: [], rows: [] };
    }

    const headers = nonEmpty[0].map((cell, idx) => {
      const cleaned = String(cell ?? '').trim();
      return cleaned || `ستون ${idx + 1}`;
    });

    const rows = nonEmpty.slice(1).map((row) =>
      headers.map((_, colIdx) => String(row[colIdx] ?? '').trim())
    );

    return { name: sheetName, headers, rows };
  });

  return {
    fileName: file.name,
    sheets,
  };
}

export async function downloadExcelFile(
  fileName: string,
  sheetName: string,
  rows: Record<string, any>[]
) {
  const XLSX = await loadXlsx();
  const worksheet = XLSX.utils.json_to_sheet(rows);
  // Set RTL display for Persian Excel sheets
  if (!worksheet['!views']) {
    (worksheet as any)['!views'] = [{ rightToLeft: true }];
  }
  const workbook = XLSX.utils.book_new();
  workbook.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  XLSX.writeFile(workbook, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

export function downloadSampleContactsTemplate() {
  const rows = [
    {
      'نام و نام خانوادگی': 'محمدرضا کریمی',
      'نام شرکت': 'پخش تجهیزات پزشکی پارس',
      'شماره موبایل': '09121112233',
      'تلفن ثابت': '02166778899',
      'کد مشتری': 'C-301',
      'کد تفضیلی حسابداری': 'TAF-301',
      'شهر': 'تهران',
      'زمینه فعالیت': 'پخش عمده پزشکی',
      'گرید لیست قیمت': 'A',
      'روش پرداخت': 'نقدی، اعتباری، چکی',
      'سقف اعتبار': 400000000,
      'سقف چک': 600000000,
    },
    {
      'نام و نام خانوادگی': 'سارا محمدی',
      'نام شرکت': 'کلینیک زیبایی آریا',
      'شماره موبایل': '09132223344',
      'تلفن ثابت': '03132224455',
      'کد مشتری': 'C-302',
      'کد تفضیلی حسابداری': 'TAF-302',
      'شهر': 'اصفهان',
      'زمینه فعالیت': 'کلینیک پوست و مو',
      'گرید لیست قیمت': 'C',
      'روش پرداخت': 'نقدی، چکی',
      'سقف اعتبار': 0,
      'سقف چک': 200000000,
    },
  ];
  downloadExcelFile('نمونه_ایمپورت_مشتریان_صنعت_پیش.xlsx', 'مشتریان', rows);
}

export function downloadSamplePriceListTemplate(
  mode: 'single_list' | 'multi_grade',
  priceLists: PriceList[]
) {
  if (mode === 'multi_grade') {
    const rows = [
      {
        'کد کالا (SKU)': 'SP-FD-100',
        'کد حسابداری': '101001',
        'عنوان کالا': 'حوله یکبار مصرف فست درای (بسته ۱۰۰ عددی)',
        'دسته‌بندی': 'حوله و منسوجات',
        'واحد': 'بسته',
        'موجودی': 450,
        'قیمت پایه': 38000000,
        ...Object.fromEntries(
          priceLists.map((pl) => [
            `قیمت گرید ${pl.code}`,
            Math.round(38000000 * (1 - (pl.discountPercentFromBase || 0) / 100)),
          ])
        ),
      },
      {
        'کد کالا (SKU)': 'SP-NEW-700',
        'کد حسابداری': '105001',
        'عنوان کالا': 'کلاه یکبار مصرف آکاردئونی (بسته ۱۰۰ عددی)',
        'دسته‌بندی': 'پوشاک یکبار مصرف',
        'واحد': 'بسته',
        'موجودی': 600,
        'قیمت پایه': 6500000,
        ...Object.fromEntries(
          priceLists.map((pl) => [
            `قیمت گرید ${pl.code}`,
            Math.round(6500000 * (1 - (pl.discountPercentFromBase || 0) / 100)),
          ])
        ),
      },
    ];
    downloadExcelFile('نمونه_۵_لیست_قیمت_گرید_A_تا_E.xlsx', 'لیست‌های قیمت', rows);
  } else {
    const rows = [
      {
        'کد کالا (SKU)': 'SP-FD-100',
        'کد حسابداری': '101001',
        'عنوان کالا': 'حوله یکبار مصرف فست درای (بسته ۱۰۰ عددی)',
        'دسته‌بندی': 'حوله و منسوجات',
        'واحد': 'بسته',
        'موجودی': 450,
        'قیمت': 30400000,
      },
      {
        'کد کالا (SKU)': 'SP-NEW-700',
        'کد حسابداری': '105001',
        'عنوان کالا': 'کلاه یکبار مصرف آکاردئونی (بسته ۱۰۰ عددی)',
        'دسته‌بندی': 'پوشاک یکبار مصرف',
        'واحد': 'بسته',
        'موجودی': 600,
        'قیمت': 5200000,
      },
    ];
    downloadExcelFile('نمونه_ایمپورت_لیست_قیمت_تکی.xlsx', 'لیست قیمت', rows);
  }
}

export function exportContactsToExcel(contacts: ContactItem[], priceLists: PriceList[]) {
  const plMap = new Map(priceLists.map((p) => [p.id, p]));
  const rows = contacts.map((c) => {
    const pl = c.priceListId ? plMap.get(c.priceListId) : undefined;
    const payMethods = c.paymentProfile?.allowedMethods?.length
      ? c.paymentProfile.allowedMethods
          .map((m) => (m === 'cash' ? 'نقدی' : m === 'credit' ? 'اعتباری' : 'چکی'))
          .join('، ')
      : 'ثبت نشده';
    return {
      'کد مشتری': c.customerCode || '',
      'نام': c.name,
      'نوع': c.type === 'company' ? 'شرکت' : 'شخص',
      'نام شرکت': c.companyName || '',
      'موبایل': c.mobile || '',
      'تلفن ثابت': c.phone || '',
      'کد تفضیلی حسابداری': c.accountingCode || '',
      'شهر': c.city || '',
      'گرید': c.gradeCode || pl?.code || 'E',
      'لیست قیمت': pl?.name || '',
      'روش‌های پرداخت مجاز': payMethods,
      'سقف اعتبار': c.paymentProfile?.creditLimit || 0,
      'اعتبار مصرف‌شده': c.paymentProfile?.creditUsed || 0,
      'سقف چک': c.paymentProfile?.checkLimit || 0,
      'وضعیت پنل سایت': c.portalAccount?.enabled ? 'فعال' : 'غیرفعال',
      'مسئول': c.owner,
    };
  });
  downloadExcelFile('خروجی_مشتریان_صنعت_پیش.xlsx', 'مشتریان', rows);
}

export function exportPriceListsToExcel(
  items: PriceListItem[],
  priceLists: PriceList[],
  singlePriceList?: PriceList
) {
  const rows = items.map((it) => {
    const base: Record<string, any> = {
      'کد کالا (SKU)': it.sku,
      'کد حسابداری': it.accountingCode || '',
      'عنوان کالا': it.title,
      'دسته‌بندی': it.category,
      'واحد': it.unit,
      'موجودی انبار': it.stockQuantity,
      'قیمت پایه': it.basePrice,
    };
    if (singlePriceList) {
      base[`قیمت (${singlePriceList.name})`] = it.prices[singlePriceList.id] ?? it.basePrice;
    } else {
      for (const pl of priceLists) {
        base[`گرید ${pl.code} (${pl.name})`] = it.prices[pl.id] ?? it.basePrice;
      }
    }
    return base;
  });

  const fileName = singlePriceList
    ? `لیست_قیمت_گرید_${singlePriceList.code}.xlsx`
    : 'ماتریس_۵_لیست_قیمت_صنعت_پیش.xlsx';
  downloadExcelFile(fileName, 'لیست قیمت', rows);
}

export function exportDealsToExcel(deals: Deal[]) {
  const rows = deals.map((d) => ({
    'کد معامله': d.code || '',
    'عنوان معامله': d.title,
    'مشتری': d.customerName,
    'شرکت': d.companyName || '',
    'گرید قیمت': d.gradeCode || '-',
    'روش پرداخت':
      d.paymentMethod === 'credit'
        ? 'اعتباری'
        : d.paymentMethod === 'check'
        ? 'چکی'
        : 'نقدی',
    'مبلغ': d.amount,
    'واحد پول': d.currency,
    'مرحله': d.stageName || d.stageId,
    'کاریز': d.pipelineName || d.pipelineId || '',
    'وضعیت حسابداری': d.accountingSyncStatus === 'synced' ? 'ارسال شده' : 'ارسال نشده',
    'مسئول': d.owner || '',
    'تاریخ ثبت': d.createdAt,
  }));
  downloadExcelFile('خروجی_معاملات_صنعت_پیش.xlsx', 'معاملات', rows);
}

export function exportProformasToExcel(proformas: ProformaItem[]) {
  const rows = proformas.map((p) => ({
    'شماره پیش‌فاکتور': p.proformaSerial,
    'شماره فاکتور نهایی': p.finalInvoiceSerial || '',
    'نام خریدار': p.buyer?.name || '',
    'شرکت خریدار': p.buyer?.companyName || '',
    'موبایل / تلفن': p.buyer?.mobile || p.buyer?.phone || '',
    'تعداد اقلام': (p.items || []).length,
    'شرح اقلام': (p.items || []).map((i) => `${i.title} (${i.quantity})`).join(' | '),
    'جمع کل': p.subtotal,
    'تخفیف': p.discount,
    'مالیات': p.taxAmount,
    'مبلغ قابل پرداخت': p.payableAmount,
    'واحد پول': p.currency === 'TOMAN' ? 'تومان' : 'ریال',
    'وضعیت': p.status,
    'کارشناس مسئول': p.assignedExpert || '',
    'تاریخ صدور': p.issueDateJalali,
    'اعتبار تا': p.validUntilJalali,
  }));
  downloadExcelFile('خروجی_پیش_فاکتورها_صنعت_پیش.xlsx', 'پیش‌فاکتورها', rows);
}

export function exportDailyTasksToExcel(tasks: DailyTaskItem[]) {
  const statusFa: Record<string, string> = {
    todo: 'در انتظار انجام',
    in_progress: 'در حال انجام',
    completed: 'انجام شده',
    blocked: 'متوقف / مانع',
  };
  const priorityFa: Record<string, string> = {
    low: 'کم',
    normal: 'عادی',
    high: 'مهم',
    urgent: 'فوری',
  };
  const rows = tasks.map((t) => ({
    'عنوان وظیفه': t.title,
    'توضیحات': t.description || '',
    'کارمند مسئول': t.assignedToName,
    'ارجاع‌دهنده': t.assignedByName,
    'تاریخ سررسید': t.dueDateJalali,
    'اولویت': priorityFa[t.priority] || t.priority,
    'وضعیت': statusFa[t.status] || t.status,
    'گزارش نتیجه انجام کار': t.completionReport || '',
    'زمان تکمیل': t.completedAt || '',
    'مشتری مرتبط': t.contactName || '',
    'معامله مرتبط': t.dealTitle || '',
  }));
  downloadExcelFile('خروجی_وظایف_روزانه_کارکنان.xlsx', 'وظایف روزانه', rows);
}

export function downloadSampleDealsTemplate() {
  const rows = [
    {
      'عنوان معامله': 'تجهیز خط تولید کاشی یزد',
      'نام مشتری': 'مهندس رضایی',
      'نام شرکت': 'کاشی و سرامیک کویر',
      'مبلغ': 145000000,
      'واحد پول': 'TOMAN',
      'روش پرداخت': 'نقدی',
      'مسئول': '',
    },
  ];
  downloadExcelFile('نمونه_ایمپورت_معاملات_صنعت_پیش.xlsx', 'معاملات', rows);
}

export function downloadSampleDailyTasksTemplate() {
  const rows = [
    {
      'عنوان وظیفه': 'تماس پیگیری پیش‌فاکتورهای باز امروز',
      'توضیحات': 'بررسی تایید پیش‌فاکتور و زمان تسویه مشتریان',
      'کارمند مسئول': '',
      'تاریخ سررسید': '1405/09/17',
      'اولویت': 'high',
    },
  ];
  downloadExcelFile('نمونه_ایمپورت_وظایف_روزانه_کارکنان.xlsx', 'وظایف روزانه', rows);
}

