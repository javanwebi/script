import { useState, useCallback, useEffect } from 'react';
import {
  Truck, Box, Package, AlertTriangle, RefreshCw, Plus, Search, Filter,
  Edit, Save, X, Clock, CheckCircle2, AlertCircle, Move, Wallet,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { cn } from '@/utils/cn';
import { crmApi } from '@/services/crmApi';

type SupplyRequest = {
  id: string;
  reservation_code: string;
  order_id?: string;
  sku: string;
  title?: string;
  quantity_reserved: number;
  status: string;
  reserved_by_name?: string;
  reserved_at?: string;
};

type OrderSummary = {
  id: string;
  orderNumber: string;
  customerName: string;
  financial_status: string;
  supply_status: string;
  shipping_status: string;
  created_at?: string;
};

type StockSummaryItem = {
  sku: string;
  location_id?: string;
  physical_stock: number;
  active_reservations: number;
  sellable_stock: number;
};

type ApiListResponse = { ok: boolean; data: unknown[] };

const SUPPLY_STATUSES: Record<string, { label: string; color: 'default' | 'destructive' | 'secondary' | 'outline' }> = {
  needs_check: { label: 'بررسی نشده', color: 'default' },
  available: { label: 'موجود', color: 'default' },
  reserved: { label: 'رزرو شده', color: 'secondary' },
  shortage: { label: 'کسری', color: 'destructive' },
  needs_procurement: { label: 'نیازمند تأمین', color: 'outline' },
  procuring: { label: 'در حال تهیه', color: 'default' },
  ready_for_delivery: { label: 'آماده تحویل', color: 'default' },
  out_of_stock: { label: 'تمام شده', color: 'destructive' },
};

interface SupplyViewProps {
  bootstrap: { supplyRequests?: any[]; orders?: any[] } | null;
  session: { effective?: { roleCodes?: string[] } };
  onRefresh: () => void;
  onNavigate: (mod: string) => void;
}

const statusVariants: Record<string, 'default' | 'destructive' | 'secondary' | 'outline'> = {
  needs_check: 'default',
  available: 'default',
  reserved: 'secondary',
  shortage: 'destructive',
  needs_procurement: 'outline',
  procuring: 'default',
  ready_for_delivery: 'default',
  out_of_stock: 'destructive',
};

export function SupplyView({ bootstrap, session, onRefresh, onNavigate }: SupplyViewProps) {
  const [supplyRequests, setSupplyRequests] = useState<SupplyRequest[]>([]);
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [stockSummary, setStockSummary] = useState<StockSummaryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [skuSearch, setSkuSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  // Form states
  const [newCode, setNewCode] = useState('');
  const [newSku, setNewSku] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newQty, setNewQty] = useState('');
  const [newOrderId, setNewOrderId] = useState('');

  const fetchSupply = useCallback(async () => {
    setLoading(true);
    try {
      const [supRes, ordRes, stockRes] = await Promise.all([
        crmApi.getInventoryReservations(),
        fetch('/api/crm/orders').then(r => r.json() as Promise<OrderSummary[]>),
        crmApi.getStockSummary(),
      ]);
      setSupplyRequests((supRes.data || []) as SupplyRequest[]);
      setOrders(Array.isArray(ordRes) ? ordRes : (ordRes as OrderSummary[] | undefined) || []);
      setStockSummary((stockRes.data || []) as StockSummaryItem[]);
    } catch (err: any) {
      // Fall back to bootstrap data if API not available
      setSupplyRequests((bootstrap?.supplyRequests || []) as SupplyRequest[]);
      setOrders((bootstrap?.orders || []) as OrderSummary[]);
      setStockSummary([]);
    } finally {
      setLoading(false);
    }
  }, [bootstrap]);

  useEffect(() => {
    fetchSupply();
  }, [fetchSupply]);

  const filteredSupply = supplyRequests.filter(s => {
    const matchesSku = !skuSearch || String(s.sku || '').toLowerCase().includes(skuSearch.toLowerCase());
    const matchesStatus = statusFilter === 'all' || s.status === statusFilter;
    return matchesSku && matchesStatus;
  });

  const statusBadge = (status: string) => {
    const info = SUPPLY_STATUSES[status];
    const variant = statusVariants[status] || 'default';
    return <Badge variant={variant}>{info?.label || status}</Badge>;
  };

  const handleCreateSupply = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number(newQty);
    if (!newCode || !newSku || !Number.isFinite(qty) || qty <= 0) return;
    setCreating(true);
    try {
      await crmApi.createInventoryReservation({
        reservation_code: newCode,
        sku: newSku,
        title: newTitle || newSku,
        quantity_reserved: qty,
        order_id: newOrderId || undefined,
        status: 'active',
      });
      setNewCode(''); setNewSku(''); setNewTitle(''); setNewQty(''); setNewOrderId('');
      await fetchSupply();
      onRefresh();
    } catch (err: any) {
      alert(err?.message || 'خطا در ایجاد رزرو انبار');
    } finally {
      setCreating(false);
    }
  };

  const handleUpdateStatus = async (id: string, newStatus: string) => {
    try {
      await crmApi.updateInventoryReservation(id, { status: newStatus });
      await fetchSupply();
      onRefresh();
    } catch (err: any) {
      alert(err?.message || 'خطا در به‌روزرسانی وضعیت');
    }
  };

  const handleRelease = async (id: string) => {
    if (!window.confirm('آیا از آزادسازی این رزرو مطمئن هستید؟')) return;
    try {
      await crmApi.updateInventoryReservation(id, { status: 'released' });
      await fetchSupply();
      onRefresh();
    } catch (err: any) {
      alert(err?.message || 'خطا در آزادسازی رزرو');
    }
  };

  return (
    <div className="flex-1 overflow-auto p-4 rtl">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-[#55565A]">تأمین و انبار</h1>
          <p className="text-sm text-[#55565A]/70">مدیریت موجودی، رزرو و عملیات انبار</p>
        </div>
        <div className="flex gap-2">
          <Button onClick={fetchSupply} disabled={loading} size="sm">
            {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} بروزرسانی
          </Button>
          <Button variant="outline" onClick={() => onNavigate('orders')} size="sm">
            <Box className="w-4 h-4 mr-1" /> مشاهده سفارش‌ها
          </Button>
        </div>
      </div>

      {/* Stock Summary KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        {stockSummary.map((item) => (
          <Card key={`${item.sku}-${item.location_id || 'main'}`}>
            <CardHeader>
              <CardTitle className="text-sm font-mono">{item.sku}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-[#55565A]/60">موجودی فیزیکی:</span>
                <span className="font-medium text-slate-900">{item.physical_stock}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-[#55565A]/60">رزرو فعال:</span>
                <span className="font-medium text-amber-600">{item.active_reservations}</span>
              </div>
              <div className="flex justify-between text-sm font-bold">
                <span className="text-[#55565A]/60">قابل فروش:</span>
                <span className={cn('text-lg', item.sellable_stock <= 0 ? 'text-destructive' : 'text-emerald-600')}>
                  {item.sellable_stock}
                </span>
              </div>
            </CardContent>
          </Card>
        ))}
        {stockSummary.length === 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">خلاصه موجودی</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-[#55565A]/60">هیچ موجودی‌ای برای نمایش وجود ندارد</p>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Quick Create Reservation */}
      <Card>
        <CardHeader>
          <CardTitle>رزرو سریع موجودی برای سفارش</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreateSupply} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4 items-end">
            <div className="col-span-1 sm:col-span-2 lg:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">کد رزرو</label>
              <Input value={newCode} onChange={(e) => setNewCode(e.target.value)} placeholder="مثلاً RES-0001" />
            </div>
            <div className="col-span-1 sm:col-span-2 lg:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">کد کالا (SKU)</label>
              <Input value={newSku} onChange={(e) => setNewSku(e.target.value)} placeholder="کد کالا..." />
            </div>
            <div className="col-span-1 sm:col-span-1 lg:col-span-1">
              <label className="block text-xs font-medium text-slate-700 mb-1">تعداد</label>
              <Input type="number" value={newQty} onChange={(e) => setNewQty(e.target.value)} placeholder="۰" />
            </div>
            <div className="col-span-1 sm:col-span-1 lg:col-span-1">
              <label className="block text-xs font-medium text-slate-700 mb-1">سفارش</label>
              <Input value={newOrderId} onChange={(e) => setNewOrderId(e.target.value)} placeholder="شماره سفارش (اختیاری)" />
            </div>
            <div className="col-span-1 sm:col-span-1 lg:col-span-1">
              <Button type="submit" disabled={creating || !newCode || !newSku} className="w-full">
                {creating ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} ثبت رزرو
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Supply Requests Table */}
      <Card>
        <CardHeader className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <CardTitle>درخواست‌های رزرو انبار</CardTitle>
            <p className="text-xs text-[#55565A]/60">مشاهده و مدیریت رزروهای موجودی فعال</p>
          </div>
          <div className="flex gap-2">
            <Input
              value={skuSearch}
              onChange={(e) => setSkuSearch(e.target.value)}
              placeholder="جست‌وجو بر اساس کد کالا..."
              className="w-48"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="flex h-10 w-48 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-white file:border-0 file:px-4 file:py-2 file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <option value="all">همه وضعیت‌ها</option>
              <option value="needs_check">بررسی نشده</option>
              <option value="available">موجود</option>
              <option value="reserved">رزرو شده</option>
              <option value="shortage">کسری</option>
              <option value="needs_procurement">نیازمند تأمین</option>
              <option value="procuring">در حال تهیه</option>
              <option value="ready_for_delivery">آماده تحویل</option>
              <option value="out_of_stock">تمام شده</option>
            </select>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>کد رزرو</TableHead>
                  <TableHead>سفارش</TableHead>
                  <TableHead>کد کالا</TableHead>
                  <TableHead>عنوان کالا</TableHead>
                  <TableHead>تعداد رزرو</TableHead>
                  <TableHead>وضعیت</TableHead>
                  <TableHead>درخواست‌کننده</TableHead>
                  <TableHead>تاریخ رزرو</TableHead>
                  <TableHead>عملیات</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredSupply.length === 0 ? (
                  <TableRow>
                    <TableCell className="text-center py-8" colSpan={9}>
                      <div className="flex flex-col items-center gap-2 text-[#55565A]/50">
                        <Package className="w-8 h-8 opacity-50" />
                        <p>رزروی برای نمایش وجود ندارد</p>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredSupply.map((s) => (
                    <TableRow key={s.id} className="hover:bg-[#55565A]/5">
                      <TableCell className="font-mono text-sm">{s.reservation_code}</TableCell>
                      <TableCell className="text-sm">{s.order_id || '-'}</TableCell>
                      <TableCell className="font-mono text-sm">{s.sku}</TableCell>
                      <TableCell className="text-sm">{s.title || '-'}</TableCell>
                      <TableCell className="text-sm">{s.quantity_reserved}</TableCell>
                      <TableCell className="text-sm">{statusBadge(s.status)}</TableCell>
                      <TableCell className="text-sm">{s.reserved_by_name || '-'}</TableCell>
                      <TableCell className="font-mono text-xs">{s.reserved_at ? new Date(s.reserved_at).toLocaleDateString('fa-IR') : '-'}</TableCell>
                      <TableCell className="text-sm flex gap-1">
                        {s.status === 'active' && (
                          <Button size="sm" variant="outline" onClick={() => handleRelease(s.id)} className="px-2">
                            <X className="w-3 h-3" /> آزادسازی
                          </Button>
                        )}
                        <Button size="sm" variant="outline" onClick={() => handleUpdateStatus(s.id, 'fulfilled')} className="px-2">
                          <CheckCircle2 className="w-3 h-3" /> تحویل
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Orders Summary for Warehouse */}
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>سرفهرست سفارش‌ها برای انبار</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>شماره سفارش</TableHead>
                  <TableHead>مشتری</TableHead>
                  <TableHead>وضعیت مالی</TableHead>
                  <TableHead>وضعیت تأمین</TableHead>
                  <TableHead>وضعیت ارسال</TableHead>
                  <TableHead>تاریخ</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orders.length === 0 ? (
                  <TableRow>
                    <TableCell className="text-center py-8" colSpan={6}>
                      سفارشی برای نمایش وجود ندارد
                    </TableCell>
                  </TableRow>
                ) : (
                  orders.slice(0, 20).map((o) => (
                    <TableRow key={o.id} className="hover:bg-[#55565A]/5">
                      <TableCell className="font-mono text-sm">{o.orderNumber}</TableCell>
                      <TableCell className="text-sm">{o.customerName}</TableCell>
                      <TableCell className="text-sm">
                        <Badge variant={o.financial_status === 'paid' ? 'default' : 'outline'}>
                          {o.financial_status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm">{statusBadge(o.supply_status)}</TableCell>
                      <TableCell className="text-sm">{o.shipping_status}</TableCell>
                      <TableCell className="font-mono text-xs">{o.created_at ? new Date(o.created_at).toLocaleDateString('fa-IR') : '-'}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
