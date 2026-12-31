import React, { useState, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  FileText,
  ShoppingCart,
  DollarSign,
  AlertTriangle,
} from 'lucide-react';

export type ProformaStatus =
  | 'inquiry_new'
  | 'proforma_draft'
  | 'proforma_sent'
  | 'customer_approved'
  | 'revision_requested'
  | 'payment_completed'
  | 'final_invoice_issued'
  | 'expired'
  | 'rejected';

export interface SalesCycleState {
  id: string;
  proformaId: string;
  status: ProformaStatus;
  customerName: string;
  amount: number;
  createdAt: string;
  updatedAt: string;
  actions: SalesCycleAction[];
}

export interface SalesCycleAction {
  id: string;
  label: string;
  from: ProformaStatus;
  to: ProformaStatus;
  requires: string[]; // required roles/permissions
  icon: React.ElementType;
}

// Sales cycle state machine definition
export const SALES_CYCLE_STATES: Record<ProformaStatus, { label: string; color: string; icon: React.ElementType }> = {
  inquiry_new: { label: 'استعلام جدید', color: 'bg-crm-g100 text-crm-g600', icon: Clock },
  proforma_draft: { label: 'پیش‌نویس', color: 'bg-crm-info-soft text-crm-info', icon: FileText },
  proforma_sent: { label: 'ارسال‌شده', color: 'bg-crm-warning-soft text-crm-warning', icon: ArrowRight },
  customer_approved: { label: 'تأیید مشتری', color: 'bg-crm-success-soft text-crm-success', icon: CheckCircle2 },
  revision_requested: { label: 'درخواست اصلاح', color: 'bg-crm-brand-soft text-crm-brand-hover', icon: AlertTriangle },
  payment_completed: { label: 'پرداخت‌شده', color: 'bg-crm-info-soft text-crm-info', icon: DollarSign },
  final_invoice_issued: { label: 'فاکتور نهایی', color: 'bg-crm-info-soft text-crm-info', icon: ShoppingCart },
  expired: { label: 'منقضی', color: 'bg-crm-danger-soft text-crm-danger', icon: AlertTriangle },
  rejected: { label: 'ردشده', color: 'bg-crm-danger-soft text-crm-danger', icon: AlertTriangle },
};

export const SALES_CYCLE_TRANSITIONS: Record<ProformaStatus, SalesCycleAction[]> = {
  inquiry_new: [
    {
      id: 'create_draft',
      label: 'ایجاد پیش‌نویس',
      from: 'inquiry_new',
      to: 'proforma_draft',
      requires: ['sales'],
      icon: FileText,
    },
  ],
  proforma_draft: [
    {
      id: 'send_proforma',
      label: 'ارسال به مشتری',
      from: 'proforma_draft',
      to: 'proforma_sent',
      requires: ['sales'],
      icon: ArrowRight,
    },
    {
      id: 'request_revision',
      label: 'درخواست اصلاح',
      from: 'proforma_draft',
      to: 'revision_requested',
      requires: ['sales', 'admin'],
      icon: AlertTriangle,
    },
  ],
  proforma_sent: [
    {
      id: 'customer_approve',
      label: 'تأیید مشتری',
      from: 'proforma_sent',
      to: 'customer_approved',
      requires: ['customer'],
      icon: CheckCircle2,
    },
    {
      id: 'request_revision_sent',
      label: 'درخواست اصلاح',
      from: 'proforma_sent',
      to: 'revision_requested',
      requires: ['sales', 'admin'],
      icon: AlertTriangle,
    },
    {
      id: 'expire_proforma',
      label: 'منقضی کردن',
      from: 'proforma_sent',
      to: 'expired',
      requires: ['sales'],
      icon: AlertTriangle,
    },
  ],
  customer_approved: [
    {
      id: 'complete_payment',
      label: 'تایید پرداخت',
      from: 'customer_approved',
      to: 'payment_completed',
      requires: ['finance', 'sales'],
      icon: DollarSign,
    },
    {
      id: 'request_revision_approved',
      label: 'درخواست اصلاح',
      from: 'customer_approved',
      to: 'revision_requested',
      requires: ['admin'],
      icon: AlertTriangle,
    },
  ],
  revision_requested: [
    {
      id: 'revise_proforma',
      label: 'ثبت اصلاح',
      from: 'revision_requested',
      to: 'proforma_draft',
      requires: ['sales'],
      icon: FileText,
    },
    {
      id: 'reject_revision',
      label: 'رد اصلاح',
      from: 'revision_requested',
      to: 'rejected',
      requires: ['admin'],
      icon: AlertTriangle,
    },
  ],
  payment_completed: [
    {
      id: 'issue_final_invoice',
      label: 'صدور فاکتور نهایی',
      from: 'payment_completed',
      to: 'final_invoice_issued',
      requires: ['finance'],
      icon: ShoppingCart,
    },
  ],
  final_invoice_issued: [],
  expired: [
    {
      id: 'renew_proforma',
      label: 'تجدید پیش‌فاکتور',
      from: 'expired',
      to: 'proforma_draft',
      requires: ['sales'],
      icon: FileText,
    },
  ],
  rejected: [],
};

interface SalesCycleFlowProps {
  cycle: SalesCycleState;
  userRoles: string[];
  onTransition: (actionId: string, cycle: SalesCycleState) => void;
  onViewDetail: (proformaId: string) => void;
}

export function SalesCycleFlow({ cycle, userRoles, onTransition, onViewDetail }: SalesCycleFlowProps) {
  const availableActions = useMemo(() => {
    const transitions = SALES_CYCLE_TRANSITIONS[cycle.status] || [];
    return transitions.filter((action) =>
      action.requires.some((req) => userRoles.includes(req))
    );
  }, [cycle.status, userRoles]);

  const canTransition = availableActions.length > 0;
  const currentStateInfo = SALES_CYCLE_STATES[cycle.status];

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileText className="w-5 h-5" />
          چرخه فروش پیش‌فاکتور #{cycle.proformaId}
        </CardTitle>
        <Badge variant="neutral" className="text-xs">
          مشتری: {cycle.customerName}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Current State */}
        <div className="flex items-center gap-3 p-3 rounded-lg bg-crm-g50 border border-crm-g100">
          <div className={`w-8 h-8 rounded-full flex items-center justify-center ${currentStateInfo.color}`}>
            <currentStateInfo.icon className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-medium text-crm-g900">{currentStateInfo.label}</div>
            <div className="text-xs text-crm-g500">به‌روزرسانی: {new Date(cycle.updatedAt).toLocaleDateString('fa-IR')}</div>
          </div>
        </div>

        {/* Available Actions */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-crm-g500 uppercase tracking-wider mb-1">
            اقدامات قابل انجام
          </div>
          {canTransition ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {availableActions.map((action) => {
                const toStateInfo = SALES_CYCLE_STATES[action.to];
                return (
                  <Button
                    key={action.id}
                    onClick={() => onTransition(action.id, cycle)}
                    variant="default"
                    size="sm"
                    className="w-full text-left rtl-aware px-3 py-2"
                  >
                    <action.icon className="mr-2 w-4 h-4 shrink-0" />
                    {action.label}
                    <span className="ml-auto text-xs text-crm-g400">{toStateInfo.label}</span>
                  </Button>
                );
              })}
            </div>
          ) : (
            <div className="p-3 rounded-lg bg-crm-warning-soft border border-crm-warning-soft">
              <div className="flex items-center gap-2 text-xs">
                <AlertTriangle className="w-4 h-4 text-crm-warning" />
                <span className="text-crm-warning">هیچ اقدامی در وضعیت فعلی قابل انجام نیست.</span>
              </div>
            </div>
          )}
        </div>

        {/* Amount */}
        <div className="pt-2 border-t border-crm-g100">
          <div className="flex items-center justify-between">
            <span className="text-sm text-crm-g500">مبلغ قابل پرداخت</span>
            <span className="text-lg font-bold text-[#E56B1E]">
              {new Intl.NumberFormat('fa-IR').format(cycle.amount)} تومان
            </span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
