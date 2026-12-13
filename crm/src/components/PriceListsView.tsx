import { SepidarResourcesPreviewPanel } from './SepidarResourcesPreviewPanel';
import { useState, useEffect } from 'react';
import { Search } from 'lucide-react';
import type { ContactItem, PriceList, PriceListItem, SepidarAuthorityStatus, SepidarProduct } from '../types';
import { crmApi } from '../services/crmApi';

interface PriceListsViewProps {
  priceLists: PriceList[];
  items: PriceListItem[];
  contacts: ContactItem[];
  onRefreshBootstrap: () => Promise<void>;
  onOpenIntegrations: () => void;
  onShowToast: (msg: string, type?: 'success' | 'error') => void;
  sepidarAuthority: SepidarAuthorityStatus;
}

export default function PriceListsView({sepidarAuthority,onOpenIntegrations}: PriceListsViewProps) {
  const [searchQuery,setSearchQuery] = useState('');
  const [sepidarProducts,setSepidarProducts] = useState<SepidarProduct[]>([]);
  const [sepidarLoading,setSepidarLoading] = useState(false);
  const [sepidarError,setSepidarError] = useState('');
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
        <SepidarResourcesPreviewPanel kinds={['products','prices']} />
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

}
