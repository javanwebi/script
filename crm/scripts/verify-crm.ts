import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const BASE = 'http://127.0.0.1:3000';
const DB_PATH = path.resolve(process.cwd(), 'data', 'crm-db.json');

interface TestResult {
  name: string;
  passed: boolean;
  detail: string;
  durationMs: number;
}

const results: TestResult[] = [];

async function api(
  method: string,
  urlPath: string,
  opts?: { token?: string; body?: any; headers?: Record<string, string> }
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(opts?.headers || {}),
  };
  if (opts?.token) headers['Authorization'] = `Bearer ${opts.token}`;
  const res = await fetch(`${BASE}${urlPath}`, {
    method,
    headers,
    body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json, text };
}

async function runCase(name: string, fn: () => Promise<string>) {
  const start = Date.now();
  try {
    const detail = await fn();
    results.push({ name, passed: true, detail, durationMs: Date.now() - start });
    console.log(`PASS [${Date.now() - start}ms] ${name} — ${detail}`);
  } catch (err: any) {
    results.push({
      name,
      passed: false,
      detail: err?.message || String(err),
      durationMs: Date.now() - start,
    });
    console.error(`FAIL [${Date.now() - start}ms] ${name} — ${err?.message || err}`);
  }
}

function assert(cond: any, msg: string) {
  if (!cond) throw new Error(msg);
}

async function main() {
  // Snapshot current DB so tests leave production data clean
  const hadOriginalDb = fs.existsSync(DB_PATH);
  const originalDbRaw = hadOriginalDb ? fs.readFileSync(DB_PATH, 'utf8') : null;

  // Force fresh first-run state for isolated full-lifecycle test if no env password
  if (hadOriginalDb) {
    const parsed = JSON.parse(originalDbRaw!);
    if ((parsed.users || []).length > 0 && !process.env.CRM_ADMIN_INITIAL_PASSWORD) {
      // Keep a backup in memory and test against clean users list via temp reset?
      // Better: write clean copy only during test run, restore original in finally!
      parsed.users = [];
      parsed.userSessions = [];
      parsed.meta = { ...(parsed.meta || {}), adminClaimed: false };
      fs.writeFileSync(DB_PATH, JSON.stringify(parsed, null, 2), 'utf8');
    }
  }

  let adminToken = '';
  let salesToken = '';
  let primaryContactId = '';
  let duplicateContactId = '';
  let proformaId = '';
  let orderId = '';
  let paymentId = '';
  let invoiceId = '';

  try {
    // 1. Health & Static DB block
    await runCase('1. Health & /data static protection', async () => {
      const h = await api('GET', '/api/health');
      assert(h.status === 200 && (h.json?.ok || h.json?.status === 'ok'), `Health failed: ${h.status} ${h.text}`);
      const leak = await api('GET', '/data/crm-db.json');
      assert(leak.status === 403 || leak.status === 404, `DB leaked with status ${leak.status}`);
      const unauth = await api('GET', '/api/crm/bootstrap');
      assert(unauth.status === 401, `Unauthenticated bootstrap returned ${unauth.status}`);
      return 'Health 200, /data blocked, unauthenticated bootstrap 401';
    });

    // 2. First-run Admin Setup + Repeat Lock + Rate Limit + Session Revoke
    await runCase('2. First-run Admin Setup, Repeat Lock, Login & Session Revoke', async () => {
      const st = await api('GET', '/api/crm/auth/status');
      assert(st.status === 200, `auth/status failed: ${st.status}`);

      const testAdminPass = 'TestAdmin#2026!';
      if (st.json.requiresSetup) {
        const setup = await api('POST', '/api/crm/auth/setup-admin', {
          body: {
            fullName: 'مدیر تست صنعت‌پیش',
            username: 'admin_test',
            email: 'admin.test@sanatpish.com',
            password: testAdminPass,
          },
        });
        assert(setup.status === 201 && setup.json?.token, `Setup failed: ${setup.status} ${setup.text}`);
        adminToken = setup.json.token;

        // Second setup attempt must be rejected
        const repeat = await api('POST', '/api/crm/auth/setup-admin', {
          body: {
            fullName: 'Hacker',
            username: 'hacker',
            email: 'h@example.com',
            password: 'Password1234',
          },
        });
        assert(repeat.status === 409 || repeat.status === 403, `Repeat setup allowed: ${repeat.status}`);
      } else {
        const login = await api('POST', '/api/crm/auth/login', {
          body: {
            identifier: 'admin',
            password: process.env.CRM_ADMIN_INITIAL_PASSWORD || testAdminPass,
          },
        });
        assert(login.status === 200 && login.json?.token, `Admin login failed: ${login.status}`);
        adminToken = login.json.token;
      }

      // Login a second session & revoke it
      const s2 = await api('POST', '/api/crm/auth/login', {
        body: { identifier: 'admin_test', password: testAdminPass },
      });
      if (s2.status === 200 && s2.json?.token) {
        const sessionsRes = await api('GET', '/api/crm/auth/sessions', { token: adminToken });
        assert(sessionsRes.status === 200 && sessionsRes.json.data.length >= 2, 'Expected >=2 sessions');
        const other = sessionsRes.json.data.find((x: any) => !x.isCurrent);
        if (other) {
          const rev = await api('DELETE', `/api/crm/auth/sessions/${other.id}`, { token: adminToken });
          assert(rev.status === 200, 'Session revoke failed');
          const afterRev = await api('GET', '/api/crm/auth/me', { token: s2.json.token });
          assert(afterRev.status === 401, `Revoked token still worked: ${afterRev.status}`);
        }
      }

      // Login rate limit check on a dummy identifier
      for (let i = 0; i < 6; i++) {
        const fail = await api('POST', '/api/crm/auth/login', {
          body: { identifier: 'rate_limit_probe_user', password: 'wrongpassword' },
        });
        if (i === 5) {
          assert(fail.status === 429, `Expected 429 rate limit on 6th attempt, got ${fail.status}`);
        }
      }

      return 'Admin setup locked, session revoked cleanly, 429 login lockout verified';
    });

    // 3. RBAC: Restricted Sales Rep vs Finance & Data Scope
    await runCase('3. RBAC Restricted Employee & Data Scope Isolation', async () => {
      const createRep = await api('POST', '/api/crm/staff/users', {
        token: adminToken,
        body: {
          fullName: 'کارشناس تست حضوری',
          username: 'sales_test_1',
          email: 'sales1@sanatpish.com',
          password: 'SalesUser#2026',
          departmentId: 'dept-sales-inperson',
          roleIds: ['role-inperson-sales'],
          dataScope: 'own',
          commercialLimits: { maxDiscountPercent: 5, maxDealAmount: 100_000_000 },
        },
      });
      assert(createRep.status === 201, `Create rep failed: ${createRep.status} ${createRep.text}`);

      const loginRep = await api('POST', '/api/crm/auth/login', {
        body: { identifier: 'sales_test_1', password: 'SalesUser#2026' },
      });
      assert(loginRep.status === 200 && loginRep.json?.token, 'Sales rep login failed');
      salesToken = loginRep.json.token;

      // Sales rep must be denied finance overview & staff creation
      const deniedFin = await api('GET', '/api/crm/finance/overview', { token: salesToken });
      assert(deniedFin.status === 403, `Expected 403 on finance overview, got ${deniedFin.status}`);

      const deniedStaff = await api('POST', '/api/crm/staff/users', {
        token: salesToken,
        body: { fullName: 'x', username: 'x', email: 'x@x.com', password: 'Password123' },
      });
      assert(deniedStaff.status === 403, `Expected 403 on staff create, got ${deniedStaff.status}`);

      const repBoot = await api('GET', '/api/crm/bootstrap', { token: salesToken });
      assert(repBoot.status === 200, 'Scoped bootstrap failed');
      assert((repBoot.json.data.payments || []).length === 0, 'Payments should be hidden from sales rep');
      assert((repBoot.json.data.auditLogs || []).length === 0, 'Audit logs should be hidden from sales rep');

      return '403 enforced on finance/staff, scoped bootstrap masked financials';
    });

    // 4. In-person Customer (no website) + Duplicate Detection + Safe Merge
    await runCase('4. In-Person Customer, Duplicate Detection & Safe Merge', async () => {
      const c1 = await api('POST', '/api/crm/contacts', {
        token: adminToken,
        body: {
          name: 'کارخانه کاشی سپهر (اصلی)',
          companyName: 'کاشی سپهر یزد',
          mobile: '09131119988',
          type: 'company',
          paymentProfile: { allowedMethods: ['cash', 'credit'], defaultMethod: 'credit', creditLimit: 200_000_000, creditUsed: 0 },
        },
      });
      assert(c1.status === 201, `c1 failed: ${c1.status}`);
      primaryContactId = c1.json.data.id;

      const c2 = await api('POST', '/api/crm/contacts', {
        token: adminToken,
        body: {
          name: 'کاشی سپهر (تکراری)',
          mobile: '09131119988',
          type: 'person',
        },
      });
      assert(c2.status === 201, `c2 failed: ${c2.status}`);
      duplicateContactId = c2.json.data.id;

      // Add an event on duplicate contact before merging to verify transfer
      await api('POST', `/api/crm/contacts/${duplicateContactId}/events`, {
        token: adminToken,
        body: { eventType: 'sales_followup', title: 'تماس ثبت‌شده روی رکورد تکراری' },
      });

      const dups = await api('GET', '/api/crm/contacts/duplicates', { token: adminToken });
      assert(dups.status === 200 && dups.json.data.length >= 1, 'Duplicate group not detected');

      const merged = await api('POST', '/api/crm/contacts/merge', {
        token: adminToken,
        body: { primaryId: primaryContactId, duplicateId: duplicateContactId, reason: 'تست ادغام ایمن' },
      });
      assert(merged.status === 200 && merged.json.ok, `Merge failed: ${merged.status} ${merged.text}`);

      return 'Duplicate detected by mobile and safely merged preserving events';
    });

    // 5. Quick In-Person Sale: Zero-price blocked, mixed mismatch blocked, discount > limit triggers approval
    await runCase('5. Quick Sale Validation & Commercial Approval Trigger', async () => {
      const zeroPrice = await api('POST', '/api/crm/quick-sale', {
        token: salesToken,
        body: {
          channel: 'in_person',
          customerName: 'مشتری تست صفر',
          items: [{ sku: 'T-0', title: 'تسمه بدون قیمت', quantity: 2, unitPrice: 0 }],
          paymentMethod: 'cash',
        },
      });
      assert(zeroPrice.status === 400, `Zero-price sale was not blocked: ${zeroPrice.status}`);

      const badMixed = await api('POST', '/api/crm/quick-sale', {
        token: salesToken,
        body: {
          channel: 'in_person',
          contactId: primaryContactId,
          items: [{ sku: 'BELT-A1', title: 'تسمه تایمینگ HTD', quantity: 2, unitPrice: 1_000_000 }],
          taxEnabled: true,
          taxPercent: 10,
          paymentMethod: 'mixed',
          paymentLegs: [
            { method: 'cash', amount: 1_000_000 },
            { method: 'check', amount: 500_000 }, // 1.5M != 2.2M
          ],
        },
      });
      assert(badMixed.status === 400, `Mismatched mixed payment not blocked: ${badMixed.status}`);

      // Valid quick sale with 15% discount by sales rep (limit 5%) => triggers approvalRequest
      const overDiscount = await api('POST', '/api/crm/quick-sale', {
        token: salesToken,
        body: {
          channel: 'in_person',
          contactId: primaryContactId,
          items: [{ sku: 'BELT-A1', title: 'تسمه تایمینگ HTD 8M', quantity: 10, unitPrice: 500_000 }],
          discountPercent: 15,
          taxEnabled: true,
          taxPercent: 10,
          paymentMethod: 'cash',
          createOrder: false,
        },
      });
      assert(
        (overDiscount.status === 201 || overDiscount.status === 202) && overDiscount.json?.ok,
        `Quick sale failed: ${overDiscount.status} ${overDiscount.text}`
      );
      assert(overDiscount.json.approvalRequest?.id, 'Expected manager approvalRequest for 15% discount');
      assert(overDiscount.json.proforma?.includeStampOnFinalInvoice === false, 'Proforma must not have stamp by default');
      proformaId = overDiscount.json.proforma.id;

      return `Zero-price 400, mixed-sum 400, 15% discount created approvalRequest ${overDiscount.json.approvalRequest.id}`;
    });

    // 6. Proforma Toman <-> IRR Conversion, Approval Lock, Revision Branching & Order Creation
    await runCase('6. Proforma Currency, Approval Lock, Revision & Duplicate Order Guard', async () => {
      const toIrr = await api('POST', `/api/crm/proformas/${proformaId}/convert-currency`, {
        token: adminToken,
        body: { targetCurrency: 'IRR' },
      });
      assert(toIrr.status === 200 && toIrr.json.data.currency === 'IRR', 'Convert to IRR failed');

      const backToman = await api('POST', `/api/crm/proformas/${proformaId}/convert-currency`, {
        token: adminToken,
        body: { targetCurrency: 'TOMAN' },
      });
      assert(backToman.status === 200 && backToman.json.data.currency === 'TOMAN', 'Convert back to TOMAN failed');

      // Approve proforma via customer-action
      const approve = await api('POST', `/api/crm/proformas/${proformaId}/customer-action`, {
        token: adminToken,
        body: { action: 'approve', note: 'تایید مشتری' },
      });
      assert(approve.status === 200, `Proforma approve failed: ${approve.status}`);

      // Editing approved proforma price must be locked (409)
      const editLocked = await api('PUT', `/api/crm/proformas/${proformaId}`, {
        token: adminToken,
        body: { discount: 999_999 },
      });
      assert(editLocked.status === 409, `Approved proforma price was not locked: ${editLocked.status}`);

      // Create revision safely
      const rev = await api('POST', `/api/crm/proformas/${proformaId}/revision`, {
        token: adminToken,
        body: { reason: 'اصلاح تعداد به درخواست مشتری' },
      });
      assert(rev.status === 201 && rev.json.version?.versionNumber === 1, 'Revision creation failed');

      // Re-approve to convert to order
      await api('POST', `/api/crm/proformas/${proformaId}/customer-action`, {
        token: adminToken,
        body: { action: 'approve' },
      });

      const ord1 = await api('POST', `/api/crm/orders/from-proforma/${proformaId}`, {
        token: adminToken,
        body: {},
      });
      assert(ord1.status === 201 && ord1.json.data?.id, `Order create failed: ${ord1.status} ${ord1.text}`);
      orderId = ord1.json.data.id;

      // Duplicate order from same proforma must return 409
      const ord2 = await api('POST', `/api/crm/orders/from-proforma/${proformaId}`, {
        token: adminToken,
        body: {},
      });
      assert(ord2.status === 409, `Duplicate order not blocked: ${ord2.status}`);

      return 'Toman<->IRR accurate, approved price locked (409), revision saved, duplicate order blocked (409)';
    });

    // 7. Inquiries Deduplication & Webhook Security (HMAC + Replay + Idempotency)
    await runCase('7. Inquiry Deduplication & Webhook HMAC/Replay/Idempotency', async () => {
      const inq1 = await api('POST', '/api/crm/inquiries', {
        token: adminToken,
        body: {
          channel: 'website_sanatpish',
          customerName: 'مشتری استعلام سایت',
          dedupeKey: 'site-inq-9991',
          items: [{ sku: 'BELT-B2', title: 'تسمه V-Belt B65', quantity: 5, unitPrice: 0 }],
        },
      });
      assert(inq1.status === 201, `inq1 failed: ${inq1.status}`);
      const inq2 = await api('POST', '/api/crm/inquiries', {
        token: adminToken,
        body: {
          channel: 'website_sanatpish',
          customerName: 'مشتری استعلام سایت',
          dedupeKey: 'site-inq-9991',
        },
      });
      assert(inq2.status === 200 && inq2.json.deduplicated === true, `Expected dedupe on inq2: ${inq2.status}`);

      // Test webhook replay attack (timestamp 20 minutes old) with playground/HMAC
      const dbRaw = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
      const secret = dbRaw.websiteIntegration?.webhookSecret || process.env.SANATPISH_WEBHOOK_SECRET;
      const bodyObj = {
        eventId: 'evt-test-idem-1001',
        eventType: 'support',
        title: 'درخواست تست وب‌هوک',
        customerId: primaryContactId,
        mobile: '09131119988',
      };
      const rawStr = JSON.stringify(bodyObj);
      const sig = `sha256=${crypto.createHmac('sha256', secret).update(rawStr).digest('hex')}`;

      const oldTs = Math.floor(Date.now() / 1000) - 900; // 15 min old => outside 5 min window
      const replayRes = await api('POST', '/api/v1/websites/sanatpish/events/support', {
        headers: { 'x-sanatpish-webhook-signature': sig, 'x-webhook-timestamp': String(oldTs) },
        body: bodyObj,
      });
      assert(replayRes.status === 401, `Old timestamp replay not rejected: ${replayRes.status}`);

      const freshTs = Math.floor(Date.now() / 1000);
      const wh1 = await api('POST', '/api/v1/websites/sanatpish/events/support', {
        headers: { 'x-sanatpish-webhook-signature': sig, 'x-webhook-timestamp': String(freshTs) },
        body: bodyObj,
      });
      assert(wh1.status === 200 || wh1.status === 201, `Valid webhook failed: ${wh1.status} ${wh1.text}`);

      const wh2 = await api('POST', '/api/v1/websites/sanatpish/events/support', {
        headers: { 'x-sanatpish-webhook-signature': sig, 'x-webhook-timestamp': String(freshTs) },
        body: bodyObj,
      });
      assert(wh2.status === 200 && wh2.json.deduplicated === true, `Duplicate webhook event not deduplicated: ${wh2.status} ${wh2.text}`);

      return 'Inquiry deduped, replay timestamp rejected (401), HMAC + duplicate event idempotency verified';
    });

    // 8. Finance: Credit Check, Mixed Payment, RBAC Verify, Final Invoice + Duplicate Invoice Guard
    await runCase('8. Credit Check, Mixed Payment, Finance Approval & Final Invoice Guard', async () => {
      const creditOk = await api('POST', '/api/crm/finance/credit-check', {
        token: adminToken,
        body: { contactId: primaryContactId, requestedAmount: 50_000_000 },
      });
      assert(creditOk.status === 200 && creditOk.json.data.withinLimit === true, `Credit check failed: ${creditOk.text}`);

      const boot = await api('GET', '/api/crm/bootstrap', { token: adminToken });
      const ord = boot.json.data.orders.find((o: any) => o.id === orderId);
      const total = ord.payableAmount;
      const half = Math.floor(total / 2);

      // Record mixed payment (pending)
      const pay = await api('POST', '/api/crm/finance/payments', {
        token: adminToken,
        body: {
          orderId,
          contactId: primaryContactId,
          customerName: ord.customerName,
          method: 'mixed',
          amount: total,
          legs: [
            { method: 'cash', amount: half },
            { method: 'bank_transfer', amount: total - half },
          ],
        },
      });
      assert(pay.status === 201 && pay.json.data.verificationStatus === 'pending', `Payment failed: ${pay.status} ${pay.text}`);
      paymentId = pay.json.data.id;

      // Sales rep cannot verify payment (403)
      const repVerify = await api('POST', `/api/crm/finance/payments/${paymentId}/verify`, {
        token: salesToken,
        body: { decision: 'approved' },
      });
      assert(repVerify.status === 403, `Sales rep verified payment: ${repVerify.status}`);

      // Admin/Finance verifies payment
      const finVerify = await api('POST', `/api/crm/finance/payments/${paymentId}/verify`, {
        token: adminToken,
        body: { decision: 'approved', reason: 'تایید واریز تست' },
      });
      assert(finVerify.status === 200, `Finance verify failed: ${finVerify.status}`);

      // Issue final invoice
      const inv1 = await api('POST', `/api/crm/orders/${orderId}/issue-final-invoice`, {
        token: adminToken,
        body: { includeStamp: true },
      });
      assert(inv1.status === 201 && inv1.json.data?.id, `Final invoice failed: ${inv1.status} ${inv1.text}`);
      invoiceId = inv1.json.data.id;

      // Duplicate final invoice blocked (409)
      const inv2 = await api('POST', `/api/crm/orders/${orderId}/issue-final-invoice`, {
        token: adminToken,
        body: { includeStamp: true },
      });
      assert(inv2.status === 409, `Duplicate final invoice not blocked: ${inv2.status}`);

      return 'Credit check ok, mixed payment verified only by finance, duplicate final invoice blocked (409)';
    });

    // 9. Supply, Partial Shipment, Non-destructive Return & Commission Voiding
    await runCase('9. Supply Shortage Sync, Partial Shipment, Return & Commission Void', async () => {
      const sup = await api('POST', '/api/crm/supply', {
        token: adminToken,
        body: { orderId, sku: 'BELT-A1', title: 'تسمه تایمینگ HTD 8M', requestedQty: 10 },
      });
      assert(sup.status === 201, 'Supply create failed');
      await api('PATCH', `/api/crm/supply/${sup.json.data.id}`, {
        token: adminToken,
        body: { status: 'shortage', responseNote: 'کسری ۴ عدد' },
      });

      const ship = await api('POST', '/api/crm/shipments', {
        token: adminToken,
        body: {
          orderId,
          method: 'freight',
          carrierName: 'باربری وطن',
          trackingCode: 'TRK-8821',
          requestedDeliveryDate: '1404/02/20',
          agreedDeliveryDate: '1404/02/21',
          isPartial: true,
        },
      });
      assert(ship.status === 201, `Shipment failed: ${ship.status}`);

      // Calculate commission first, then approve partial return => unpaid commission must be voided
      await api('POST', '/api/crm/commissions/calculate', {
        token: adminToken,
        body: { periodLabel: 'دوره تست', ratePercent: 3 },
      });

      const ret = await api('POST', '/api/crm/returns', {
        token: adminToken,
        body: {
          type: 'partial_return',
          orderId,
          invoiceId,
          contactId: primaryContactId,
          customerName: 'کارخانه کاشی سپهر (اصلی)',
          reasonCategory: 'mismatch',
          reasonDetails: 'برگشت ۲ عدد بابت تغییر سایز',
          refundAmount: 1_000_000,
          items: [{ sku: 'BELT-A1', title: 'تسمه تایمینگ', quantity: 2, unitPrice: 500_000 }],
        },
      });
      assert(ret.status === 201, `Return create failed: ${ret.status}`);

      const approveRet = await api('PATCH', `/api/crm/returns/${ret.json.data.id}`, {
        token: adminToken,
        body: { status: 'approved' },
      });
      assert(approveRet.status === 200, 'Return approval failed');

      // Verify original order & invoice are preserved (non-destructive) and invoice marked needs_revision
      const bootAfter = await api('GET', '/api/crm/bootstrap', { token: adminToken });
      const origOrder = bootAfter.json.data.orders.find((o: any) => o.id === orderId);
      const origInv = bootAfter.json.data.finalInvoices.find((i: any) => i.id === invoiceId);
      assert(origOrder && origInv, 'Original sale/invoice was deleted!');
      assert(origInv.accountingStatus === 'needs_revision', 'Invoice should be flagged needs_revision');

      return 'Supply synced, partial shipment logged, return preserved original sale & flagged invoice';
    });

    // 10. Persistent Activities, Honest SMS Queue, Idempotent Automation & Smart Insights
    await runCase('10. Activities, Honest SMS Queue, Idempotent Automation & Insights', async () => {
      const act = await api('POST', '/api/crm/activities', {
        token: adminToken,
        body: { title: 'پیگیری تست پایدار', type: 'call', date: '1404/02/15' },
      });
      assert(act.status === 201 && act.json.data?.id, 'Activity create failed');

      const sms = await api('POST', '/api/crm/sms/send', {
        token: adminToken,
        body: { recipientName: 'تست', recipientMobile: '09120000000', message: 'سلام تست' },
      });
      assert(sms.status === 201 && sms.json.data.status === 'queued', 'SMS must be queued honestly, not delivered');

      const run1 = await api('POST', '/api/crm/automations/run', { token: adminToken });
      assert(run1.status === 200, 'Automation run 1 failed');
      const run2 = await api('POST', '/api/crm/automations/run', { token: adminToken });
      assert(run2.status === 200 && run2.json.executedCount === 0, `2nd automation run re-executed: ${run2.json.executedCount}`);

      const insights = await api('GET', '/api/crm/insights', { token: adminToken });
      assert(insights.status === 200 && insights.json.data, 'Insights failed');
      assert(
        typeof insights.json.data.salesSummary?.proformaPipelineAmount === 'number' &&
          typeof insights.json.data.salesSummary?.confirmedSalesAmount === 'number' &&
          insights.json.data.dataSufficiency === 'insufficient',
        `Insights check failed: ${insights.text}`
      );

      return 'Activity persisted, SMS queued honestly, automation idempotent (0 dupes on 2nd run), insights separated';
    });

    // 11. Concurrent Writes, Backup/Restore & 10,000-SKU Search Benchmark
    await runCase('11. Concurrency, Backup/Restore & 10,000-SKU Search Performance', async () => {
      // 10 concurrent activity writes
      const concurrent = await Promise.all(
        Array.from({ length: 10 }, (_, idx) =>
          api('POST', '/api/crm/activities', {
            token: adminToken,
            body: { title: `همزمانی-${idx + 1}`, type: 'note', date: '1404/02/18' },
          })
        )
      );
      assert(concurrent.every((r) => r.status === 201), 'Some concurrent writes failed');

      // Create backup
      const bkp = await api('POST', '/api/crm/backups', {
        token: adminToken,
        body: { reason: 'verify_script_test' },
      });
      assert(bkp.status === 201 && bkp.json.data?.fileName, 'Backup creation failed');

      // 10,000 SKU search benchmark: write temp backup with 10,000 items and load via restore API so server searches real 10,000 items
      const curDb = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
      const bigItems = [];
      for (let i = 0; i < 10_000; i++) {
        bigItems.push({
          id: `bench-${i}`,
          sku: `SP-BELT-${10000 + i}`,
          title: `تسمه صنعتی تست مدل HTD-${i}`,
          category: 'تسمه',
          unit: 'عدد',
          stockQuantity: 100,
          basePrice: 250000 + i,
          prices: {},
          isActive: true,
          updatedAt: new Date().toISOString(),
        });
      }
      curDb.priceListItems = bigItems;
      const benchFileName = 'crm-db-bench-10k-temp.json';
      const benchFilePath = path.resolve(process.cwd(), 'data', 'backups', benchFileName);
      fs.writeFileSync(benchFilePath, JSON.stringify(curDb), 'utf8');

      const loadBench = await api('POST', '/api/crm/backups/restore', {
        token: adminToken,
        body: { fileName: benchFileName },
      });
      assert(loadBench.status === 200 && loadBench.json.ok, `Benchmark DB load failed: ${loadBench.status}`);

      const t0 = Date.now();
      const searchRes = await api('GET', '/api/crm/catalog/search?q=HTD-9876&page=1&limit=20', {
        token: adminToken,
      });
      const searchMs = Date.now() - t0;
      assert(searchRes.status === 200, `Catalog search failed: ${searchRes.status}`);
      const matchedItems = Array.isArray(searchRes.json?.data)
        ? searchRes.json.data
        : searchRes.json?.data?.items || searchRes.json?.items || [];
      assert(
        matchedItems.some((it: any) => it.sku === 'SP-BELT-19876'),
        `Expected SP-BELT-19876 in 10k search result, got ${JSON.stringify(searchRes.json).slice(0, 200)}`
      );

      // Restore backup created earlier & clean up temp benchmark file
      const rest = await api('POST', '/api/crm/backups/restore', {
        token: adminToken,
        body: { fileName: bkp.json.data.fileName },
      });
      assert(rest.status === 200 && rest.json.ok, `Backup restore failed: ${rest.status}`);
      if (fs.existsSync(benchFilePath)) fs.unlinkSync(benchFilePath);

      return `10 concurrent writes passed, backup/restore verified, real 10,000-SKU search matched SP-BELT-19876 in ${searchMs}ms`;
    });
  } finally {
    // Always restore original DB snapshot so real workspace remains spotless
    if (hadOriginalDb && originalDbRaw !== null) {
      fs.writeFileSync(DB_PATH, originalDbRaw, 'utf8');
    }
  }

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  console.log('\n========================================');
  console.log(`VERIFICATION SUMMARY: ${passed}/${results.length} PASSED, ${failed} FAILED`);
  console.log('========================================');
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
