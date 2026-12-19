import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (file: string) => readFileSync(file, "utf8");

test("site quote response enforces a server-timed 24-hour validity and CRM requests that rule", () => {
  const site = read("server/db/privateIntegrationApi.ts");
  const crmClient = read("crm/server/sanatpishClient.ts");
  assert.match(site, /const validityDays = 1;/);
  assert.match(site, /Number\(req\.body\.validityDays\) !== validityDays/);
  assert.match(site, /answeredAt\.getTime\(\) \+ validityDays \* 86400000/);
  assert.match(site, /validityHours: validityDays \* 24/);
  assert.match(crmClient, /validityDays: 1,/);
  assert.match(crmClient, /d\.proformas\[idx\]\.priceValidityDate = new Date\(priceValidityDate\)\.toISOString\(\)/);
});
