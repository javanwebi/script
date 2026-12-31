import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import {
  LayoutDashboard,
  Inbox,
  DollarSign,
  Truck,
  ShoppingCart,
  Users,
  AlertTriangle,
  Activity,
  Clock,
  FileText,
  CheckCircle2,
  Settings,
} from 'lucide-react';
import { toPersianDigits } from '@/utils/persian';

interface RoleDashboardProps {
  role: string;
  bootstrap: any;
  session: any;
  onNavigate: (moduleId: string) => void;
}

const ROLE_WIDGETS: Record<string, Array<{ id: string; label: string; icon: React.ElementType }>> = {
  admin: [
    { id: 'overview', label: 'نمای کلی', icon: LayoutDashboard },
    { id: 'users', label: 'کاربران و نقش‌ها', icon: Users },
    { id: 'settings', label: 'تنظیمات سامانه', icon: Settings },
  ],
  sales: [
    { id: 'pipeline', label: 'کاریز معاملات', icon: LayoutDashboard },
    { id: 'inquiries', label: 'درخواست‌ها', icon: Inbox },
    { id: 'deals', label: 'معاملات', icon: ShoppingCart },
  ],
  finance: [
    { id: 'payments', label: 'پرداخت‌ها', icon: DollarSign },
    { id: 'invoices', label: 'فاکتورها', icon: FileText },
  ],
  warehouse: [
    { id: 'supply', label: 'تأمین و انبار', icon: Truck },
    { id: 'shipments', label: 'مرسوله‌ها', icon: ShoppingCart },
  ],
};

export function RoleDashboard({ role, bootstrap, session, onNavigate }: RoleDashboardProps) {
  const widgets = ROLE_WIDGETS[role] || ROLE_WIDGETS.sales;

  const deals = bootstrap.deals || [];
  const proformas = bootstrap.proformas || [];
  const orders = bootstrap.orders || [];
  const payments = bootstrap.payments || [];
  const contacts = bootstrap.contacts || [];
  const supplyRequests = bootstrap.supplyRequests || [];
  const shipments = bootstrap.shipments || [];
  const finalInvoices = bootstrap.finalInvoices || [];

  const metrics = {
    totalDeals: deals.length,
    wonDeals: deals.filter((d: any) => d.status === 'Won').length,
    pendingProformas: proformas.filter((p: any) =>
      ['inquiry_new', 'proforma_draft', 'proforma_sent', 'revision_requested'].includes(p.status)
    ).length,
    activeOrders: orders.filter((o: any) =>
      !['completed', 'cancelled', 'returned'].includes(o.status)
    ).length,
    pendingPayments: payments.filter((p: any) => p.verificationStatus === 'pending').length,
    totalContacts: contacts.length,
    shortageItems: supplyRequests.filter((s: any) =>
      ['shortage', 'needs_procurement', 'out_of_stock'].includes(s.status)
    ).length,
    delayedShipments: shipments.filter((s: any) => s.status === 'delayed').length,
  };

  // Tab content generators with real data
  const renderTabContent = (widgetId: string): React.ReactElement => {
    switch (widgetId) {
      case 'overview':
      case 'pipeline':
        return (
          <Card>
            <CardHeader>
              <CardTitle>نمای کلی کارませ</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-slate-500">محتوای ماژول در حال بارگذاری از سرور...</p>
            </CardContent>
          </Card>
        );
      case 'users':
        return (
          <Card>
            <CardHeader>
              <CardTitle>مدیریت کاربران و نقش‌ها</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-slate-500">
                تعداد کاربران فعال: {toPersianDigits((bootstrap.staffUsers || []).length)} نفر
              </p>
              <p className="text-sm text-slate-500 mt-1">
                تعداد نقش‌های سازمانی: {toPersianDigits((bootstrap.roles || []).length)} نقش
              </p>
            </CardContent>
          </Card>
        );
      case 'settings':
        return (
          <Card>
            <CardHeader>
              <CardTitle>تنظیمات سامانه</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-slate-500">تنظیمات پایه و پیکربندی سامانه CRM</p>
            </CardContent>
          </Card>
        );
      case 'inquiries':
        return (
          <Card>
            <CardHeader>
              <CardTitle>صندوق استعلام‌ها</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-slate-500">
                تعداد پیش‌فاکتورهای در انتظار: {toPersianDigits(metrics.pendingProformas)}
              </p>
            </CardContent>
          </Card>
        );
      case 'deals':
        return (
          <Card>
            <CardHeader>
              <CardTitle>معاملات</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-slate-500">
                کل معامله‌ها: {toPersianDigits(metrics.totalDeals)}
              </p>
              <p className="text-sm text-slate-500 mt-1">
                معامله‌های موفق: {toPersianDigits(metrics.wonDeals)}
              </p>
            </CardContent>
          </Card>
        );
      case 'payments':
        return (
          <Card>
            <CardHeader>
              <CardTitle>پرداخت‌ها</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-slate-500">
                پرداخت‌های در انتظار تأیید: {toPersianDigits(metrics.pendingPayments)}
              </p>
            </CardContent>
          </Card>
        );
      case 'invoices':
        return (
          <Card>
            <CardHeader>
              <CardTitle>فاکتورها</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-slate-500">
                فاکتورهای صادر شده: {toPersianDigits(finalInvoices.length)}
              </p>
            </CardContent>
          </Card>
        );
      case 'supply':
        return (
          <Card>
            <CardHeader>
              <CardTitle>تأمین و انبار</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-slate-500">
                اقلام با کسر موجودی: {toPersianDigits(metrics.shortageItems)}
              </p>
            </CardContent>
          </Card>
        );
      case 'shipments':
        return (
          <Card>
            <CardHeader>
              <CardTitle>مرسوله‌ها</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-slate-500">
                مرسوله‌های با تأخیر: {toPersianDigits(metrics.delayedShipments)}
              </p>
            </CardContent>
          </Card>
        );
      default:
        return (
          <Card>
            <CardHeader>
              <CardTitle>{widgets.find((w) => w.id === widgetId)?.label || 'ماژول'}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-slate-500">محتوای ماژول در حال بارگذاری...</p>
            </CardContent>
          </Card>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Row */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">کل معاملات</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-900">{toPersianDigits(metrics.totalDeals)}</div>
            <div className="text-xs text-slate-500">تعداد کل معامله‌ها</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">موفق‌ترین‌ها</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-600">{toPersianDigits(metrics.wonDeals)}</div>
            <div className="text-xs text-slate-500">معامله‌های با وضعیت موفق</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">پیش‌فاکتورهای در انتظار</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-[#E56B1E]">{toPersianDigits(metrics.pendingProformas)}</div>
            <div className="text-xs text-slate-500">نیاز به اقدام کاربر</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">سفارش‌های فعال</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-blue-600">{toPersianDigits(metrics.activeOrders)}</div>
            <div className="text-xs text-slate-500">در حال انجام</div>
          </CardContent>
        </Card>
      </div>

      {/* Role-based tabs */}
      <Tabs defaultValue={widgets[0]?.id || 'overview'}>
        <TabsList className="grid w-full grid-cols-1 md:grid-cols-4">
          {widgets.map((widget) => (
            <TabsTrigger key={widget.id} value={widget.id}>
              <widget.icon className="mr-2 h-4 w-4" />
              {widget.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {widgets.map((widget) => (
          <TabsContent key={widget.id} value={widget.id}>
            <div className="pt-4">
              {renderTabContent(widget.id)}
            </div>
          </TabsContent>
        ))}
      </Tabs>

      {/* Quick actions */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="cursor-pointer hover:border-[#E56B1E]/50 transition-colors border border-slate-200">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-medium">افزودن معامله جدید</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-slate-500">ثبت معامله جدید در کارتابل فروش</p>
            <button
              onClick={() => onNavigate('deals')}
              className="mt-2 text-xs font-medium text-[#E56B1E] hover:underline"
            >
              ورود به بخش معاملات →
            </button>
          </CardContent>
        </Card>
        <Card className="cursor-pointer hover:border-[#E56B1E]/50 transition-colors border border-slate-200">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-medium">پیش‌فاکتور جدید</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-slate-500">ثبت پیش‌فاکتور جدید برای مشتری</p>
            <button
              onClick={() => onNavigate('proformas')}
              className="mt-2 text-xs font-medium text-[#E56B1E] hover:underline"
            >
              ورود به بخش پیش‌فاکتور →
            </button>
          </CardContent>
        </Card>
        <Card className="cursor-pointer hover:border-[#E56B1E]/50 transition-colors border border-slate-200">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-medium">مشتری جدید</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-slate-500">ثبت مشتری جدید در CRM</p>
            <button
              onClick={() => onNavigate('contacts')}
              className="mt-2 text-xs font-medium text-[#E56B1E] hover:underline"
            >
              ورود به بخش مشتریان →
            </button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
