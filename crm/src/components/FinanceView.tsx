import React, { useMemo, useState } from 'react';
import {
  CreditCard,
  CheckCircle2,
  XCircle,
  ShieldCheck,
  Plus,
  AlertTriangle,
  Receipt,
  Landmark,
  X,
  AlertCircle,
  Printer,
  FileText,
} from 'lucide-react';
import { AuthenticatedSession, CrmBootstrapData } from '../types';
import { crmApi } from '../services/crmApi';
import { canAct } from '../navigation';
import { isChequePaymentAlreadyCounted, resolveInvoiceOrderLinks, resolveReturnCurrency } from '../utils/financeLedgerLinks';
import { amountInRial, formatCurrency, formatPersianNumber, toPersianDigits } from '../utils/persian';

function displayAmount(amount: number, currency?: 'IRR' | 'TOMAN'): string {
  return formatCurrency(amount, currency);
}

interface FinanceViewProps {
  bootstrap: CrmBootstrapData;
  session: AuthenticatedSession;
  onRefresh: () => Promise<void>;
  onOpenDossier: (type: 'order' | 'proforma', id: string) => void;
  paginatedPayments?: any[];
  paginatedCheques?: any[];
  initialTab?: FinanceTab;
  onNavigate?: (route:string)=>void;
}

export type FinanceTab='payments'|'cheques'|'credit'|'ledger';
export default function FinanceView({ bootstrap, session, onRefresh, onOpenDossier, paginatedPayments,paginatedCheques,initialTab='payments',onNavigate }: FinanceViewProps) {
  const [localTab,setTab]=useState<FinanceTab>(initialTab);
  const tab=onNavigate?initialTab:localTab;
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Customer Ledger (Cardex) state
  const [ledgerContactId, setLedgerContactId] = useState<string>(
    bootstrap.contacts?.[0]?.id || ''
  );
  const [showPrintLedgerModal, setShowPrintLedgerModal] = useState(false);

  // Payment modal
  const [showPayModal, setShowPayModal] = useState(false);
  const [payOrderId, setPayOrderId] = useState('');
  const [payCurrency, setPayCurrency] = useState<'IRR' | 'TOMAN' | ''>('');
  const [payMode, setPayMode] = useState<'single' | 'mixed'>('single');
  const [payMethod, setPayMethod] = useState<'' | 'cash' | 'bank_transfer' | 'check' | 'credit' | 'installment'>('');
  const [payAmount, setPayAmount] = useState(0);
  const [payRef, setPayRef] = useState('');
  const [payBank, setPayBank] = useState('');
  const [payLegs, setPayLegs] = useState<{ method: string; amount: number }[]>([]);

  // Cheque modal
  const [showChequeModal, setShowChequeModal] = useState(false);
  const [chContactId, setChContactId] = useState('');
  const [chOrderId,setChOrderId]=useState('');
  const [chKind, setChKind] = useState<'cheque' | 'installment'>('cheque');
  const [chNumber, setChNumber] = useState('');
  const [chSayyad, setChSayyad] = useState('');
  const [chBank, setChBank] = useState('');
  const [chAmount, setChAmount] = useState(0);
  const [chDueDate, setChDueDate] = useState('');

  // Credit check tool
  const [creditContactId, setCreditContactId] = useState('');
  const [creditOrderId,setCreditOrderId]=useState('');
  const [creditReleaseReasons,setCreditReleaseReasons]=useState<Record<string,string>>({});
  const [creditAmount, setCreditAmount] = useState(0);
  const [creditResult, setCreditResult] = useState<any | null>(null);

  const canApprovePayment =
    session.effective.isSuperAdmin || session.effective.commercialLimits.canApprovePayment;
  const canApproveCredit =
    session.effective.isSuperAdmin || session.effective.commercialLimits.canApproveCredit;
  // Mirror the server's create guards so read-only finance users never see actions
  // that will only fail with 403. Payment entry is also permitted to order creators
  // and proforma editors; cheque entry is restricted to finance creators.
  const canCreatePayment = session.effective.isSuperAdmin ||
    canAct(session.effective,'finance','create') ||
    canAct(session.effective,'orders','create') ||
    canAct(session.effective,'proformas','edit');
  const canCreateCheque = session.effective.isSuperAdmin ||
    canAct(session.effective,'finance','create');

  const allPayments = bootstrap.payments || [];
  const payments = paginatedPayments || allPayments;
  const allCheques=bootstrap.cheques||[];
  const cheques = paginatedCheques || allCheques;
  const reservations = bootstrap.creditReservations || [];
  const orders = bootstrap.orders || [];
  const creditOrders=orders.filter((order:any)=>order.contactId===creditContactId&&['credit','mixed'].includes(order.paymentMethod)&&['confirmed','in_progress'].includes(order.status));
  const finalInvoices = bootstrap.finalInvoices || [];
  const returnsList = bootstrap.returns || [];
  const seller = bootstrap.sellerProfile;
  const pendingPayments = allPayments.filter((payment: any) => payment.verificationStatus === 'pending');
  const groupCurrencyTotals = (rows: any[]) => (['IRR', 'TOMAN'] as const).map((currency) => ({ currency, amount: rows.filter((row) => row.currency === currency).reduce((sum, row) => sum + Number(row.amount || 0), 0) })).filter((group) => group.amount > 0);
  const pendingPaymentTotals = groupCurrencyTotals(pendingPayments);
  const pendingPaymentsWithoutCurrency = pendingPayments.filter((payment: any) => !['IRR', 'TOMAN'].includes(payment.currency)).length;
  const openCheques = allCheques.filter((cheque: any) => ['pending', 'overdue'].includes(cheque.status));
  const openChequeTotals = groupCurrencyTotals(openCheques);
  const openChequesWithoutCurrency = openCheques.filter((cheque: any) => !['IRR', 'TOMAN'].includes(cheque.currency)).length;
  const unpaidOrders = orders.filter((order: any) => !['paid', 'credit_approved'].includes(order.financialStatus));
  const linkedPaymentOrder = (payment: any) => {
    if (!payment.orderId || !payment.contactId) return null;
    const order = orders.find((candidate: any) => candidate.id === payment.orderId);
    return order?.contactId === payment.contactId ? order : null;
  };
  const linkedPaymentProforma = (payment: any) => {
    if (!payment.proformaId || !payment.contactId) return null;
    const proforma = (bootstrap.proformas || []).find((candidate: any) => candidate.id === payment.proformaId);
    return proforma?.contactId === payment.contactId ? proforma : null;
  };

  const selectedLedgerContact = useMemo(
    () => bootstrap.contacts.find((c) => c.id === ledgerContactId) || null,
    [bootstrap.contacts, ledgerContactId]
  );

  const ledgerData = useMemo(() => {
    if (!selectedLedgerContact) {
      return { rows: [], totalDebit: 0, totalCredit: 0, netBalance: 0, pendingChequesTotal: 0, unclassifiedCurrencyCount: 0, ambiguousInvoiceLinkCount: 0 };
    }
    const cid = selectedLedgerContact.id;

    let unclassifiedCurrencyCount = 0;
    const customerOrders = orders.filter((order: any) => order.contactId === cid);
    const customerInvoices = finalInvoices.filter((invoice: any) => invoice.contactId === cid);
    const { invoicedOrderIds, ambiguousInvoiceIds, ambiguousOrderIds } = resolveInvoiceOrderLinks(customerOrders, customerInvoices);
    const approvedPaymentIds = new Set(allPayments.filter((payment: any) => payment.contactId === cid && payment.verificationStatus === 'approved').map((payment: any) => payment.id));
    const rawEntries: {
      id: string;
      date: string;
      sortTime: number;
      docType: string;
      docNumber: string;
      description: string;
      debit: number;
      credit: number;
    }[] = [];

    // 1. Final Invoices (Debit)
    finalInvoices.forEach((inv: any) => {
      if (inv.contactId === cid) {
        if (ambiguousInvoiceIds.has(inv.id)) return;
        const amount = amountInRial(inv.payableAmount, inv.currency);
        if (amount === null) { unclassifiedCurrencyCount += 1; return; }
        rawEntries.push({
          id: `inv-${inv.id}`,
          date: inv.issueDateJalali || inv.issuedAt?.slice(0, 10) || '—',
          sortTime: inv.issuedAt ? new Date(inv.issuedAt).getTime() : 1,
          docType: 'فاکتور فروش نهایی',
          docNumber: `INV-${inv.invoiceSerial || inv.code || ''}`,
          description: `صدور فاکتور رسمی (${toPersianDigits((inv.items || []).length)} قلم کالا)`,
          debit: amount,
          credit: 0,
        });
      }
    });

    // 2. Confirmed Orders not yet invoiced (Debit)
    orders.forEach((ord: any) => {
      if (ord.status === 'cancelled' || ambiguousOrderIds.has(ord.id)) return;
      if (ord.finalInvoiceId || invoicedOrderIds.has(ord.id)) return;
      if (ord.contactId === cid) {
        const amount = amountInRial(ord.payableAmount, ord.currency);
        if (amount === null) { unclassifiedCurrencyCount += 1; return; }
        rawEntries.push({
          id: `ord-${ord.id}`,
          date: ord.orderDateJalali || ord.createdAt?.slice(0, 10) || '—',
          sortTime: ord.createdAt ? new Date(ord.createdAt).getTime() : 2,
          docType: 'سفارش فروش قطعی',
          docNumber: ord.orderNumber || ord.id,
          description: `ثبت سفارش تاییدشده (${toPersianDigits((ord.items || []).length)} قلم کالا)`,
          debit: amount,
          credit: 0,
        });
      }
    });

    // 3. Approved Payments (Credit)
    allPayments.forEach((p: any) => {
      if (p.verificationStatus !== 'approved') return;
      if (p.contactId === cid) {
        const amount = amountInRial(p.amount, p.currency);
        if (amount === null) { unclassifiedCurrencyCount += 1; return; }
        rawEntries.push({
          id: `pay-${p.id}`,
          date: p.paidDateJalali || p.createdAt?.slice(0, 10) || '—',
          sortTime: p.createdAt ? new Date(p.createdAt).getTime() : 3,
          docType: 'دریافت وجه / حواله تاییدشده',
          docNumber: p.code || p.referenceNumber || p.id,
          description: `روش: ${p.method}${p.bankName ? ` — بانک ${p.bankName}` : ''}${p.referenceNumber ? ` (پیگیری: ${p.referenceNumber})` : ''}`,
          debit: 0,
          credit: amount,
        });
      }
    });

    // 4. Cleared Cheques (Credit)
    let pendingChequesTotal = 0;
    allCheques.forEach((ch: any) => {
      if (ch.contactId === cid) {
        const amount = amountInRial(ch.amount, ch.currency);
        if (amount === null) { unclassifiedCurrencyCount += 1; return; }
        if (ch.status === 'cleared') {
          if (isChequePaymentAlreadyCounted(ch, approvedPaymentIds)) return;
          rawEntries.push({
            id: `ch-${ch.id}`,
            date: ch.dueDateJalali || ch.createdAt?.slice(0, 10) || '—',
            sortTime: ch.createdAt ? new Date(ch.createdAt).getTime() : 4,
            docType: 'وصول چک / قسط',
            docNumber: ch.chequeNumber ? `CHK-${ch.chequeNumber}` : ch.id,
            description: `پاس شدن ${ch.kind === 'cheque' ? 'چک' : 'قسط'}${ch.bankName ? ` بانک ${ch.bankName}` : ''}${ch.sayyadId ? ` (صیادی: ${ch.sayyadId})` : ''}`,
            debit: 0,
            credit: amount,
          });
        } else if (ch.status === 'pending' || ch.status === 'overdue') {
          pendingChequesTotal += amount;
        }
      }
    });

    // 5. Approved Returns (Credit)
    returnsList.forEach((rt: any) => {
      if (!['approved', 'completed'].includes(rt.status)) return;
      if (Number(rt.refundAmount || 0) <= 0) return;
      if (rt.contactId === cid) {
        const returnCurrency = resolveReturnCurrency(rt, orders, bootstrap.proformas || [], finalInvoices);
        const amount = amountInRial(rt.refundAmount, returnCurrency);
        if (amount === null) { unclassifiedCurrencyCount += 1; return; }
        rawEntries.push({
          id: `ret-${rt.id}`,
          date: rt.createdAt?.slice(0, 10) || '—',
          sortTime: rt.createdAt ? new Date(rt.createdAt).getTime() : 5,
          docType: 'برگشت از فروش / مرجوعی',
          docNumber: rt.code || rt.id,
          description: `بستانکاری بابت مرجوعی (${rt.reasonDetails || rt.reasonCategory})`,
          debit: 0,
          credit: amount,
        });
      }
    });

    rawEntries.sort((a, b) => a.sortTime - b.sortTime);

    let runningBalance = 0;
    let totalDebit = 0;
    let totalCredit = 0;

    const rows = rawEntries.map((item, idx) => {
      totalDebit += item.debit;
      totalCredit += item.credit;
      runningBalance += item.debit - item.credit;
      return {
        ...item,
        rowNum: idx + 1,
        runningBalance,
      };
    });

    return {
      rows,
      totalDebit,
      totalCredit,
      netBalance: runningBalance,
      pendingChequesTotal,
      unclassifiedCurrencyCount,
      ambiguousInvoiceLinkCount: ambiguousInvoiceIds.size,
    };
  }, [selectedLedgerContact, finalInvoices, orders, allPayments, allCheques, returnsList]);

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const ord = orders.find((o: any) => o.id === payOrderId);
    const total =
      payMode === 'mixed'
        ? payLegs.reduce((s, l) => s + (Number(l.amount) || 0), 0)
        : Number(payAmount) || 0;
    if (payMode === 'single' && !payMethod) {
      setNotice({ type: 'err', text: 'روش پرداخت را صریحاً انتخاب کنید.' });
      return;
    }
    if (payMode === 'mixed' && payLegs.some((leg) => Number(leg.amount) > 0 && !leg.method)) {
      setNotice({ type: 'err', text: 'روش هر بخش از پرداخت را انتخاب کنید.' });
      return;
    }
    if (total <= 0) {
      setNotice({ type: 'err', text: 'مبلغ پرداخت باید بزرگتر از صفر باشد.' });
      return;
    }
    if (payCurrency !== 'IRR' && payCurrency !== 'TOMAN') {
      setNotice({ type: 'err', text: 'واحد پول پرداخت را صریحاً انتخاب کنید.' });
      return;
    }
    try {
      await crmApi.recordPayment({
        orderId: ord?.id,
        contactId: ord?.contactId,
        customerName: ord?.customerName || 'مشتری حضوری',
        method: payMode === 'mixed' ? 'mixed' : payMethod,
        amount: total,
        legs:
          payMode === 'mixed'
            ? payLegs.filter((l) => Number(l.amount) > 0)
            : [{ method: payMethod, amount: total, referenceNo: payRef }],
        referenceNumber: payRef || undefined,
        bankName: payBank || undefined,
        currency: payCurrency,
      });
      setShowPayModal(false);
      setPayAmount(0);
      setPayMethod('');
      setPayLegs([]);
      setPayRef('');
      setNotice({
        type: 'ok',
        text: 'پرداخت با وضعیت «در انتظار تایید مالی» ثبت شد (منبع: ثبت دستی CRM).',
      });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در ثبت پرداخت' });
    }
  };

  const handleVerifyPayment = async (id: string, decision: 'approved' | 'rejected') => {
    setBusyId(id);
    setNotice(null);
    try {
      await crmApi.verifyPayment(
        id,
        decision,
        decision === 'approved' ? 'تایید توسط واحد مالی' : 'رد توسط واحد مالی'
      );
      setNotice({
        type: 'ok',
        text:
          decision === 'approved'
            ? 'پرداخت تایید مالی شد و مبلغ آن به‌صورت خودکار از بدهی و اعتبار مصرفی مشتری کسر گردید.'
            : 'پرداخت رد شد.',
      });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در تایید پرداخت' });
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateCheque = async (e: React.FormEvent) => {
    e.preventDefault();
    const contact = bootstrap.contacts.find((c) => c.id === chContactId);
    try {
      await crmApi.createCheque({
        kind: chKind,
        contactId: contact?.id,
        customerName: contact?.name || 'مشتری',
        orderId: chOrderId || undefined,
        currency: orders.find((order:any)=>order.id===chOrderId)?.currency || 'TOMAN',
        chequeNumber: chNumber || undefined,
        sayyadId: chSayyad || undefined,
        bankName: chBank || undefined,
        amount: Number(chAmount) || 0,
        dueDateJalali: chDueDate,
      });
      setShowChequeModal(false);
      setChNumber('');
      setChOrderId('');
      setChSayyad('');
      setChAmount(0);
      setNotice({ type: 'ok', text: 'چک / قسط جدید در پیگیری مالی ثبت شد.' });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در ثبت چک' });
    }
  };

  const handleUpdateChequeStatus = async (id: string, status: string) => {
    setBusyId(id);
    try {
      await crmApi.updateCheque(id, { status });
      if (status === 'cleared') {
        setNotice({
          type: 'ok',
          text: 'وضعیت چک به «پاس شده» تغییر یافت و مبلغ آن از بدهی و اعتبار مصرفی مشتری کسر شد.',
        });
      }
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در تغییر وضعیت چک' });
    } finally {
      setBusyId(null);
    }
  };

  const handleCheckCredit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creditContactId) return;
    setNotice(null);
    try {
      const res = await crmApi.checkCustomerCredit(creditContactId, Number(creditAmount) || 0);
      setCreditResult(res.data);
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در کنترل اعتبار مشتری' });
    }
  };

  const handleReserveCredit = async () => {
    const order=orders.find((candidate:any)=>candidate.id===creditOrderId&&candidate.contactId===creditContactId);
    if (!creditContactId || !order || Number(creditAmount) <= 0) {
      setNotice({type:'err',text:'مشتری، سفارش اعتباری و مبلغ مانده را انتخاب کنید.'});
      return;
    }
    try {
      await crmApi.reserveCustomerCredit({
        contactId: creditContactId,
        orderId: order.id,
        proformaId: order.proformaId || undefined,
        amount: Number(creditAmount),
        currency: order.currency,
        note: 'رزرو اعتبار برای مانده سفارش از پنل مالی',
      });
      setNotice({ type: 'ok', text: 'رزرو اعتبار برای مانده همین سفارش ثبت شد.' });
      setCreditResult(null);
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در رزرو اعتبار' });
    }
  };

  const handleReleaseCredit = async (id:string) => {
    const reason=(creditReleaseReasons[id]||'').trim();
    if(reason.length<5){setNotice({type:'err',text:'علت آزادسازی رزرو باید حداقل پنج نویسه باشد.'});return;}
    setBusyId(id);
    try{
      await crmApi.releaseCustomerCredit(id,reason);
      setCreditReleaseReasons(current=>({...current,[id]:''}));
      setNotice({type:'ok',text:'رزرو اعتبار آزاد شد و وضعیت مالی سفارش دوباره محاسبه شد.'});
      await onRefresh();
    }catch(err:any){setNotice({type:'err',text:err?.message||'آزادسازی رزرو اعتبار ناموفق بود.'});}
    finally{setBusyId(null);}
  };

  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-[1600px] mx-auto" dir="rtl">
      {/* Data Ownership Honesty Banner */}
      <div className="bg-crm-warning-soft border border-crm-warning-soft rounded-xl p-3.5 text-xs text-crm-warning flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-crm-warning flex-shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">چرخه حسابداری داخلی و کسر خودکار بدهی: </span>
            با تایید هر پرداخت یا پاس شدن چک، بدهی باز و اعتبار مصرفی مشتری به‌صورت خودکار کسر می‌شود و در{' '}
            <strong>کارتکس و صورت‌حساب معین مالی مشتری</strong> قابل مشاهده و چاپ رسمی (A4) است.
          </div>
        </div>
      </div>

      <section aria-label="نمای کلی وضعیت مالی" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-crm-warning-soft bg-crm-warning-soft p-4"><div className="text-xs font-semibold text-crm-warning">پرداخت‌های منتظر بررسی</div><div className="mt-1 text-lg font-black text-crm-warning">{formatPersianNumber(pendingPayments.length)} رکورد</div><div className="text-xs text-crm-warning">جمع به تفکیک ارز: {pendingPaymentTotals.length ? pendingPaymentTotals.map((group) => formatCurrency(group.amount, group.currency)).join(' · ') : '۰'}{pendingPaymentsWithoutCurrency > 0 && ` · ${formatPersianNumber(pendingPaymentsWithoutCurrency)} رکورد با واحد نامشخص`}</div></div>
        <div className="rounded-xl border border-crm-g200 bg-white p-4"><div className="text-xs font-semibold text-crm-g600">سفارش‌های باز مالی</div><div className="mt-1 text-lg font-black text-crm-g900">{formatPersianNumber(unpaidOrders.length)} سفارش</div><div className="text-xs text-crm-g500">تحویل فقط با پرداخت یا اعتبار تأییدشده مجاز است.</div></div>
        <div className="rounded-xl border border-crm-brand-line bg-crm-brand-soft p-4"><div className="text-xs font-semibold text-crm-brand-hover">اعتبار و سررسید</div><div className="mt-1 text-lg font-black text-crm-brand-hover">{formatPersianNumber(reservations.length)} رزرو · {formatPersianNumber(openCheques.length)} چک/قسط باز</div><div className="text-xs text-crm-brand-hover">ماندهٔ سررسیدهای باز: {openChequeTotals.length ? openChequeTotals.map((group) => formatCurrency(group.amount, group.currency)).join(' · ') : '۰'}{openChequesWithoutCurrency > 0 && ` · ${formatPersianNumber(openChequesWithoutCurrency)} رکورد با واحد نامشخص`} · ماندهٔ هر مشتری در کارتکس</div></div>
      </section>

      {/* Header + Tabs */}
      <div className="bg-white border border-crm-g200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-crm-g900 flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-crm-brand-hover" />
            <span>امور مالی، پرداخت‌ها، اعتبار، چک‌ها و کارتکس معین</span>
          </h1>
          <p className="text-xs text-crm-g500 mt-0.5">
            ثبت پرداخت‌های تک‌روشی و ترکیبی، تایید مالی با کسر خودکار بدهی، پیگیری چک/قسط و چاپ صورت‌حساب معین مشتری
          </p>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {[
            { id: 'payments', label: 'پرداخت‌ها', icon: Receipt, count: allPayments.length },
            { id: 'cheques', label: 'چک‌ها و اقساط', icon: Landmark, count: (bootstrap.cheques||[]).length },
            { id: 'credit', label: 'کنترل و رزرو اعتبار', icon: ShieldCheck, count: reservations.length },
            { id: 'ledger', label: 'کارتکس و صورت‌حساب معین مشتری', icon: FileText, count: bootstrap.contacts.length },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                aria-current={tab===t.id?'page':undefined}
                onClick={() => onNavigate?onNavigate(t.id==='payments'?'finance':'finance-'+t.id):setTab(t.id as FinanceTab)}
                className={`px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                  tab === t.id
                    ? 'bg-crm-canvas text-crm-ink-strong border-b-2 border-crm-brand'
                    : 'bg-crm-g100 text-crm-g700 hover:bg-crm-g200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
                <span className="text-[11px] opacity-80">({toPersianDigits(t.count)})</span>
              </button>
            );
          })}
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-lg px-4 py-2.5 text-xs flex items-center justify-between border ${
            notice.type === 'ok'
              ? 'bg-crm-success-soft border-crm-success-soft text-crm-success'
              : 'bg-crm-danger-soft border-crm-danger-soft text-crm-danger'
          }`}
        >
          <span className="flex items-center gap-2">
            {notice.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            {notice.text}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="font-bold cursor-pointer">
            بستن
          </button>
        </div>
      )}

      {/* TAB 1: PAYMENTS */}
      {tab === 'payments' && (
        <div className="space-y-3">
          {canCreatePayment&&<div className="flex justify-end">
            <button
              type="button"
              onClick={() => { setPayMethod(''); setPayLegs([]); setPayOrderId(''); setPayCurrency(''); setShowPayModal(true); }}
              className="px-3.5 py-2 bg-[#E56B1E] hover:bg-[#B4501A] text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>ثبت پرداخت جدید (نقدی / ترکیبی)</span>
            </button>
          </div>}
          <div className="bg-white border border-crm-g200 rounded-xl overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-crm-g50 border-b border-crm-g200 text-crm-g600">
                <tr>
                  <th className="py-3 px-3">کد و تاریخ</th>
                  <th className="py-3 px-3">مشتری / مرجع</th>
                  <th className="py-3 px-3">روش و منبع داده</th>
                  <th className="py-3 px-3">مبلغ</th>
                  <th className="py-3 px-3">وضعیت تایید مالی</th>
                  <th className="py-3 px-3">اقدام مالی</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-crm-g100">
                {payments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-crm-g400">
                      هنوز پرداختی ثبت نشده است.
                    </td>
                  </tr>
                ) : (
                  payments.map((p: any) => (
                    <tr key={p.id}>
                      <td className="py-3 px-3">
                        <div className="font-mono font-bold text-crm-g800">{p.code}</div>
                        <div className="text-[11px] text-crm-g500">{p.paidDateJalali}</div>
                      </td>
                      <td className="py-3 px-3 font-semibold text-crm-g900">
                        <div>{p.customerName}</div>
                        {(() => { const order = linkedPaymentOrder(p); const proforma = linkedPaymentProforma(p); return <div className="mt-1 space-y-0.5 text-[10px] font-normal text-crm-g500">
                          {order && <div>سفارش: {order.orderNumber} · {order.financialStatus === 'paid' ? 'پرداخت‌شده' : order.financialStatus === 'credit_approved' ? 'اعتبار تأییدشده' : order.financialStatus === 'partially_paid' ? 'پرداخت ناقص' : 'تسویه‌نشده'}</div>}
                          {(proforma || order?.proformaSerial) && <div>پیش‌فاکتور: {proforma?.proformaSerial || order?.proformaSerial || proforma?.id}</div>}
                          {!order && !proforma && <div>بدون پیوند شناسه‌ای سفارش/پیش‌فاکتور</div>}
                          {order && <button type="button" onClick={() => onOpenDossier('order', order.id)} className="mt-1 text-[#E56B1E] underline underline-offset-2">نمایش پرونده سفارش</button>}
                          {proforma && <button type="button" onClick={() => onOpenDossier('proforma', proforma.id)} className="mt-1 mr-2 text-[#E56B1E] underline underline-offset-2">نمایش پرونده پیش‌فاکتور</button>}
                        </div>; })()}
                      </td>
                      <td className="py-3 px-3">
                        <div>{p.method}</div>
                        <div className="text-[10px] text-crm-g500">
                          {p.dataSource === 'accounting_verified'
                            ? 'تاییدشده از حسابداری'
                            : 'ثبت دستی/موقت در CRM'}
                        </div>
                      </td>
                      <td className="py-3 px-3 tabular-nums font-bold text-crm-g900">
                        <div>{displayAmount(p.amount, p.currency)}</div>
                        {(() => {
                          const checkLegs=(p.legs||[]).filter((leg:any)=>leg.method==='check'||leg.method==='installment');
                          if(!checkLegs.length)return null;
                          const expected=checkLegs.reduce((sum:number,leg:any)=>sum+Number(leg.amount||0),0);
                          const cleared=allCheques.filter((ch:any)=>ch.paymentId===p.id&&ch.status==='cleared').reduce((sum:number,ch:any)=>sum+Number(ch.amount||0),0);
                          const outstanding=Math.max(0,expected-cleared);
                          return <div className="mt-1 text-[10px] font-normal leading-5 text-crm-g600">
                            وصول چک/قسط: {displayAmount(Math.min(expected,cleared),p.currency)} · مانده تا وصول: {displayAmount(outstanding,p.currency)}
                            {outstanding>0&&<div className="text-crm-warning">تأیید پرداخت، به‌تنهایی به معنی وصول چک یا مجوز خروج نیست.</div>}
                          </div>;
                        })()}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                            p.verificationStatus === 'approved'
                              ? 'bg-crm-success-soft text-crm-success border-crm-success-soft'
                              : p.verificationStatus === 'rejected'
                              ? 'bg-crm-danger-soft text-crm-danger border-crm-danger-soft'
                              : 'bg-crm-warning-soft text-crm-warning border-crm-warning-soft'
                          }`}
                        >
                          {p.verificationStatus === 'approved'
                            ? 'تایید شده'
                            : p.verificationStatus === 'rejected'
                            ? 'رد شده'
                            : 'در انتظار تایید مالی'}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        {p.verificationStatus === 'pending' ? (
                          canApprovePayment ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busyId === p.id}
                                onClick={() => handleVerifyPayment(p.id, 'approved')}
                                className="px-2 py-1 bg-crm-success hover:bg-crm-success text-white rounded text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                تایید
                              </button>
                              <button
                                type="button"
                                disabled={busyId === p.id}
                                onClick={() => handleVerifyPayment(p.id, 'rejected')}
                                className="px-2 py-1 bg-crm-danger-soft hover:bg-crm-danger-soft text-crm-danger border border-crm-danger-soft rounded text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                رد
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-crm-g400">نیازمند دسترسی مالی</span>
                          )
                        ) : (
                          <span className="text-[11px] text-crm-g500">{p.verifiedByName || '—'}</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: CHEQUES */}
      {tab === 'cheques' && (
        <div className="space-y-3">
          {canCreateCheque&&<div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowChequeModal(true)}
              className="px-3.5 py-2 bg-[#E56B1E] hover:bg-[#B4501A] text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>ثبت چک / قسط جدید</span>
            </button>
          </div>}
          <div className="bg-white border border-crm-g200 rounded-xl overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-crm-g50 border-b border-crm-g200 text-crm-g600">
                <tr>
                  <th className="py-3 px-3">نوع و شماره چک / صیادی</th>
                  <th className="py-3 px-3">مشتری</th>
                  <th className="py-3 px-3">بانک و سررسید</th>
                  <th className="py-3 px-3">مبلغ</th>
                  <th className="py-3 px-3">وضعیت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-crm-g100">
                {cheques.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-crm-g400">
                      چک یا قسطی ثبت نشده است.
                    </td>
                  </tr>
                ) : (
                  cheques.map((c: any) => (
                    <tr key={c.id}>
                      <td className="py-3 px-3">
                        <div className="font-bold text-crm-g800">
                          {c.kind === 'cheque' ? 'چک' : 'قسط'} {c.chequeNumber ? `#${c.chequeNumber}` : ''}
                        </div>
                        {c.sayyadId && (
                          <div className="font-mono text-[11px] text-crm-g500">صیادی: {c.sayyadId}</div>
                        )}
                        {c.orderId && <div className="text-[10px] text-crm-g500">سفارش: {orders.find((o:any)=>o.id===c.orderId)?.orderNumber || 'پیوند سفارش بررسی شود'}</div>}
                        {c.paymentId && <div className="text-[10px] text-crm-g500">شناسه پرداخت: <span className="font-mono">{c.paymentId}</span></div>}
                      </td>
                      <td className="py-3 px-3 font-semibold text-crm-g900">{c.customerName}</td>
                      <td className="py-3 px-3">
                        <div>{c.bankName || '—'}</div>
                        <div className="text-[11px] text-crm-g500">سررسید: {c.dueDateJalali}</div>
                      </td>
                      <td className="py-3 px-3 tabular-nums font-bold">
                        {formatCurrency(c.amount, c.currency)}
                      </td>
                      <td className="py-3 px-3">
                        <select
                          value={c.status}
                          disabled={busyId === c.id || !canApprovePayment || ['cleared','bounced','cancelled'].includes(c.status)}
                          onChange={(e) => handleUpdateChequeStatus(c.id, e.target.value)}
                          className="px-2 py-1 border border-crm-g200 rounded bg-white text-xs"
                        >
                          {c.status === 'pending' && <option value="pending">در جریان</option>}
                          <option value="cleared">پاس شده</option>
                          <option value="overdue">سررسید گذشته</option>
                          <option value="bounced">برگشتی</option>
                          <option value="cancelled">ابطال شده</option>
                        </select>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: CREDIT CONTROL */}
      {tab === 'credit' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white border border-crm-g200 rounded-xl p-4 space-y-3 text-xs">
            <h2 className="text-sm font-bold text-crm-g800">استعلام و کنترل سقف اعتبار مشتری</h2>
            <form onSubmit={handleCheckCredit} className="space-y-3">
              <div>
                <label className="block font-semibold text-crm-g700 mb-1">انتخاب مشتری</label>
                <select
                  value={creditContactId}
                  onChange={(e) => {setCreditContactId(e.target.value);setCreditOrderId('');setCreditResult(null);}}
                  className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
                  required
                >
                  <option value="">-- انتخاب مشتری --</option>
                  {bootstrap.contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.companyName ? `(${c.companyName})` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-crm-g700 mb-1">سفارش اعتباری مرتبط</label>
                <select value={creditOrderId} onChange={e=>{setCreditOrderId(e.target.value);setCreditResult(null);}} className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white" required>
                  <option value="">-- انتخاب سفارش با روش اعتبار/ترکیبی --</option>
                  {creditOrders.map((order:any)=><option key={order.id} value={order.id}>{order.orderNumber} · {order.customerName} · {formatCurrency(order.payableAmount,order.currency)}</option>)}
                </select>
                <div className="mt-1 text-[10px] text-crm-g500">مبلغ باید برابر مانده واقعی پس از دریافت‌های تأییدشده باشد؛ سرور مبلغ و پیوند سند را دوباره کنترل می‌کند.</div>
              </div>
              <div>
                <label className="block font-semibold text-crm-g700 mb-1">
                  مبلغ مانده اعتباری ({orders.find((o:any)=>o.id===creditOrderId)?.currency === 'IRR' ? 'ریال' : 'تومان'})
                </label>
                <input
                  type="number"
                  min={0}
                  value={creditAmount}
                  onChange={(e) => setCreditAmount(Number(e.target.value))}
                  className="w-full px-3 py-2 border border-crm-g300 rounded-lg tabular-nums"
                  required
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 bg-[#2E2F33] hover:bg-[#2E2F33] text-white font-bold rounded-lg cursor-pointer"
              >
                بررسی وضعیت اعتبار
              </button>
            </form>

            {creditResult && (
              <div
                className={`p-3.5 rounded-lg border space-y-1.5 ${
                  creditResult.withinLimit
                    ? 'bg-crm-success-soft border-crm-success-soft text-crm-success'
                    : 'bg-crm-danger-soft border-crm-danger-soft text-crm-danger'
                }`}
              >
                <div className="font-bold">{creditResult.note}</div>
                <div>سقف اعتبار: {formatPersianNumber(creditResult.creditLimit || 0)} تومان</div>
                <div>
                  مصرف‌شده: {formatPersianNumber(creditResult.creditUsed || 0)} | رزرو فعال:{' '}
                  {formatPersianNumber(creditResult.reservedActive || 0)} تومان
                </div>
                <div>مانده قابل استفاده: {formatPersianNumber(creditResult.availableCredit || 0)} تومان</div>
                {canApproveCredit && creditResult.withinLimit && creditOrderId && (
                  <button
                    type="button"
                    onClick={handleReserveCredit}
                    className="mt-2 px-3 py-1.5 bg-crm-success text-white rounded-lg font-bold cursor-pointer"
                  >
                    ثبت رزرو اعتبار
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="bg-white border border-crm-g200 rounded-xl p-4 space-y-3 text-xs">
            <h2 className="text-sm font-bold text-crm-g800">
              رزروهای اعتبار ثبت‌شده ({toPersianDigits(reservations.length)})
            </h2>
            {reservations.length === 0 ? (
              <div className="py-8 text-center text-crm-g400">رزرو اعتباری ثبت نشده است.</div>
            ) : (
              <div className="divide-y divide-crm-g100">
                {reservations.map((r: any) => (
                  <div key={r.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-crm-g800">{r.customerName}</div>
                      <div className="text-[11px] text-crm-g500">{r.note || 'رزرو اعتبار'}</div>
                      {r.orderId&&<div className="text-[10px] text-crm-g500">سفارش: {orders.find((o:any)=>o.id===r.orderId)?.orderNumber||r.orderId}</div>}
                    </div>
                    <div className="sm:text-left space-y-1">
                      <div className="font-bold tabular-nums">{formatCurrency(r.amount, r.currency)}</div>
                      <div className="text-[10px] text-crm-g500">{r.status}</div>
                    </div>
                    {r.status==='reserved'&&canApproveCredit&&<div className="flex flex-col sm:flex-row gap-2 sm:min-w-[280px]">
                      <input className="w-full min-w-0 px-2 py-1.5 border border-crm-g300 rounded-lg bg-white" value={creditReleaseReasons[r.id]||''} onChange={e=>setCreditReleaseReasons(current=>({...current,[r.id]:e.target.value}))} placeholder="علت آزادسازی رزرو"/>
                      <button type="button" disabled={busyId===r.id||(creditReleaseReasons[r.id]||'').trim().length<5} onClick={()=>void handleReleaseCredit(r.id)} className="px-3 py-1.5 bg-crm-danger-soft text-crm-danger border border-crm-danger-soft rounded-lg font-bold whitespace-nowrap">آزادسازی</button>
                    </div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: CUSTOMER FINANCIAL LEDGER / CARDEX */}
      {tab === 'ledger' && (
        <div className="space-y-4">
          <div className="bg-white border border-crm-g200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-3 flex-1">
              <label className="font-bold text-crm-g700">انتخاب مشتری جهت مشاهده کارتکس معین:</label>
              <select
                value={ledgerContactId}
                onChange={(e) => setLedgerContactId(e.target.value)}
                className="px-3 py-2 border border-crm-g300 rounded-lg bg-white min-w-[260px] font-semibold"
              >
                <option value="">-- انتخاب مشتری --</option>
                {bootstrap.contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.companyName ? `(${c.companyName})` : ''}
                  </option>
                ))}
              </select>
            </div>
            {selectedLedgerContact && (
              <button
                type="button"
                onClick={() => setShowPrintLedgerModal(true)}
                className="px-4 py-2 bg-[#2E2F33] hover:bg-[#2E2F33] text-white font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>پیش‌نمایش و چاپ رسمی صورت‌حساب معین (A4)</span>
              </button>
            )}
          </div>

          {selectedLedgerContact ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                <div className="bg-white border border-crm-g200 rounded-xl p-3.5">
                  <div className="text-crm-g500">جمع کل بدهکار (فاکتورها/سفارش‌ها)</div>
                  <div className="text-base font-extrabold text-crm-danger tabular-nums mt-1">
                    {formatPersianNumber(ledgerData.totalDebit)} ریال
                  </div>
                </div>
                <div className="bg-white border border-crm-g200 rounded-xl p-3.5">
                  <div className="text-crm-g500">جمع کل بستانکار (پرداخت‌ها/چک پاس‌شده)</div>
                  <div className="text-base font-extrabold text-crm-success tabular-nums mt-1">
                    {formatPersianNumber(ledgerData.totalCredit)} ریال
                  </div>
                </div>
                <div className="bg-white border border-crm-g200 rounded-xl p-3.5">
                  <div className="text-crm-g500">مانده نهایی کارتکس معین</div>
                  <div
                    className={`text-base font-extrabold tabular-nums mt-1 ${
                      ledgerData.netBalance > 0
                        ? 'text-crm-danger'
                        : ledgerData.netBalance < 0
                        ? 'text-crm-success'
                        : 'text-crm-g800'
                    }`}
                  >
                    {formatPersianNumber(Math.abs(ledgerData.netBalance))} ریال{' '}
                    <span className="text-xs font-bold">
                      ({ledgerData.netBalance > 0 ? 'بدهکار' : ledgerData.netBalance < 0 ? 'بستانکار' : 'تسویه'})
                    </span>
                  </div>
                </div>
                <div className="bg-white border border-crm-g200 rounded-xl p-3.5">
                  <div className="text-crm-g500">چک‌های در جریان (پاس‌نشده)</div>
                  <div className="text-base font-extrabold text-crm-warning tabular-nums mt-1">
                    {formatPersianNumber(ledgerData.pendingChequesTotal)} ریال
                  </div>
                </div>
              </div>

              <p className="mb-2 text-[11px] text-crm-g500">ارقام کارتکس به ریال نرمال شده‌اند (هر تومان = ۱۰ ریال).{ledgerData.unclassifiedCurrencyCount > 0 && <span className="mr-1 font-bold text-crm-warning">{toPersianDigits(ledgerData.unclassifiedCurrencyCount)} سند به‌دلیل واحد پول نامشخص از محاسبه کنار گذاشته شد.</span>}{ledgerData.ambiguousInvoiceLinkCount > 0 && <span className="mr-1 font-bold text-crm-warning">{toPersianDigits(ledgerData.ambiguousInvoiceLinkCount)} فاکتور پیوند یکتای سفارش نداشت؛ سفارش متناظر در این جمع حذف نشده است.</span>}</p>
              <div className="bg-white border border-crm-g200 rounded-xl overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-crm-g50 border-b border-crm-g200 text-crm-g600">
                    <tr>
                      <th className="py-3 px-3 w-12">ردیف</th>
                      <th className="py-3 px-3">تاریخ</th>
                      <th className="py-3 px-3">نوع سند</th>
                      <th className="py-3 px-3">شماره سند</th>
                      <th className="py-3 px-3">شرح عملیات مالی</th>
                      <th className="py-3 px-3">بدهکار (ریال)</th>
                      <th className="py-3 px-3">بستانکار (ریال)</th>
                      <th className="py-3 px-3">مانده لحظه‌ای</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-crm-g100">
                    {ledgerData.rows.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-10 text-center text-crm-g400">
                          گردش مالی تاییدشده‌ای برای این مشتری ثبت نشده است.
                        </td>
                      </tr>
                    ) : (
                      ledgerData.rows.map((row) => (
                        <tr key={row.id} className="hover:bg-crm-g50">
                          <td className="py-3 px-3 font-mono text-crm-g500">{toPersianDigits(row.rowNum)}</td>
                          <td className="py-3 px-3 font-mono">{toPersianDigits(row.date)}</td>
                          <td className="py-3 px-3 font-bold text-crm-g800">{row.docType}</td>
                          <td className="py-3 px-3 font-mono text-crm-g700">{row.docNumber}</td>
                          <td className="py-3 px-3 text-crm-g600">{row.description}</td>
                          <td className="py-3 px-3 tabular-nums font-bold text-crm-danger">
                            {row.debit > 0 ? formatPersianNumber(row.debit) : '—'}
                          </td>
                          <td className="py-3 px-3 tabular-nums font-bold text-crm-success">
                            {row.credit > 0 ? formatPersianNumber(row.credit) : '—'}
                          </td>
                          <td className="py-3 px-3 tabular-nums font-extrabold text-crm-g900">
                            {formatPersianNumber(Math.abs(row.runningBalance))}{' '}
                            <span className="text-[10px] font-semibold text-crm-g500">
                              {row.runningBalance > 0 ? 'بد' : row.runningBalance < 0 ? 'بس' : '۰'}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="bg-white border border-crm-g200 rounded-xl p-10 text-center text-xs text-crm-g400">
              لطفاً یک مشتری را جهت مشاهده کارتکس معین انتخاب نمایید.
            </div>
          )}
        </div>
      )}

      {/* Printable Customer Financial Ledger Modal (A4) */}
      {showPrintLedgerModal && selectedLedgerContact && (
        <div className="fixed inset-0 bg-crm-g900/60 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-crm-g200 w-full max-w-4xl overflow-hidden shadow-2xl my-6">
            <div className="px-5 py-3 bg-[#2E2F33] text-white flex items-center justify-between print:hidden">
              <span className="text-sm font-bold">
                چاپ رسمی کارتکس و صورت‌حساب معین مشتری — {selectedLedgerContact.name}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3.5 py-1.5 bg-[#E56B1E] hover:bg-[#B4501A] text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>چاپ A4 / ذخیره PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrintLedgerModal(false)}
                  className="p-1.5 text-crm-g300 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-6 sm:p-8 space-y-5 text-xs text-crm-g900 max-h-[82vh] overflow-y-auto print:max-h-none print:overflow-visible">
              {/* Official Header */}
              <div className="border-2 border-crm-g800 rounded-lg p-4 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  {seller?.logoImageDataUrl && (
                    <img
                      src={seller.logoImageDataUrl}
                      alt="لوگوی شرکت"
                      className="h-14 w-auto object-contain"
                    />
                  )}
                  <div>
                    <div className="text-base font-extrabold text-crm-g900">
                      {seller?.name || 'صنعت پیشه / قطعه سرام'}
                    </div>
                    <div className="text-[11px] text-crm-g600 mt-0.5">
                      {seller?.address || ''} {seller?.phone ? `| تلفن: ${toPersianDigits(seller.phone)}` : ''}
                    </div>
                  </div>
                </div>
                <div className="text-center">
                  <div className="text-sm font-extrabold bg-crm-g900 text-white px-4 py-1.5 rounded">
                    صورت‌حساب معین و کارتکس مالی مشتری
                  </div>
                  <div className="text-[11px] text-crm-g600 mt-1">
                    تاریخ استخراج:{' '}
                    {new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
                      year: 'numeric',
                      month: '2-digit',
                      day: '2-digit',
                    }).format(new Date())}
                  </div>
                </div>
              </div>

              {/* Customer Info Box */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-crm-g50 border border-crm-g300 rounded-lg p-3">
                <div>
                  <span className="text-crm-g500">نام مشتری: </span>
                  <strong className="text-crm-g900">{selectedLedgerContact.name}</strong>
                </div>
                <div>
                  <span className="text-crm-g500">شرکت / کارخانه: </span>
                  <strong className="text-crm-g900">{selectedLedgerContact.companyName || '—'}</strong>
                </div>
                <div>
                  <span className="text-crm-g500">تلفن تماس: </span>
                  <strong className="font-mono">
                    {toPersianDigits(selectedLedgerContact.mobile || selectedLedgerContact.phone || '—')}
                  </strong>
                </div>
                <div>
                  <span className="text-crm-g500">سقف اعتبار (واحد پروفایل): </span>
                  <strong className="tabular-nums">
                    {formatPersianNumber(selectedLedgerContact.paymentProfile?.creditLimit || 0)} · واحد ثبت نشده
                  </strong>
                </div>
              </div>

              <p className="mb-2 text-[10px] text-crm-g600">مبالغ کارتکس به ریال نرمال شده‌اند (هر تومان = ۱۰ ریال).{ledgerData.unclassifiedCurrencyCount > 0 && ` ${toPersianDigits(ledgerData.unclassifiedCurrencyCount)} سند به‌علت واحد نامشخص در جمع وارد نشده است.`}</p>
              {/* Ledger Table */}
              <table className="w-full text-right text-xs border-collapse border border-crm-g800">
                <thead>
                  <tr className="bg-crm-g100 border-b border-crm-g800 font-bold">
                    <th className="border border-crm-g400 py-2 px-2 w-10 text-center">ردیف</th>
                    <th className="border border-crm-g400 py-2 px-2">تاریخ</th>
                    <th className="border border-crm-g400 py-2 px-2">نوع سند</th>
                    <th className="border border-crm-g400 py-2 px-2">شماره سند</th>
                    <th className="border border-crm-g400 py-2 px-2">شرح عملیات</th>
                    <th className="border border-crm-g400 py-2 px-2">بدهکار (ریال)</th>
                    <th className="border border-crm-g400 py-2 px-2">بستانکار (ریال)</th>
                    <th className="border border-crm-g400 py-2 px-2">مانده (ریال)</th>
                  </tr>
                </thead>
                <tbody>
                  {ledgerData.rows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-6 text-center text-crm-g500">
                        گردش مالی ثبت نشده است.
                      </td>
                    </tr>
                  ) : (
                    ledgerData.rows.map((r) => (
                      <tr key={r.id} className="border-b border-crm-g300">
                        <td className="border border-crm-g300 py-2 px-2 text-center font-mono">
                          {toPersianDigits(r.rowNum)}
                        </td>
                        <td className="border border-crm-g300 py-2 px-2 font-mono">{toPersianDigits(r.date)}</td>
                        <td className="border border-crm-g300 py-2 px-2 font-semibold">{r.docType}</td>
                        <td className="border border-crm-g300 py-2 px-2 font-mono">{r.docNumber}</td>
                        <td className="border border-crm-g300 py-2 px-2">{r.description}</td>
                        <td className="border border-crm-g300 py-2 px-2 tabular-nums font-bold">
                          {r.debit > 0 ? formatPersianNumber(r.debit) : '۰'}
                        </td>
                        <td className="border border-crm-g300 py-2 px-2 tabular-nums font-bold">
                          {r.credit > 0 ? formatPersianNumber(r.credit) : '۰'}
                        </td>
                        <td className="border border-crm-g300 py-2 px-2 tabular-nums font-extrabold">
                          {formatPersianNumber(Math.abs(r.runningBalance))}{' '}
                          ({r.runningBalance > 0 ? 'بدهکار' : r.runningBalance < 0 ? 'بستانکار' : 'تسویه'})
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot>
                  <tr className="bg-crm-g100 font-extrabold border-t-2 border-crm-g800">
                    <td colSpan={5} className="border border-crm-g400 py-2.5 px-3 text-left">
                      جمع کل گردش و مانده نهایی کارتکس مشتری:
                    </td>
                    <td className="border border-crm-g400 py-2.5 px-2 tabular-nums text-crm-danger">
                      {formatPersianNumber(ledgerData.totalDebit)}
                    </td>
                    <td className="border border-crm-g400 py-2.5 px-2 tabular-nums text-crm-success">
                      {formatPersianNumber(ledgerData.totalCredit)}
                    </td>
                    <td className="border border-crm-g400 py-2.5 px-2 tabular-nums">
                      {formatPersianNumber(Math.abs(ledgerData.netBalance))}{' '}
                      ({ledgerData.netBalance > 0 ? 'بدهکار' : ledgerData.netBalance < 0 ? 'بستانکار' : 'تسویه'})
                    </td>
                  </tr>
                </tfoot>
              </table>

              {/* Signatures */}
              <div className="grid grid-cols-2 gap-6 pt-4">
                <div className="border border-crm-g400 rounded-lg p-4 min-h-[110px] flex flex-col justify-between">
                  <div className="font-bold text-crm-g700">مهر و امضای واحد مالی فروشنده ({seller?.name})</div>
                  {seller?.stampImageDataUrl && (
                    <img
                      src={seller.stampImageDataUrl}
                      alt="مهر و امضای شرکت"
                      className="h-16 w-auto object-contain self-center"
                    />
                  )}
                  <div className="text-[10px] text-crm-g400">تایید صورت‌حساب معین</div>
                </div>
                <div className="border border-crm-g400 rounded-lg p-4 min-h-[110px] flex flex-col justify-between">
                  <div className="font-bold text-crm-g700">تایید، مهر و امضای مشتری ({selectedLedgerContact.name})</div>
                  <div className="text-[10px] text-crm-g400">تطبیق و تایید مانده حساب</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Payment Modal */}
      {showPayModal && (
        <div className="fixed inset-0 bg-crm-g900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-crm-g200 w-full max-w-md overflow-hidden">
            <div className="px-4 py-3 bg-[#2E2F33] text-white flex justify-between items-center">
              <span className="text-sm font-bold">ثبت پرداخت جدید</span>
              <button type="button" onClick={() => setShowPayModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleRecordPayment} className="p-4 space-y-3 text-xs">
              <select
                value={payOrderId}
                onChange={(e) => {
                  setPayOrderId(e.target.value);
                  const found = orders.find((o: any) => o.id === e.target.value);
                  if (found) {
                    setPayAmount(found.payableAmount || 0);
                    setPayCurrency(found.currency === 'IRR' || found.currency === 'TOMAN' ? found.currency : '');
                  } else {
                    setPayCurrency('');
                  }
                }}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
              >
                <option value="">سفارش مرتبط (اختیاری)</option>
                {orders.map((o: any) => (
                  <option key={o.id} value={o.id}>
                    {o.orderNumber} — {o.customerName} ({formatCurrency(o.payableAmount, o.currency)})
                  </option>
                ))}
              </select>

              <select
                aria-label="واحد پول پرداخت"
                required
                value={payCurrency}
                onChange={(e) => setPayCurrency(e.target.value as 'IRR' | 'TOMAN' | '')}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
              >
                <option value="">واحد پول پرداخت را انتخاب کنید</option>
                <option value="IRR">ریال (IRR)</option>
                <option value="TOMAN">تومان (TOMAN)</option>
              </select>
              <p className="text-[11px] text-crm-g500">واحد پول باید برای پرداخت دستی یا سفارش فاقد ارز، صریحاً انتخاب شود.</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPayMode('single')}
                  className={`flex-1 py-1.5 rounded border font-semibold cursor-pointer ${
                    payMode === 'single' ? 'bg-[#E56B1E] text-white border-crm-brand-hover' : 'border-crm-g300'
                  }`}
                >
                  پرداخت تک‌روشی
                </button>
                <button
                  type="button"
                  onClick={() => setPayMode('mixed')}
                  className={`flex-1 py-1.5 rounded border font-semibold cursor-pointer ${
                    payMode === 'mixed' ? 'bg-[#E56B1E] text-white border-crm-brand-hover' : 'border-crm-g300'
                  }`}
                >
                  پرداخت ترکیبی
                </button>
              </div>

              {payMode === 'single' ? (
                <>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as any)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
                  >
                    <option value="" disabled>روش پرداخت را انتخاب کنید</option>
                    <option value="bank_transfer">کارت‌به‌کارت / حواله</option>
                    <option value="cash">نقدی</option>
                    <option value="check">چکی</option>
                    <option value="credit">اعتباری</option>
                    <option value="installment">اقساطی</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    placeholder="مبلغ پرداخت *"
                    value={payAmount}
                    onChange={(e) => setPayAmount(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-lg tabular-nums"
                    required
                  />
                </>
              ) : (
                <div className="space-y-2">
                  {payLegs.map((leg, i) => (
                    <div key={i} className="grid grid-cols-2 gap-2">
                      <select
                        value={leg.method}
                        onChange={(e) =>
                          setPayLegs((prev) =>
                            prev.map((l, idx) => (idx === i ? { ...l, method: e.target.value } : l))
                          )
                        }
                        className="px-2 py-1.5 border border-crm-g300 rounded bg-white"
                      >
                        <option value="">انتخاب روش</option>
                        <option value="cash">نقدی</option>
                        <option value="bank_transfer">حواله بانکی</option>
                        <option value="check">چک</option>
                        <option value="credit">اعتباری</option>
                      </select>
                      <input
                        type="number"
                        min={0}
                        placeholder="مبلغ"
                        value={leg.amount}
                        onChange={(e) =>
                          setPayLegs((prev) =>
                            prev.map((l, idx) =>
                              idx === i ? { ...l, amount: Number(e.target.value) } : l
                            )
                          )
                        }
                        className="px-2 py-1.5 border border-crm-g300 rounded tabular-nums"
                      />
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => setPayLegs((prev) => [...prev, { method: '', amount: 0 }])}
                    className="text-crm-brand-hover font-semibold cursor-pointer"
                  >
                    + افزودن بخش پرداخت
                  </button>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="شماره پیگیری / فیش"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg font-mono"
                />
                <input
                  type="text"
                  placeholder="نام بانک"
                  value={payBank}
                  onChange={(e) => setPayBank(e.target.value)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPayModal(false)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#E56B1E] text-white font-bold rounded-lg cursor-pointer"
                >
                  ثبت پرداخت
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cheque Modal */}
      {showChequeModal && (
        <div className="fixed inset-0 bg-crm-g900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-crm-g200 w-full max-w-md overflow-hidden">
            <div className="px-4 py-3 bg-[#2E2F33] text-white flex justify-between items-center">
              <span className="text-sm font-bold">ثبت چک / قسط</span>
              <button type="button" onClick={() => setShowChequeModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateCheque} className="p-4 space-y-3 text-xs">
              <select
                required
                value={chContactId}
                onChange={(e) => {setChContactId(e.target.value);setChOrderId('');}}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
              >              <select value={chOrderId} onChange={e=>setChOrderId(e.target.value)} className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white">
                <option value="">چک مستقل از سفارش (در تسویه سفارش منظور نمی‌شود)</option>
                {orders.filter((order:any)=>order.contactId===chContactId).map((order:any)=><option key={order.id} value={order.id}>{order.orderNumber}</option>)}
              </select>

                <option value="">انتخاب مشتری *</option>
                {bootstrap.contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={chKind}
                  onChange={(e) => setChKind(e.target.value as any)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg bg-white"
                >
                  <option value="cheque">چک</option>
                  <option value="installment">قسط</option>
                </select>
                <input
                  type="text"
                  placeholder="تاریخ سررسید (1404/03/15)"
                  value={chDueDate}
                  onChange={(e) => setChDueDate(e.target.value)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="شماره چک"
                  value={chNumber}
                  onChange={(e) => setChNumber(e.target.value)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg font-mono"
                />
                <input
                  type="text"
                  placeholder="شناسه صیادی"
                  value={chSayyad}
                  onChange={(e) => setChSayyad(e.target.value)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="نام بانک"
                  value={chBank}
                  onChange={(e) => setChBank(e.target.value)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg"
                />
                <input
                  type="number"
                  min={1}
                  placeholder={orders.find((order:any)=>order.id===chOrderId)?.currency === 'IRR' ? "مبلغ (ریال) *" : "مبلغ (تومان) *"}
                  value={chAmount}
                  onChange={(e) => setChAmount(Number(e.target.value))}
                  className="px-3 py-2 border border-crm-g300 rounded-lg tabular-nums"
                  required
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowChequeModal(false)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#E56B1E] text-white font-bold rounded-lg cursor-pointer"
                >
                  ثبت
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
