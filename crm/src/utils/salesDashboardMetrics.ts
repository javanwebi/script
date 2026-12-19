import type { CrmBootstrapData } from '../types';
import { formatJalaliDateClient } from './persian';

type AnyRow = Record<string, any>;
const CLOSED = new Set(['converted', 'cancelled', 'closed_lost', 'rejected', 'expired']);
const WEBSITE_CHANNELS = new Set(['website_sanatpish', 'sanatpish.com', 'website']);
const ACTIONABLE_INQUIRY_STATUSES = new Set(['new', 'reviewing', 'technical_check', 'supply_check', 'pricing', 'proforma_ready', 'revision_requested']);
const ACTIONABLE_WEBSITE_PROFORMA_STATUSES = new Set(['inquiry_new', 'proforma_draft', 'revision_requested', 'customer_approved']);

function text(value: unknown): string {
  return String(value ?? '').trim();
}

function isoTime(value: unknown): number | null {
  const raw = text(value);
  const dateParts = raw.match(/^(\d{4})[/-]\d{1,2}[/-]\d{1,2}/);
  if (dateParts && Number(dateParts[1]) < 1700) return null;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizedDigits(value: string): string {
  return value.replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
}

function jalaliDateKey(value: unknown): string | null {
  const raw = normalizedDigits(text(value));
  if (!raw) return null;
  const match = raw.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  if (!match) {
    const timestamp = isoTime(raw);
    return timestamp === null ? null : formatJalaliDateClient(new Date(timestamp)).replaceAll('-', '/');
  }
  const [, year, month, day] = match;
  if (Number(year) > 1700) {
    const timestamp = Date.parse(`${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}T12:00:00Z`);
    return Number.isFinite(timestamp) ? formatJalaliDateClient(new Date(timestamp)).replaceAll('-', '/') : null;
  }
  return `${year}/${month.padStart(2, '0')}/${day.padStart(2, '0')}`;
}

function sameJalaliDay(left: unknown, right: Date): boolean {
  const leftKey = jalaliDateKey(left);
  return Boolean(leftKey && leftKey === formatJalaliDateClient(right).replaceAll('-', '/'));
}

export interface SalesDashboardMetrics {
  websiteRequests: AnyRow[];
  inquiriesNeedingAction: AnyRow[];
  proformasNeedingAction: AnyRow[];
  followupsToday: AnyRow[];
  customersWithoutFollowup: AnyRow[];
  stagnantDeals: AnyRow[];
  expiringProformas: AnyRow[];
  ordersWithIssues: AnyRow[];
}

export function deriveSalesDashboardMetrics(bootstrap: CrmBootstrapData, now = new Date()): SalesDashboardMetrics {
  const inquiries = (bootstrap.inquiries || []) as AnyRow[];
  const proformas = (bootstrap.proformas || []) as AnyRow[];
  const websiteInquiryIds = new Set(inquiries
    .filter((inquiry) => WEBSITE_CHANNELS.has(text(inquiry.channel || inquiry.sourceSystem || inquiry.source).toLowerCase()))
    .flatMap((inquiry) => [text(inquiry.externalInquiryId), text(inquiry.externalId)].filter(Boolean)));

  const websiteRequests = [
    ...inquiries.filter((inquiry) =>
      WEBSITE_CHANNELS.has(text(inquiry.channel || inquiry.sourceSystem || inquiry.source).toLowerCase()) &&
      ACTIONABLE_INQUIRY_STATUSES.has(text(inquiry.status).toLowerCase())),
    ...proformas.filter((proforma) =>
      proforma.source === 'website_sanatpish' &&
      ACTIONABLE_WEBSITE_PROFORMA_STATUSES.has(text(proforma.status).toLowerCase()) &&
      !(proforma.externalInquiryId && websiteInquiryIds.has(text(proforma.externalInquiryId)))),
  ];

  const exactInquiryKeys = new Set(inquiries.flatMap((inquiry) => [text(inquiry.externalInquiryId), text(inquiry.externalId)].filter(Boolean)));
  const inquiriesNeedingAction = [
    ...inquiries.filter((inquiry) => !CLOSED.has(text(inquiry.status).toLowerCase()) &&
      ACTIONABLE_INQUIRY_STATUSES.has(text(inquiry.status).toLowerCase())),
    ...proformas.filter((proforma) => proforma.source === 'website_sanatpish' &&
      ACTIONABLE_WEBSITE_PROFORMA_STATUSES.has(text(proforma.status).toLowerCase()) &&
      !(proforma.externalInquiryId && exactInquiryKeys.has(text(proforma.externalInquiryId)))),
  ];
  const proformasNeedingAction = proformas.filter((proforma) =>
    ['inquiry_new', 'proforma_draft', 'revision_requested', 'proforma_sent', 'customer_approved'].includes(text(proforma.status).toLowerCase()));

  const activities = (bootstrap.activities || []) as AnyRow[];
  const followupsToday = activities.filter((activity) =>
    activity.isDone !== true && sameJalaliDay(activity.rawDate || activity.dueDate || activity.date, now));
  const openContactIds = new Set(activities
    .filter((activity) => activity.isDone !== true && text(activity.contactId))
    .map((activity) => text(activity.contactId)));
  const customersWithoutFollowup = (bootstrap.contacts || []).filter((contact) => !openContactIds.has(contact.id));

  const liveDeals = (bootstrap.deals || []).filter((deal) => !['Won', 'Lost'].includes(text(deal.status)));
  const stagnantDeals = liveDeals.filter((deal) => {
    const linkedActivities = activities.filter((activity) => activity.dealId === deal.id);
    const latestTouch = linkedActivities.reduce<number | null>((latest, activity) => {
      const time = isoTime(activity.rawDate || activity.dueDate || activity.createdAt || activity.date);
      return time !== null && (latest === null || time > latest) ? time : latest;
    }, null);
    const baseline = linkedActivities.length ? latestTouch : isoTime(deal.updatedAt) ?? isoTime(deal.createdAt);
    return baseline !== null && now.getTime() - baseline >= 14 * 24 * 60 * 60 * 1000;
  });

  const soon = now.getTime() + 24 * 60 * 60 * 1000;
  const expiringProformas = proformas.filter((proforma) => {
    if (text(proforma.status).toLowerCase() !== 'proforma_sent') return false;
    const expiry = isoTime(proforma.priceValidityDate);
    return expiry !== null && expiry > now.getTime() && expiry <= soon;
  });

  const orders = (bootstrap.orders || []) as AnyRow[];
  const delayedOrderIds = new Set((bootstrap.shipments || [])
    .filter((shipment: AnyRow) => ['delayed', 'failed', 'issue'].includes(text(shipment.status).toLowerCase()))
    .map((shipment: AnyRow) => text(shipment.orderId)).filter(Boolean));
  const ordersWithIssues = orders.filter((order) =>
    delayedOrderIds.has(text(order.id)) || ['delayed', 'delivery_issue', 'supply_issue'].includes(text(order.status).toLowerCase()) ||
    ['unpaid', 'pending_verification', 'partially_paid'].includes(text(order.financialStatus).toLowerCase()) ||
    ['pending_check', 'checking', 'shortage'].includes(text(order.supplyStatus).toLowerCase()));

  return {
    websiteRequests,
    inquiriesNeedingAction,
    proformasNeedingAction,
    followupsToday,
    customersWithoutFollowup,
    stagnantDeals,
    expiringProformas,
    ordersWithIssues,
  };
}
