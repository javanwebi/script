import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { projectCustomerCrmOrders } from "../src/utils/customerCrmOrders";
import { matchesQuoteFilter, matchesCustomerOrderFilter, parseCustomerOrderFilter, quoteDisplayStatus } from "../src/utils/customerOrderFilters";
import { readOrderDelivery, assertDeliveryDateNotPast } from "../server/db/orderDelivery";

test("quote and order filters cover pending, approved, paid, rejected and expired records", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  const ready = {status:"answered",priceValidityDate:"2026-12-08T12:00:00Z"};
  const expired = {...ready,priceValidityDate:"2026-12-07T10:00:00Z"};
  assert.equal(parseCustomerOrderFilter("quote_pending"),"quote_pending");
  assert.equal(parseCustomerOrderFilter("invalid"),"all");
  assert.equal(matchesQuoteFilter({status:"pending"},"quote_pending",now),true);
  assert.equal(matchesQuoteFilter(ready,"quote_ready",now),true);
  assert.equal(matchesQuoteFilter({...ready,status:"approved"},"quote_approved",now),true);
  assert.equal(quoteDisplayStatus(expired,now),"expired");
  assert.equal(matchesQuoteFilter(expired,"quote_ready",now),false);
  assert.equal(matchesQuoteFilter(expired,"closed",now),true);
  assert.equal(matchesQuoteFilter({status:"converted_to_order"},"all",now),false);
  assert.equal(matchesQuoteFilter({status:"converted_to_order"},"quote_history",now),true);
  assert.equal(matchesCustomerOrderFilter({status:"registered",paymentStatus:"pending_review"},"payment"),true);
  assert.equal(matchesCustomerOrderFilter({status:"processing",paymentStatus:"credit_approved"},"processing"),true);
  assert.equal(matchesCustomerOrderFilter({status:"processing",paymentStatus:"credit_rejected"},"closed"),true);
  assert.equal(matchesCustomerOrderFilter({status:"cancelled",paymentStatus:"paid"},"processing"),false);
});

test("delivery data is optional, validated and preserved without changing older request digests", () => {
  assert.deepEqual(readOrderDelivery({}),{});
  assert.deepEqual(readOrderDelivery({requestedDeliveryDate:"2026-12-08",deliveryLocation:{latitude:31.9,longitude:54.3},deliveryNotes:"  ورودی کارخانه  "}),{requestedDeliveryDate:"2026-12-08",deliveryLocation:{latitude:31.9,longitude:54.3},deliveryNotes:"ورودی کارخانه"});
  assert.throws(()=>readOrderDelivery({requestedDeliveryDate:"2026-02-30"}),/تاریخ/);
  assert.throws(()=>readOrderDelivery({deliveryLocation:{latitude:91,longitude:54}}),/موقعیت/);
  assert.throws(()=>readOrderDelivery({deliveryNotes:"a".repeat(1001)}),/توضیحات/);
  assert.throws(()=>assertDeliveryDateNotPast({requestedDeliveryDate:"2026-12-06"},new Date("2026-12-07T12:00:00Z")),/گذشته/);
  assert.doesNotThrow(()=>assertDeliveryDateNotPast({requestedDeliveryDate:"2026-12-07"},new Date("2026-12-07T12:00:00Z")));
});

test("customer portal uses the same filters and checkout carries validated delivery fields to CRM", () => {
  const read=(p:string)=>readFileSync(p,"utf8");
  for(const p of ["src/pages/ConsumerDashboardPage.tsx","src/pages/AccountPage.tsx"]){
    assert.match(read(p),/CustomerOrderFilters value=\{orderFilter\}/);
    assert.match(read(p),/PortalInquiries labels=\{resolvedConfig.labels\} filter=\{orderFilter\}/);
  }
  assert.match(read("src/components/portal/PortalInquiries.tsx"),/navigate\("\/cart"\)/);
  assert.match(read("src/pages/CheckoutPage.tsx"),/requestedDeliveryDate/);
  assert.match(read("src/context/CartContext.tsx"),/bankName:params.bankName,\.\.\.delivery/);
  assert.match(read("server/db/adoptedCheckout.ts"),/const metadata = \{\s*\.\.\.delivery/);
  assert.match(read("server/db/privateIntegrationResourcesApi.ts"),/result.requestedDeliveryDate = row.requestedDeliveryDate/);
});

test("owner-scoped settled CRM orders populate both customer panels without trusting local/demo orders", () => {
  const valid = {
    id:"o1", customerId:"owner", orderNumber:"SP-1", createdAt:"2026-12-11T00:00:00Z",
    quoteCheckoutId:"checkout", sourceDocumentId:"document", paymentVerifiedAt:"2026-12-11T00:01:00Z",
    finalAmount:120, totalAmount:100, status:"processing", paymentMethod:"online", paymentStatus:"paid",
    trackingCode:"TRACK-1", invoiceNumber:"pending", invoiceDocumentUrl:"https://invoice.example/file",
    items:[{productCode:"SKU", productName:"Part", quantity:1, unit:"عدد", unitPrice:100}],
  };
  assert.deepEqual(projectCustomerCrmOrders([valid], "owner", false), []);
  assert.deepEqual(projectCustomerCrmOrders([valid], "other", true), []);
  assert.deepEqual(projectCustomerCrmOrders([{...valid, quoteCheckoutId:undefined}], "owner", true), []);
  assert.deepEqual(projectCustomerCrmOrders([{...valid, paymentVerifiedAt:undefined}], "owner", true), []);
  const [processing] = projectCustomerCrmOrders([valid], "owner", true);
  assert.equal(processing.totalAmount, 120);
  assert.deepEqual(processing.items, [{code:"SKU", name:"Part", quantity:1, unit:"عدد", unitPrice:100}]);
  assert.equal(processing.trackingCode, "");
  assert.equal(processing.invoiceDocumentUrl, null);
  const shipped = {...valid, status:"shipped", invoiceWorkflow:"sepidar_invoice_verified", sepidarInvoiceId:"verified"};
  const [fulfilled] = projectCustomerCrmOrders([shipped], "owner", true);
  assert.equal(fulfilled.trackingCode, "TRACK-1");
  assert.equal(fulfilled.invoiceDocumentUrl, valid.invoiceDocumentUrl);
  const [unsafeUrl] = projectCustomerCrmOrders([{...shipped, invoiceDocumentUrl:"javascript:alert(1)"}], "owner", true);
  assert.equal(unsafeUrl.invoiceDocumentUrl, null);
  for (const p of ["src/pages/ConsumerDashboardPage.tsx", "src/pages/AccountPage.tsx"]) {
    assert.match(readFileSync(p,"utf8"), /projectCustomerCrmOrders\(portalOrders, .*databaseStorageEnabled\(\)\)/);
  }
});

test("customer status distinguishes verified online payment, authorized checks and refunds", () => {
  const order = { id:"o1", customerId:"owner", orderNumber:"SP-1", createdAt:"2026-12-11T00:00:00Z",
    quoteCheckoutId:"checkout", sourceDocumentId:"document", paymentVerifiedAt:"2026-12-11T00:01:00Z",
    finalAmount:120, status:"processing", paymentMethod:"online", paymentStatus:"awaiting_payment" };
  const [waiting] = projectCustomerCrmOrders([order], "owner", true);
  assert.equal(waiting.paymentStatus, "pending_review");
  assert.equal(matchesCustomerOrderFilter(waiting, "payment"), true);
  const [check] = projectCustomerCrmOrders([{...order, paymentMethod:"check", checkDecision:"approved"}], "owner", true);
  assert.equal(check.paymentStatus, "check_approved");
  assert.equal(matchesCustomerOrderFilter(check, "processing"), true);
  assert.equal(matchesCustomerOrderFilter(check, "payment"), false);
  const [refunded] = projectCustomerCrmOrders([{...order, paymentStatus:"refunded"}], "owner", true);
  assert.equal(matchesCustomerOrderFilter(refunded, "closed"), true);
  assert.equal(matchesCustomerOrderFilter(refunded, "payment"), false);
});

test("the order view default and quote phases follow the current customer's verified publication and approval", async () => {
  const { countCustomerOrders, matchesVisibleCustomerQuote, parseMyOrderFilter } =
    await import("../src/components/portal/customerOrdersView");
  const now=Date.parse("2026-12-10T12:00:00Z");
  const tomorrow=new Date(Date.now()+86400000).toISOString();
  const document={ source:"sepidar", type:"proforma", id:"d1", number:"P01", customerCode:"A1", customerName:"Owner",
    issueDate:"2026-12-10", dueDate:"2026-12-11", status:"valid", currency:"IRR", subtotal:100, taxAmount:0, totalAmount:100,
    lines:[], relatedInquiryReference:"q1", asOf:"2026-12-10" } as const;
  const quote={ id:"q1", customerId:"owner",
    status:"pending", sepidarDocument:{...document,lines:[]}, crmPaymentPolicy:{methods:["online"],creditDays:null,checkDays:null} } satisfies Parameters<typeof matchesVisibleCustomerQuote>[0];
  assert.equal(parseMyOrderFilter(null),"all");
  assert.equal(parseMyOrderFilter("quote_approved"),"payment");
  assert.equal(matchesVisibleCustomerQuote(quote,"owner","quote_pending",now),true);
  assert.equal(matchesVisibleCustomerQuote(quote,"owner","payment",now),false);
  assert.equal(matchesVisibleCustomerQuote({...quote,status:"answered"},"owner","quote_ready",now),true);
  assert.equal(matchesVisibleCustomerQuote({...quote,status:"answered"},"owner","payment",now),false);
  assert.equal(matchesVisibleCustomerQuote({...quote,status:"approved"},"owner","payment",now),true);
  assert.equal(matchesVisibleCustomerQuote({...quote,status:"approved",crmPaymentPolicy:null},"owner","payment",now),false);
  assert.equal(matchesVisibleCustomerQuote({...quote,status:"approved",sepidarDocument:null},"owner","payment",now),false);
  assert.equal(matchesVisibleCustomerQuote({...quote,status:"approved"},"different","payment",now),false);
  assert.equal(matchesVisibleCustomerQuote({...quote,status:"approved"},"owner","payment",Date.parse("2026-12-20")),false);
  const counts=countCustomerOrders([],[{...quote,status:"approved",sepidarDocument:{...quote.sepidarDocument!,dueDate:tomorrow}}],"owner");
  assert.equal(counts.all,1);
  assert.equal(counts.payment,1);
  assert.equal(counts.quote_ready,0);
});

test("customer panel sign out must await real server logout, while back-to-shop remains a separate link", () => {
  const shell=readFileSync("src/components/portal/PortalShell.tsx","utf8");
  assert.match(shell, /await logout\(\)[\s\S]*?window\.location\.replace\("\/products"\);/);
  const auth = readFileSync(new URL("../src/context/AuthContext.tsx", import.meta.url), "utf8");
  assert.match(auth, /await portalRequest\(\{ action: 'logout' \}\)[\s\S]*?result\?\.success !== true[\s\S]*?clearPortalCache\(\);/);
  assert.match(shell, /disabled=\{isSigningOut\} onClick=\{\(\) => void signOut\(\)\}/);
  assert.match(shell, /signOutError && <p role="alert"/);
  assert.match(shell, /<Link to="\/products"[^>]*>[\s\S]{0,135}بازگشت به فروشگاه/);
});
