type OfficialProforma = {
  source: string;
  type: string;
  id: string;
  customerCode: string;
  currency: string;
  relatedInquiryReference?: string;
  dueDate?: string | null;
};

const documentStates = new Set(["answered", "approved", "rejected", "expired", "converted_to_order"]);

/** The UI only presents a document already published for the active customer's exact request. */
export function resolveCustomerProforma<T extends OfficialProforma>(
  quote: { id: string; customerId?: string; status: string; sepidarDocument?: T | null },
  sessionCustomerId?: string,
  now = Date.now(),
) {
  const d = quote.sepidarDocument;
  const document = sessionCustomerId && quote.customerId === sessionCustomerId
    && documentStates.has(quote.status) && d && d.source === "sepidar" && d.type === "proforma"
    && d.id && d.customerCode && d.relatedInquiryReference === quote.id
    && (d.currency === "IRR" || d.currency === "TOMAN") ? d : null;
  let status = quote.status;
  if (!document || !["answered", "approved"].includes(status)) return { document, status, actionable: false };
  const date = document.dueDate || "";
  const expiry = /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? Date.parse(date + "T23:59:59+03:30")
    : Date.parse(date);
  if (!Number.isFinite(expiry)) status = "awaiting_validity";
  else if (expiry <= now) status = "expired";
  return { document, status, actionable: status === "answered" || status === "approved" };
}
