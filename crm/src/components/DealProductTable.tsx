import React, { useState, useRef, useEffect } from 'react';
import { GripVertical, X, Plus, Trash2, Search, ChevronDown, Tag } from 'lucide-react';
import { toPersianDigits, formatCurrency } from '../utils/persian';
import { PriceList, PriceListItem } from '../types';

export interface ProductTableRow {
  id: string;
  title: string;
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  discount: number;
  discountType: 'amount' | 'percent';
  tax: number; // percentage, default 10%
  finalPrice: number;
  sku?: string;
}

export const PRODUCT_CATALOG_ITEMS: {
  title: string;
  code: string;
  price: number;
  unit: string;
  description: string;
}[] = [];

export function calculateRowFinalPrice(row: ProductTableRow): number {
  const qty = Number(row.quantity) || 0;
  const unitP = Number(row.unitPrice) || 0;
  const base = qty * unitP;

  const disc = Number(row.discount) || 0;
  const discountVal =
    row.discountType === 'percent'
      ? (base * disc) / 100
      : disc;

  const taxable = Math.max(0, base - discountVal);
  const taxPercent = Number(row.tax) || 0;
  const taxVal = (taxable * taxPercent) / 100;

  return Math.round(taxable + taxVal);
}

interface DealProductTableProps {
  rows: ProductTableRow[];
  onChangeRows: (rows: ProductTableRow[]) => void;
  overallDiscount: number;
  onChangeOverallDiscount: (val: number) => void;
  currency?: string;
  catalogItems?: PriceListItem[];
  activePriceList?: PriceList;
}

export default function DealProductTable({
  rows,
  onChangeRows,
  overallDiscount,
  onChangeOverallDiscount,
  currency,
  catalogItems = [],
  activePriceList,
}: DealProductTableProps) {
  const [activeSearchRowId, setActiveSearchRowId] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setActiveSearchRowId(null);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const normalizedCatalog = React.useMemo(() => {
    if (catalogItems && catalogItems.length > 0) {
      return catalogItems.map((it) => {
        const gradePrice =
          activePriceList && it.prices?.[activePriceList.id] !== undefined
            ? it.prices[activePriceList.id]
            : it.basePrice;
        return {
          title: it.title,
          code: it.sku,
          price: gradePrice,
          basePrice: it.basePrice,
          unit: it.unit || 'عدد',
          description: it.category || '',
          stockQuantity: it.stockQuantity,
        };
      });
    }
    return PRODUCT_CATALOG_ITEMS.map((it) => ({
      ...it,
      basePrice: it.price,
      stockQuantity: undefined as number | undefined,
    }));
  }, [catalogItems, activePriceList]);

  const handleUpdateRow = (id: string, updates: Partial<ProductTableRow>) => {
    const nextRows = rows.map((row) => {
      if (row.id !== id) return row;
      const updatedRow = { ...row, ...updates };
      updatedRow.finalPrice = calculateRowFinalPrice(updatedRow);
      return updatedRow;
    });
    onChangeRows(nextRows);
  };

  const handleSelectCatalogItem = (
    rowId: string,
    item: (typeof normalizedCatalog)[number]
  ) => {
    handleUpdateRow(rowId, {
      title: item.title,
      sku: item.code,
      unitPrice: item.price,
      unit: item.unit,
      description: item.description || '',
    });
    setActiveSearchRowId(null);
  };

  const handleAddRow = () => {
    const newRow: ProductTableRow = {
      id: `row-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      title: '',
      description: '',
      quantity: 1,
      unit: 'عدد',
      unitPrice: 0,
      discount: 0,
      discountType: 'amount',
      tax: 10,
      finalPrice: 0,
    };
    newRow.finalPrice = calculateRowFinalPrice(newRow);
    onChangeRows([...rows, newRow]);
  };

  const handleDeleteRow = (id: string) => {
    if (rows.length <= 1) {
      // Keep at least one empty row
      const resetRow: ProductTableRow = {
        id: `row-${Date.now()}`,
        title: '',
        description: '',
        quantity: 1,
        unit: 'عدد',
        unitPrice: 0,
        discount: 0,
        discountType: 'amount',
        tax: 10,
        finalPrice: 0,
      };
      onChangeRows([resetRow]);
      return;
    }
    onChangeRows(rows.filter((r) => r.id !== id));
  };

  const handleClearAll = () => {
    const resetRow: ProductTableRow = {
      id: `row-${Date.now()}`,
      title: '',
      description: '',
      quantity: 1,
      unit: 'عدد',
      unitPrice: 0,
      discount: 0,
      discountType: 'amount',
      tax: 10,
      finalPrice: 0,
    };
    onChangeRows([resetRow]);
    onChangeOverallDiscount(0);
  };

  // Summary calculations
  const totalQuantity = rows.reduce((sum, r) => sum + (Number(r.quantity) || 0), 0);
  const totalProductDiscount = rows.reduce((sum, r) => {
    const base = (Number(r.quantity) || 0) * (Number(r.unitPrice) || 0);
    const disc =
      r.discountType === 'percent'
        ? (base * (Number(r.discount) || 0)) / 100
        : Number(r.discount) || 0;
    return sum + disc;
  }, 0);

  const subtotalBeforeOverallDiscount = rows.reduce((sum, r) => sum + r.finalPrice, 0);
  const finalTotal = Math.max(0, subtotalBeforeOverallDiscount - (Number(overallDiscount) || 0));

  return (
    <div className="space-y-4 text-xs font-sans select-none" dir="rtl">
      {activePriceList && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-crm-brand-soft/70 border border-crm-brand-line rounded-lg px-3.5 py-2 text-xs">
          <div className="flex items-center gap-2 text-crm-brand-hover">
            <Tag className="w-3.5 h-3.5 text-crm-brand-hover" />
            <span>قیمت‌گذاری خودکار محصولات بر اساس:</span>
            <strong className="font-bold">
              گرید {activePriceList.code} — {activePriceList.name}
            </strong>
          </div>
          <span className="text-[11px] text-crm-brand-hover font-mono">
            {toPersianDigits(normalizedCatalog.length)} کالا در کاتالوگ
          </span>
        </div>
      )}

      {/* Product Table Container matching Image 2 */}
      <div className="border border-crm-g200 rounded-lg overflow-x-auto bg-white shadow-2xs">
        <table className="w-full text-right border-collapse min-w-[760px]">
          <thead>
            <tr className="bg-[#F6F6F7] border-b border-crm-g200 text-crm-g700 text-[11px] font-bold">
              <th className="py-2.5 px-2 text-center w-12 border-l border-crm-g200">ردیف</th>
              <th className="py-2.5 px-3 min-w-[180px] border-l border-crm-g200">عنوان</th>
              <th className="py-2.5 px-3 min-w-[130px] border-l border-crm-g200">توضیحات</th>
              <th className="py-2.5 px-2 w-28 border-l border-crm-g200 text-center">مقدار</th>
              <th className="py-2.5 px-2 min-w-[110px] border-l border-crm-g200 text-center">مبلغ واحد</th>
              <th className="py-2.5 px-2 min-w-[130px] border-l border-crm-g200 text-center">تخفیف</th>
              <th className="py-2.5 px-2 w-24 border-l border-crm-g200 text-center">عوارض و مالیات</th>
              <th className="py-2.5 px-3 min-w-[110px] border-l border-crm-g200 text-center">مبلغ نهایی</th>
              <th className="py-2.5 px-2 w-10 text-center"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-crm-g100 text-xs">
            {rows.map((row, index) => {
              const isSearchOpen = activeSearchRowId === row.id;

              return (
                <tr key={row.id} className="hover:bg-crm-g50/70 transition-colors">
                  {/* ردیف (Image 2: drag handle + index) */}
                  <td className="py-2 px-1 text-center border-l border-crm-g200 text-crm-g400">
                    <div className="flex items-center justify-center gap-1 font-mono text-crm-g600">
                      <GripVertical className="w-3.5 h-3.5 text-crm-g300" />
                      <span>{toPersianDigits(index + 1)}</span>
                    </div>
                  </td>

                  {/* عنوان (Image 2: search product with dropdown) */}
                  <td className="py-2 px-2 border-l border-crm-g200 relative">
                    <div className="relative">
                      <input
                        type="text"
                        value={row.title}
                        onChange={(e) => handleUpdateRow(row.id, { title: e.target.value })}
                        onFocus={() => setActiveSearchRowId(row.id)}
                        placeholder="جستجو محصول با نام یا SKU"
                        className="w-full p-1.5 bg-white border border-crm-g300 rounded focus:border-crm-brand-hover focus:outline-none text-xs"
                      />

                      {/* Dropdown Suggestions */}
                      {isSearchOpen && (
                        <div
                          ref={dropdownRef}
                          className="absolute right-0 top-full mt-1 w-80 bg-white border border-crm-g200 rounded-md shadow-xl z-50 max-h-60 overflow-y-auto divide-y divide-crm-g100"
                        >
                          <div className="p-2 bg-crm-g50 text-[10px] text-crm-g600 font-bold flex items-center justify-between">
                            <span>
                              کاتالوگ محصولات{' '}
                              {activePriceList ? `(گرید ${activePriceList.code})` : ''}
                            </span>
                            <span className="text-crm-g400">کلیک برای انتخاب</span>
                          </div>
                          {normalizedCatalog
                            .filter(
                              (it) =>
                                !row.title ||
                                it.title.toLowerCase().includes(row.title.toLowerCase()) ||
                                it.code.toLowerCase().includes(row.title.toLowerCase())
                            )
                            .map((item) => (
                              <div
                                key={item.code}
                                onClick={() => handleSelectCatalogItem(row.id, item)}
                                className="p-2.5 hover:bg-crm-brand-soft cursor-pointer transition-colors text-right"
                              >
                                <div className="font-bold text-crm-g800 text-[11px] flex items-center justify-between gap-2">
                                  <span className="truncate">{item.title}</span>
                                  <span className="font-mono text-[10px] text-crm-g400 shrink-0">
                                    {item.code}
                                  </span>
                                </div>
                                <div className="text-[10px] text-crm-g500 flex items-center justify-between mt-1">
                                  <span>
                                    واحد: {item.unit}
                                    {item.stockQuantity !== undefined
                                      ? ` | موجودی: ${toPersianDigits(item.stockQuantity)}`
                                      : ''}
                                  </span>
                                  <span className="text-crm-brand-hover font-bold font-mono tabular-nums">
                                    {toPersianDigits(formatCurrency(item.price, currency))}
                                  </span>
                                </div>
                              </div>
                            ))}
                        </div>
                      )}
                    </div>
                  </td>

                  {/* توضیحات */}
                  <td className="py-2 px-2 border-l border-crm-g200">
                    <input
                      type="text"
                      value={row.description}
                      onChange={(e) => handleUpdateRow(row.id, { description: e.target.value })}
                      placeholder="توضیحات اختیاری..."
                      className="w-full p-1.5 bg-white border border-crm-g200 rounded focus:border-crm-brand-hover focus:outline-none text-xs text-crm-g700"
                    />
                  </td>

                  {/* مقدار + واحد (Image 2: '۱ عدد') */}
                  <td className="py-2 px-2 border-l border-crm-g200">
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min="1"
                        value={row.quantity}
                        onChange={(e) =>
                          handleUpdateRow(row.id, { quantity: Math.max(1, Number(e.target.value) || 1) })
                        }
                        className="w-12 p-1.5 text-center font-mono border border-crm-g300 rounded focus:border-crm-brand-hover focus:outline-none text-xs"
                      />
                      <select
                        value={row.unit}
                        onChange={(e) => handleUpdateRow(row.id, { unit: e.target.value })}
                        className="p-1.5 bg-white border border-crm-g300 rounded text-[11px] text-crm-g700 focus:outline-none cursor-pointer"
                      >
                        <option value="عدد">عدد</option>
                        <option value="بسته">بسته</option>
                        <option value="کارتن">کارتن</option>
                        <option value="متر">متر</option>
                        <option value="سرویس">سرویس</option>
                        <option value="دستگاه">دستگاه</option>
                      </select>
                    </div>
                  </td>

                  {/* مبلغ واحد (Image 2: '۰') */}
                  <td className="py-2 px-2 border-l border-crm-g200">
                    <input
                      type="number"
                      min="0"
                      value={row.unitPrice === 0 ? '' : row.unitPrice}
                      onChange={(e) =>
                        handleUpdateRow(row.id, {
                          unitPrice: e.target.value === '' ? 0 : Number(e.target.value),
                        })
                      }
                      placeholder="۰"
                      className="w-full p-1.5 text-left font-mono border border-crm-g300 rounded focus:border-crm-brand-hover focus:outline-none text-xs"
                      dir="ltr"
                    />
                  </td>

                  {/* تخفیف (Image 2: 'مبلغ ۰ IRR') */}
                  <td className="py-2 px-2 border-l border-crm-g200">
                    <div className="flex items-center gap-1">
                      <select
                        value={row.discountType}
                        onChange={(e) =>
                          handleUpdateRow(row.id, {
                            discountType: e.target.value as 'amount' | 'percent',
                          })
                        }
                        className="p-1 bg-crm-g100 border border-crm-g300 rounded text-[10px] text-crm-g700 cursor-pointer"
                      >
                        <option value="amount">مبلغ</option>
                        <option value="percent">درصد</option>
                      </select>
                      <input
                        type="number"
                        min="0"
                        value={row.discount === 0 ? '' : row.discount}
                        onChange={(e) =>
                          handleUpdateRow(row.id, {
                            discount: e.target.value === '' ? 0 : Number(e.target.value),
                          })
                        }
                        placeholder="۰"
                        className="w-16 p-1 text-left font-mono border border-crm-g300 rounded focus:border-crm-brand-hover focus:outline-none text-xs"
                        dir="ltr"
                      />
                      <span className="text-[10px] text-crm-g400 font-mono">
                        {row.discountType === 'amount' ? 'IRR' : '%'}
                      </span>
                    </div>
                  </td>

                  {/* عوارض و مالیات (Image 2: '۱۰ %') */}
                  <td className="py-2 px-2 border-l border-crm-g200 text-center">
                    <div className="flex items-center justify-center gap-1">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={row.tax}
                        onChange={(e) =>
                          handleUpdateRow(row.id, { tax: Number(e.target.value) || 0 })
                        }
                        className="w-12 p-1.5 text-center font-mono border border-crm-g300 rounded focus:border-crm-brand-hover focus:outline-none text-xs"
                        dir="ltr"
                      />
                      <span className="text-crm-g500 font-mono text-[11px]">%</span>
                    </div>
                  </td>

                  {/* مبلغ نهایی (Image 2: 'IRR ۰') */}
                  <td className="py-2 px-2 border-l border-crm-g200 text-center">
                    <span className="font-bold text-crm-g800 font-mono text-xs">
                      {toPersianDigits(formatCurrency(row.finalPrice, currency))}
                    </span>
                  </td>

                  {/* دکمه حذف سطر (Image 2: red X) */}
                  <td className="py-2 px-1 text-center">
                    <button
                      type="button"
                      onClick={() => handleDeleteRow(row.id)}
                      className="text-crm-danger hover:text-crm-danger hover:bg-crm-danger-soft p-1 rounded transition-colors cursor-pointer"
                      title="حذف این ردیف"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Buttons below table (Image 2: right-aligned) */}
      <div className="flex items-center justify-end gap-2.5 pt-1">
        <button
          type="button"
          onClick={handleAddRow}
          className="flex items-center gap-1 px-4 py-1.5 bg-white border border-crm-g300 hover:border-crm-g400 text-crm-g700 rounded-md text-xs font-medium transition-colors cursor-pointer"
        >
          <span>افزودن ردیف محصول</span>
        </button>

        <button
          type="button"
          onClick={handleClearAll}
          className="flex items-center gap-1 px-4 py-1.5 bg-white border border-crm-g300 hover:border-crm-g400 text-crm-g700 rounded-md text-xs font-medium transition-colors cursor-pointer"
        >
          <span>پاک کردن همه محصولات</span>
        </button>
      </div>

      {/* Calculation Summary Section (Image 2: left-aligned at bottom of table area) */}
      <div className="pt-6 flex flex-col items-start space-y-2 text-xs text-crm-g700">
        <div className="flex items-center justify-between w-64">
          <span className="text-crm-g600">مجموع تعداد محصولات</span>
          <span className="font-mono text-xs text-crm-g900">
            {toPersianDigits(totalQuantity)}
          </span>
        </div>

        <div className="flex items-center justify-between w-64">
          <span className="text-crm-g600">مجموع تخفیف محصولات</span>
          <span className="font-mono text-xs text-crm-g900">
            {toPersianDigits(formatCurrency(totalProductDiscount, currency))}
          </span>
        </div>

        <div className="flex items-center justify-between w-64">
          <span className="text-crm-g600">تخفیف کلی</span>
          <div className="flex items-center gap-1">
            <input
              type="number"
              min="0"
              value={overallDiscount === 0 ? '' : overallDiscount}
              onChange={(e) =>
                onChangeOverallDiscount(e.target.value === '' ? 0 : Number(e.target.value))
              }
              placeholder=""
              className="w-28 p-1 border border-crm-g300 rounded text-left font-mono text-xs focus:border-crm-brand-hover focus:outline-none"
              dir="ltr"
            />
          </div>
        </div>

        <div className="flex items-center justify-between w-64 pt-2">
          <span className="text-crm-g900">جمع مبلغ</span>
          <span className="font-mono text-xs text-crm-g900">
            {toPersianDigits(formatCurrency(finalTotal, currency))}
          </span>
        </div>
      </div>
    </div>
  );
}
