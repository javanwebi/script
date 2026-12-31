import { useState, useMemo } from 'react';
import {
  Package,
  BarChart3,
  PieChart as PieIcon,
  Table as TableIcon,
  DollarSign,
  TrendingUp,
  Tag
} from 'lucide-react';
import { Deal } from '../../types';
import { toPersianDigits, formatIRR } from '../../utils/persian';

interface ReportProductsViewProps {
  deals: Deal[];
  onSelectProductForDrillDown: (productTitle: string, matchingDeals: Deal[]) => void;
}

export default function ReportProductsView({
  deals,
  onSelectProductForDrillDown,
}: ReportProductsViewProps) {
  const [viewMode, setViewMode] = useState<'table' | 'bar' | 'donut'>('table');
  const [metricMode, setMetricMode] = useState<'amount' | 'quantity'>('amount');

  const PROD_COLORS = ['#E56B1E', '#0284c7', '#8b5cf6', '#f59e0b', '#e11d48', '#2F7D57'];

  const { productStats, totalRevenue, totalQuantity } = useMemo(() => {
    const productMap = new Map<
      string,
      { title: string; unitPrice: number; qty: number; revenue: number; deals: Deal[]; color: string }
    >();

    deals.forEach((d) => {
      if (Array.isArray(d.productList) && d.productList.length > 0) {
        d.productList.forEach((p) => {
          const title = (p.title || 'کالای بدون نام').trim();
          const qty = Number(p.quantity) || 1;
          const unitPrice = Number(p.price) || 0;
          const lineRev = Number(p.finalPrice) || unitPrice * qty;
          const existing = productMap.get(title);
          if (existing) {
            existing.qty += qty;
            existing.revenue += lineRev;
            if (!existing.deals.some((ed) => ed.id === d.id)) existing.deals.push(d);
          } else {
            productMap.set(title, {
              title,
              unitPrice,
              qty,
              revenue: lineRev,
              deals: [d],
              color: PROD_COLORS[productMap.size % PROD_COLORS.length],
            });
          }
        });
      } else if (d.amount > 0) {
        const title = (typeof d.products === 'string' && d.products.trim()) || d.title || 'اقلام معامله';
        const existing = productMap.get(title);
        if (existing) {
          existing.qty += 1;
          existing.revenue += Number(d.amount) || 0;
          existing.deals.push(d);
        } else {
          productMap.set(title, {
            title,
            unitPrice: Number(d.amount) || 0,
            qty: 1,
            revenue: Number(d.amount) || 0,
            deals: [d],
            color: PROD_COLORS[productMap.size % PROD_COLORS.length],
          });
        }
      }
    });

    const stats = Array.from(productMap.values()).sort((a, b) => b.revenue - a.revenue);
    const sumRev = stats.reduce((sum, p) => sum + p.revenue, 0);
    const sumQty = stats.reduce((sum, p) => sum + p.qty, 0);

    const statsWithShares = stats.map((s) => ({
      ...s,
      revenueShare: sumRev > 0 ? Math.round((s.revenue / sumRev) * 100) : 0,
      qtyShare: sumQty > 0 ? Math.round((s.qty / sumQty) * 100) : 0,
    }));

    return {
      productStats: statsWithShares,
      totalRevenue: sumRev,
      totalQuantity: sumQty,
    };
  }, [deals]);

  const maxVal = useMemo(() => {
    if (metricMode === 'amount') {
      return Math.max(...productStats.map((p) => p.revenue), 1);
    }
    return Math.max(...productStats.map((p) => p.qty), 1);
  }, [productStats, metricMode]);

  return (
    <div className="bg-white rounded-2xl border border-crm-g200 shadow-2xs p-5 sm:p-6 space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-crm-g100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-crm-brand-soft text-[#E56B1E] flex items-center justify-center">
              <Package className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-crm-g900 text-sm">
                گزارش فروش محصولات و خدمات (Products & Revenue)
              </h3>
              <p className="text-xs text-crm-g500 mt-0.5">
                شناسایی محبوب‌ترین و سودآورترین اقلام کالا و خدمات در کاریزهای دیدار
              </p>
            </div>
          </div>
        </div>

        {/* Toggles */}
        <div className="flex items-center gap-2">
          <div className="bg-crm-g100 p-0.5 rounded-lg flex items-center text-xs font-bold text-crm-g600">
            <button
              type="button"
              onClick={() => setMetricMode('amount')}
              className={`px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                metricMode === 'amount'
                  ? 'bg-white text-crm-g900 shadow-2xs font-bold'
                  : 'hover:text-crm-g900'
              }`}
            >
              درآمد (IRR)
            </button>
            <button
              type="button"
              onClick={() => setMetricMode('quantity')}
              className={`px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                metricMode === 'quantity'
                  ? 'bg-white text-crm-g900 shadow-2xs font-bold'
                  : 'hover:text-crm-g900'
              }`}
            >
              تعداد فروش
            </button>
          </div>

          <div className="bg-crm-g100 p-0.5 rounded-lg flex items-center text-xs text-crm-g600">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`p-1.5 rounded-md transition-all cursor-pointer ${
                viewMode === 'table' ? 'bg-white text-[#E56B1E] shadow-2xs' : 'hover:text-crm-g900'
              }`}
              title="جدول داده‌ها"
            >
              <TableIcon className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('bar')}
              className={`p-1.5 rounded-md transition-all cursor-pointer ${
                viewMode === 'bar' ? 'bg-white text-[#E56B1E] shadow-2xs' : 'hover:text-crm-g900'
              }`}
              title="نمودار ستونی"
            >
              <BarChart3 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('donut')}
              className={`p-1.5 rounded-md transition-all cursor-pointer ${
                viewMode === 'donut' ? 'bg-white text-[#E56B1E] shadow-2xs' : 'hover:text-crm-g900'
              }`}
              title="نمودار دونات"
            >
              <PieIcon className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-crm-success-soft/50 border border-crm-success-soft/70 p-3.5 rounded-xl space-y-1">
          <span className="text-[11px] text-crm-g500">مجموع گردش مالی محصولات</span>
          <div className="text-base font-black text-crm-success font-mono">
            {toPersianDigits(formatIRR(totalRevenue))}
          </div>
        </div>
        <div className="bg-crm-g50 border border-crm-g200 p-3.5 rounded-xl space-y-1">
          <span className="text-[11px] text-crm-g500">کل اقلام فروخته شده</span>
          <div className="text-base font-black text-crm-g900 font-mono">
            {toPersianDigits(totalQuantity)} واحد
          </div>
        </div>
        <div className="bg-crm-brand-soft/50 border border-crm-brand-line/70 p-3.5 rounded-xl space-y-1">
          <span className="text-[11px] text-crm-g500">پرفروش‌ترین محصول</span>
          <div className="text-sm font-bold text-[#E56B1E] truncate">
            {productStats[0]?.title}
          </div>
        </div>
      </div>

      {/* 1. Table View */}
      {viewMode === 'table' && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead>
              <tr className="border-b border-crm-g200 text-crm-g500 font-bold bg-crm-g50/80">
                <th className="p-3">نام محصول یا خدمت</th>
                <th className="p-3">قیمت واحد (IRR)</th>
                <th className="p-3">تعداد فروخته شده</th>
                <th className="p-3">مجموع درآمد حاصله (IRR)</th>
                <th className="p-3">سهم از درآمد کل</th>
                <th className="p-3">اقدام</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-crm-g100">
              {productStats.map((prod) => (
                <tr key={prod.title} className="hover:bg-crm-g50 transition-colors">
                  <td className="p-3 font-bold text-crm-g900 flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: prod.color }}
                    />
                    <span>{prod.title}</span>
                  </td>
                  <td className="p-3 font-mono text-crm-g700">{toPersianDigits(formatIRR(prod.unitPrice))}</td>
                  <td className="p-3 font-mono font-bold text-crm-g900">{toPersianDigits(prod.qty)} واحد</td>
                  <td className="p-3 font-mono font-bold text-crm-success">
                    {toPersianDigits(formatIRR(prod.revenue))}
                  </td>
                  <td className="p-3">
                    <div className="flex items-center gap-2">
                      <div className="w-16 bg-crm-g200 h-2 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(5, prod.revenueShare)}%`,
                            backgroundColor: prod.color,
                          }}
                        />
                      </div>
                      <span className="font-mono text-[11px] text-crm-g600">
                        %{toPersianDigits(prod.revenueShare)}
                      </span>
                    </div>
                  </td>
                  <td className="p-3">
                    <button
                      type="button"
                      onClick={() => onSelectProductForDrillDown(prod.title, prod.deals)}
                      className="px-2.5 py-1 rounded bg-crm-brand-soft hover:bg-[#E56B1E] text-[#E56B1E] hover:text-white border border-crm-brand-line text-[11px] font-bold transition-colors cursor-pointer"
                    >
                      معاملات شامل این کالا
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 2. Bar Chart View */}
      {viewMode === 'bar' && (
        <div className="space-y-4 py-2">
          {productStats.map((prod) => {
            const currentVal = metricMode === 'amount' ? prod.revenue : prod.qty;
            const barWidth = maxVal > 0 ? Math.max(8, Math.round((currentVal / maxVal) * 100)) : 10;

            return (
              <div
                key={prod.title}
                onClick={() => onSelectProductForDrillDown(prod.title, prod.deals)}
                className="space-y-1.5 p-2 rounded-xl hover:bg-crm-g50 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-3 h-3 rounded-xs"
                      style={{ backgroundColor: prod.color }}
                    />
                    <span className="font-bold text-crm-g800">{prod.title}</span>
                  </div>
                  <div className="flex items-center gap-3 font-mono">
                    <span className="text-crm-g500 text-[11px]">
                      {toPersianDigits(prod.qty)} واحد
                    </span>
                    <span className="font-bold text-crm-g900">
                      {toPersianDigits(formatIRR(prod.revenue))}
                    </span>
                    <span className="bg-crm-brand-soft text-[#E56B1E] font-bold px-1.5 py-0.5 rounded text-[10px]">
                      %{toPersianDigits(prod.revenueShare)}
                    </span>
                  </div>
                </div>

                <div className="w-full bg-crm-g100 h-2.5 rounded-full overflow-hidden flex">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${barWidth}%`,
                      backgroundColor: prod.color,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 3. Donut View */}
      {viewMode === 'donut' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center py-3">
          <div className="flex flex-col items-center justify-center p-4">
            <div className="relative w-48 h-48 rounded-full border-8 border-crm-g100 flex items-center justify-center shadow-inner">
              <div
                className="absolute inset-0 rounded-full"
                style={{
                  background: `conic-gradient(
                    ${productStats[0]?.color} 0% ${productStats[0]?.revenueShare}%,
                    ${productStats[1]?.color} ${productStats[0]?.revenueShare}% ${productStats[0]?.revenueShare + productStats[1]?.revenueShare}%,
                    ${productStats[2]?.color} ${productStats[0]?.revenueShare + productStats[1]?.revenueShare}% ${productStats[0]?.revenueShare + productStats[1]?.revenueShare + productStats[2]?.revenueShare}%,
                    ${productStats[3]?.color} ${productStats[0]?.revenueShare + productStats[1]?.revenueShare + productStats[2]?.revenueShare}% 100%
                  )`,
                  mask: 'radial-gradient(transparent 58%, black 60%)',
                  WebkitMask: 'radial-gradient(transparent 58%, black 60%)',
                }}
              />
              <div className="text-center z-10 space-y-0.5">
                <span className="text-[10px] text-crm-g400 block">فروش کل محصولات</span>
                <span className="text-xs font-black text-crm-g800 font-mono block">
                  {toPersianDigits(formatIRR(totalRevenue))}
                </span>
                <span className="text-[10px] text-crm-g500 block">
                  {toPersianDigits(totalQuantity)} واحد
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            {productStats.map((item) => (
              <div
                key={item.title}
                onClick={() => onSelectProductForDrillDown(item.title, item.deals)}
                className="p-3 bg-crm-g50 hover:bg-crm-g100 rounded-xl border border-crm-g200/80 transition-all cursor-pointer flex items-center justify-between"
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-3.5 h-3.5 rounded-md shrink-0"
                    style={{ backgroundColor: item.color }}
                  />
                  <div>
                    <span className="font-bold text-crm-g900 text-xs block">
                      {item.title}
                    </span>
                    <span className="text-[10px] text-crm-g400 font-mono">
                      {toPersianDigits(item.qty)} فروش
                    </span>
                  </div>
                </div>

                <div className="text-left font-mono">
                  <span className="font-black text-crm-g900 text-xs block">
                    {toPersianDigits(formatIRR(item.revenue))}
                  </span>
                  <span className="text-[10px] text-[#E56B1E] font-bold">
                    %{toPersianDigits(metricMode === 'amount' ? item.revenueShare : item.qtyShare)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
