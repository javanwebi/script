import React, { useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  Clock,
  FileText,
  ShoppingCart,
  DollarSign,
  AlertTriangle,
  ArrowLeftRight,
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
  requires: string[];
  icon: React.ElementType;
}

export const SALES_CYCLE_STATES: Record<ProformaStatus, { label: string; tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger'; icon: React.ElementType }> = {
  inquiry_new: { label: 'استعلام جدید', tone: 'neutral', icon: Clock },
  proforma_draft: { label: 'پیش‌نویس پیش‌فاکتور', tone: 'info', icon: FileText },
  proforma_sent: { label: 'ارسال‌شده برای مشتری', tone: 'warning', icon: ArrowLeft },
  customer_approved: { label: 'تأیید مشتری', tone: 'success', icon: CheckCircle2 },
  revision_requested: { label: 'نیازمند اصلاح', tone: 'warning', icon: AlertTriangle },
  payment_completed: { label: 'پرداخت تأییدشده', tone: 'success', icon: DollarSign },
  final_invoice_issued: { label: 'فاکتور نهایی صادرشده', tone: 'success', icon: ShoppingCart },
  expired: { label: 'منقضی‌شده', tone: 'danger', icon: Clock },
  rejected: { label: 'ردشده', tone: 'danger', icon: AlertTriangle },
};

export const SALES_CYCLE_TRANSITIONS: Record<ProformaStatus, SalesCycleAction[]> = {
  inquiry_new: [
    { id: 'create_draft', label: 'ایجاد پیش‌نویس', from: 'inquiry_new', to: 'proforma_draft', requires: ['sales'], icon: FileText },
  ],
  proforma_draft: [
    { id: 'send_proforma', label: 'ارسال به مشتری', from: 'proforma_draft', to: 'proforma_sent', requires: ['sales'], icon: ArrowLeft },
    { id: 'request_revision', label: 'درخواست اصلاح', from: 'proforma_draft', to: 'revision_requested', requires: ['sales', 'admin'], icon: AlertTriangle },
  ],
  proforma_sent: [
    { id: 'customer_approve', label: 'تأیید مشتری', from: 'proforma_sent', to: 'customer_approved', requires: ['customer'], icon: CheckCircle2 },
    { id: 'request_revision_sent', label: 'درخواست اصلاح', from: 'proforma_sent', to: 'revision_requested', requires: ['sales', 'admin'], icon: AlertTriangle },
    { id: 'expire_proforma', label: 'ثبت انقضا', from: 'proforma_sent', to: 'expired', requires: ['sales'], icon: Clock },
  ],
  customer_approved: [
    { id: 'complete_payment', label: 'ثبت و بررسی پرداخت', from: 'customer_approved', to: 'payment_completed', requires: ['finance', 'sales'], icon: DollarSign },
    { id: 'request_revision_approved', label: 'درخواست اصلاح', from: 'customer_approved', to: 'revision_requested', requires: ['admin'], icon: AlertTriangle },
  ],
  revision_requested: [
    { id: 'revise_proforma', label: 'ثبت نسخه اصلاح‌شده', from: 'revision_requested', to: 'proforma_draft', requires: ['sales'], icon: FileText },
    { id: 'reject_revision', label: 'رد درخواست اصلاح', from: 'revision_requested', to: 'rejected', requires: ['admin'], icon: AlertTriangle },
  ],
  payment_completed: [
    { id: 'issue_final_invoice', label: 'ثبت فاکتور نهایی', from: 'payment_completed', to: 'final_invoice_issued', requires: ['finance'], icon: ShoppingCart },
  ],
  final_invoice_issued: [],
  expired: [
    { id: 'renew_proforma', label: 'تجدید پیش‌فاکتور', from: 'expired', to: 'proforma_draft', requires: ['sales'], icon: FileText },
  ],
  rejected: [],
};

const MAIN_STEPS: ProformaStatus[] = [
  'inquiry_new',
  'proforma_draft',
  'proforma_sent',
  'customer_approved',
  'payment_completed',
  'final_invoice_issued',
];

const TONE_BADGE: Record<string, 'neutral' | 'info' | 'warning' | 'success' | 'destructive'> = {
  neutral: 'neutral',
  info: 'info',
  warning: 'warning',
  success: 'success',
  danger: 'destructive',
};

function normalizeRoleCodes(userRoles: string[]): Set<string> {
  const normalized = new Set<string>();
  for (const role of userRoles || []) {
    if (role === 'super_admin' || role.includes('admin')) normalized.add('admin');
    if (role.includes('sales') || role === 'seller') normalized.add('sales');
    if (role.includes('finance') || role.includes('account')) normalized.add('finance');
    if (role === 'customer') normalized.add('customer');
  }
  return normalized;
}

export function getAvailableSalesCycleActions(status: ProformaStatus, userRoles: string[]): SalesCycleAction[] {
  const roles = normalizeRoleCodes(userRoles);
  return (SALES_CYCLE_TRANSITIONS[status] || []).filter((action) =>
    action.requires.some((requiredRole) => roles.has(requiredRole)),
  );
}

interface SalesCycleFlowProps {
  cycle: SalesCycleState;
  userRoles: string[];
  onTransition: (actionId: string, cycle: SalesCycleState) => void;
  onViewDetail: (proformaId: string) => void;
}

export function SalesCycleFlow({ cycle, userRoles, onTransition, onViewDetail }: SalesCycleFlowProps) {
  const availableActions = useMemo(
    () => getAvailableSalesCycleActions(cycle.status, userRoles),
    [cycle.status, userRoles],
  );
  const currentState = SALES_CYCLE_STATES[cycle.status] || SALES_CYCLE_STATES.inquiry_new;
  const currentStepIndex = MAIN_STEPS.indexOf(cycle.status);
  const progressIndex = cycle.status === 'revision_requested' ? 2 : currentStepIndex;
  const isTerminal = cycle.status === 'expired' || cycle.status === 'rejected';
  const nextStep = progressIndex >= 0 && progressIndex < MAIN_STEPS.length - 1
    ? SALES_CYCLE_STATES[MAIN_STEPS[progressIndex + 1]]
    : null;
  const StateIcon = currentState.icon;

  return (
    <Card className="crm-ui-card overflow-hidden">
      <CardHeader className="crm-ui-card-header border-b border-slate-100">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-[15px] font-extrabold text-slate-900">
              <FileText className="h-4 w-4 text-[#E56B1E]" />
              مسیر فروش پیش‌فاکتور
              <span className="text-xs font-bold text-slate-500">#{cycle.proformaId}</span>
            </CardTitle>
            <p className="mt-1 text-xs text-slate-500 truncate">{cycle.customerName}</p>
          </div>
          <Badge variant={TONE_BADGE[currentState.tone]}>{currentState.label}</Badge>
        </div>
      </CardHeader>

      <CardContent className="crm-ui-card-content space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-700">پیشرفت فرایند</span>
              <span className="text-[11px] text-slate-500">
                {cycle.updatedAt ? new Date(cycle.updatedAt).toLocaleDateString('fa-IR') : 'تاریخ نامشخص'}
              </span>
            </div>
            <div className="flex items-start gap-1" aria-label="مراحل گردش پیش‌فاکتور">
              {MAIN_STEPS.map((step, index) => {
                const done = !isTerminal && progressIndex > index;
                const active = !isTerminal && progressIndex === index;
                const StepIcon = done ? CheckCircle2 : active ? SALES_CYCLE_STATES[step].icon : Circle;
                return (
                  <React.Fragment key={step}>
                    <div className="flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center">
                      <div className={`flex h-7 w-7 items-center justify-center rounded-full border ${done ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : active ? 'border-orange-300 bg-orange-50 text-[#C85612]' : 'border-slate-200 bg-white text-slate-400'}`}>
                        <StepIcon className="h-4 w-4" />
                      </div>
                      <span className={`text-[9px] leading-4 sm:text-[10px] ${active ? 'font-extrabold text-[#C85612]' : done ? 'font-semibold text-slate-700' : 'text-slate-400'}`}>
                        {SALES_CYCLE_STATES[step].label}
                      </span>
                    </div>
                    {index < MAIN_STEPS.length - 1 && (
                      <div className={`mt-3 h-0.5 min-w-2 flex-1 rounded-full ${done ? 'bg-emerald-300' : 'bg-slate-200'}`} />
                    )}
                  </React.Fragment>
                );
              })}
            </div>
            {isTerminal && (
              <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-100 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                این پرونده در وضعیت پایانی «{currentState.label}» قرار دارد.
              </div>
            )}
            {cycle.status === 'revision_requested' && (
              <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-100 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <ArrowLeftRight className="h-4 w-4 shrink-0" />
                پرونده برای اصلاح به مرحله پیش‌نویس بازمی‌گردد.
              </div>
            )}
          </div>

          <div className="min-w-[170px] rounded-xl border border-slate-200 bg-white p-3 sm:text-left">
            <div className="text-[11px] text-slate-500">مبلغ پیش‌فاکتور</div>
            <div className="mt-1 text-lg font-extrabold tabular-nums text-slate-900">
              {new Intl.NumberFormat('fa-IR').format(cycle.amount)} <span className="text-[10px] font-semibold text-slate-500">تومان</span>
            </div>
            {nextStep && !isTerminal && (
              <div className="mt-2 border-t border-slate-100 pt-2">
                <div className="text-[10px] text-slate-500">مرحله بعدی</div>
                <div className="mt-0.5 text-xs font-bold text-slate-700">{nextStep.label}</div>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-slate-800">اقدام بعدی مجاز</div>
            <p className="mt-1 text-[11px] text-slate-500">
              {availableActions.length
                ? 'اقدام‌ها بر اساس نقش کاربر فهرست شده‌اند؛ اعتبار نهایی عملیات در سرور کنترل می‌شود.'
                : 'در وضعیت فعلی اقدامی برای نقش شما تعریف نشده است.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {availableActions.map((action) => {
              const ActionIcon = action.icon;
              return (
                <Button
                  key={action.id}
                  onClick={() => onTransition(action.id, cycle)}
                  variant={action.id === availableActions[0].id ? 'default' : 'outline'}
                  size="sm"
                  className="crm-ui-button"
                >
                  <ActionIcon className="h-4 w-4" />
                  {action.label}
                </Button>
              );
            })}
            <Button variant="ghost" size="sm" onClick={() => onViewDetail(cycle.id)}>
              مشاهده جزئیات
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
