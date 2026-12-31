import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Truck, Package, CreditCard, AlertTriangle, CheckCircle2, Clock, ArrowRight } from 'lucide-react';

export type OrderStatus = 'draft' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled' | 'returned';

export interface OrderFulfillmentState {
  id: string;
  orderNumber: string;
  customerName: string;
  status: OrderStatus;
  amount: number;
  itemsCount: number;
  createdAt: string;
  updatedAt: string;
  shipmentStatus?: 'preparing' | 'ready' | 'in_transit' | 'delivered' | 'delayed';
  paymentStatus?: 'pending' | 'approved' | 'rejected';
}

export const ORDER_STATUS_CONFIG: Record<OrderStatus, { label: string; color: string; icon: React.ElementType }> = {
  draft: { label: 'پیش‌نویس', color: 'bg-crm-g100 text-crm-g600', icon: Clock },
  confirmed: { label: 'تأییدشده', color: 'bg-crm-info-soft text-crm-info', icon: CheckCircle2 },
  in_progress: { label: 'در حال انجام', color: 'bg-crm-warning-soft text-crm-warning', icon: ArrowRight },
  completed: { label: 'تکمیل‌شده', color: 'bg-crm-success-soft text-crm-success', icon: CheckCircle2 },
  cancelled: { label: 'لغوشده', color: 'bg-crm-danger-soft text-crm-danger', icon: AlertTriangle },
  returned: { label: 'مرجوع‌شده', color: 'bg-crm-brand-soft text-crm-brand-hover', icon: AlertTriangle },
};

interface OrderFulfillmentPipelineProps {
  order: OrderFulfillmentState;
  userRoles: string[];
  onStatusChange: (orderId: string, newStatus: OrderStatus) => void;
  onViewDetail: (orderId: string) => void;
}

const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  draft: ['confirmed', 'cancelled'],
  confirmed: ['in_progress', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: ['returned'],
  cancelled: [],
  returned: [],
};

export function OrderFulfillmentPipeline({ order, userRoles, onStatusChange, onViewDetail }: OrderFulfillmentPipelineProps) {
  const currentConfig = ORDER_STATUS_CONFIG[order.status];
  const allowedNext = ALLOWED_TRANSITIONS[order.status] || [];

  const canManage = userRoles.includes('admin') || userRoles.includes('sales') || userRoles.includes('warehouse');

  return (
    <Card className="h-full">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="flex items-center gap-2">
          <Package className="w-5 h-5" />
          سفارش #{order.orderNumber}
        </CardTitle>
        <Badge variant="neutral">{order.customerName}</Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Status Flow */}
        <div className="flex items-center gap-2">
          <div className={`w-8 h-8 rounded-full flex items-center justify-center ${currentConfig.color}`}>
            <currentConfig.icon className="w-4 h-4" />
          </div>
          <span className="text-sm font-medium text-crm-g900">{currentConfig.label}</span>
        </div>

        {/* Order Details */}
        <div className="grid grid-cols-2 gap-4 pt-2 border-t border-crm-g100">
          <div>
            <div className="text-xs text-crm-g500">مبلغ کل</div>
            <div className="text-sm font-bold text-[#E56B1E]">
              {new Intl.NumberFormat('fa-IR').format(order.amount)} تومان
            </div>
          </div>
          <div>
            <div className="text-xs text-crm-g500">تعداد اقلام</div>
            <div className="text-sm font-bold text-crm-g900">{order.itemsCount}</div>
          </div>
        </div>

        {/* Shipment Status */}
        {order.shipmentStatus && (
          <div className="pt-2 border-t border-crm-g100">
            <div className="flex items-center gap-2 mb-1">
              <Truck className="w-4 h-4 text-crm-g400" />
              <span className="text-xs text-crm-g500">وضعیت تحویل</span>
            </div>
            <div className="flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full ${getShipmentColor(order.shipmentStatus)}`} />
              <span className="text-xs text-crm-g600">{getShipmentLabel(order.shipmentStatus)}</span>
            </div>
          </div>
        )}

        {/* Payment Status */}
        {order.paymentStatus && (
          <div className="pt-2 border-t border-crm-g100">
            <div className="flex items-center gap-2 mb-1">
              <CreditCard className="w-4 h-4 text-crm-g400" />
              <span className="text-xs text-crm-g500">وضعیت پرداخت</span>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={order.paymentStatus === 'approved' ? 'success' : order.paymentStatus === 'pending' ? 'warning' : 'destructive'} className="text-xs">
                {order.paymentStatus === 'approved' ? 'تأیید شده' : order.paymentStatus === 'pending' ? 'منتظر بررسی' : 'رد شده'}
              </Badge>
            </div>
          </div>
        )}

        {/* Actions */}
        {canManage && allowedNext.length > 0 && (
          <div className="pt-2 border-t border-crm-g100">
            <div className="text-xs font-semibold text-crm-g500 uppercase tracking-wider mb-2">
              تغییر وضعیت
            </div>
            <div className="flex gap-2">
              {allowedNext.map((nextStatus) => (
                <Button
                  key={nextStatus}
                  onClick={() => onStatusChange(order.id, nextStatus)}
                  variant="outline"
                  size="sm"
                  className="flex-1"
                >
                  {ORDER_STATUS_CONFIG[nextStatus].label}
                </Button>
              ))}
            </div>
          </div>
        )}

        <Button
          onClick={() => onViewDetail(order.id)}
          variant="outline"
          size="sm"
          className="w-full mt-2"
        >
          مشاهده جزئیات سفارش
        </Button>
      </CardContent>
    </Card>
  );
}

function getShipmentColor(status: string) {
  const colors: Record<string, string> = {
    preparing: 'bg-crm-g500',
    ready: 'bg-crm-info',
    in_transit: 'bg-crm-warning',
    delivered: 'bg-crm-success',
    delayed: 'bg-crm-danger',
  };
  return colors[status] || 'bg-crm-g500';
}

function getShipmentLabel(status: string) {
  const labels: Record<string, string> = {
    preparing: 'در حال آماده‌سازی',
    ready: 'آماده ارسال',
    in_transit: 'در مسیر',
    delivered: 'تحویل شده',
    delayed: 'با تأخیر',
  };
  return labels[status] || status;
}
