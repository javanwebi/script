import assert from "node:assert/strict";
import fs from "node:fs";
import dotenv from "dotenv";
import { WebSocket } from "ws";
import { applyPrivateForzaConfig } from "../server/ai/privateForzaConfig.ts";
import { buildGisooQwenSessionUpdate, isGisooQwenVoiceConfirmed, isGisooQwenTurnDetectionConfirmed, resolveGisooQwenVoice } from "../server/ai/gisooQwenRealtime.ts";

const old = "http://" + process.env.OLD_HOST + ":3000";
const candidate = "http://127.0.0.1:3000";
import { createSiteAccessDeploymentProbe } from "../server/siteAccessGate.ts";

function probeFetch(url, options = {}) {
  return fetch(url, {...options, headers:{...options.headers, "x-sanat-deploy-probe":createSiteAccessDeploymentProbe()}});
}
const gateResponse = await fetch(candidate + "/api/site-access/status");
assert.equal(gateResponse.status, 200, "SITE_ACCESS_SCHEMA_NOT_READY");
const gate = await gateResponse.json();
if (gate.enabled) {
  assert.equal(gate.authorized, false);
  assert.equal((await fetch(candidate + "/")).status, 423);
  assert.equal((await fetch(candidate + "/api/runtime?includeProducts=1")).status, 423);
  assert.equal((await fetch(candidate + "/api/runtime?includeProducts=1", {headers:{"x-sanat-deploy-probe":"invalid"}})).status, 423);
  assert.equal((await fetch(candidate + "/admin")).status, 200);
}
console.log("PRIVATE_SITE_ACCESS_GATE_OK enabled=" + gate.enabled);


async function get(base, route) {
  const response = await probeFetch(base + route, { signal: AbortSignal.timeout(80000) });
  const detail = response.ok ? "" : await response.clone().text().catch(() => "");
  assert.equal(
    response.status,
    200,
    base + route + " HTTP " + response.status + (detail ? " BODY " + detail.slice(0, 500) : ""),
  );
  return response;
}

async function json(base, route) {
  return (await get(base, route)).json();
}

const privateForzaPath = "/app/.env.forza-voice";
if (fs.existsSync(privateForzaPath)) {
  applyPrivateForzaConfig(process.env, dotenv.parse(fs.readFileSync(privateForzaPath)));
}

// The live call page uses native Gisoo/Qwen WebSocket, not the legacy
// AvalAI/Piper desk voice. Promotion must prove that the exact realtime
// provider accepts the same session contract and confirms the selected voice.
const realtimeProvider = String(process.env.FORZA_REALTIME_PROVIDER || "qwen").trim().toLowerCase();
if (realtimeProvider === "qwen") {
  const qwenKey = String(process.env.FORZA_QWEN_API_KEY || "").trim();
  assert.ok(qwenKey, "FORZA_QWEN_API_KEY_NOT_EFFECTIVE");
  const model = "qwen3.8-omni-flash-realtime";
  const target = new URL(process.env.FORZA_QWEN_REALTIME_URL?.trim() ||
    "wss://ir.gisoo.pro/api/v1/realtime?model=" + model);
  assert.equal(target.protocol, "wss:");
  assert.ok(["gisoo.pro", "ir.gisoo.pro"].includes(target.hostname));
  assert.equal(target.searchParams.get("model"), model);
  const selectedVoice = resolveGisooQwenVoice();
  const sessionUpdate = buildGisooQwenSessionUpdate(
    "بررسی خصوصی اتصال است. هیچ پاسخ یا خوشامدگویی تولید نکن.",
    Number(process.env.FORZA_QWEN_SILENCE_MS || 800),
    selectedVoice,
  );
  await new Promise((resolve, reject) => {
    const socket = new WebSocket(target, {
      headers: { Authorization: "Bearer " + qwenKey },
      handshakeTimeout: 15000,
      maxPayload: 2097152,
    });
    let configured = false;
    let settled = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      socket.terminate();
      reject(new Error("FORZA_QWEN_GISOO_SESSION_UPDATE_TIMEOUT"));
    }, 25000);
    const settle = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      try { socket.close(1000, "private canary complete"); } catch {}
      if (error) reject(error);
      else resolve();
    };
    socket.on("message", raw => {
      let event;
      try { event = JSON.parse(raw.toString()); }
      catch { settle(new Error("FORZA_QWEN_GISOO_INVALID_EVENT")); return; }
      if (event.type === "error") {
        const code = String(event.error?.code || "unknown").slice(0, 100);
        settle(new Error("FORZA_QWEN_GISOO_PROVIDER_ERROR_" + code));
        return;
      }
      if (event.type === "session.created" && !configured) {
        configured = true;
        socket.send(JSON.stringify(sessionUpdate));
        return;
      }
      if (event.type === "session.updated") {
        if (!isGisooQwenTurnDetectionConfirmed(event.session || {})) {
          settle(new Error("FORZA_QWEN_GISOO_SEMANTIC_VAD_NOT_CONFIRMED"));
          return;
        }
        if (!isGisooQwenVoiceConfirmed(event.session || {}, selectedVoice)) {
          settle(new Error("FORZA_QWEN_GISOO_VOICE_NOT_CONFIRMED"));
          return;
        }
        socket.send(JSON.stringify({
          type: "input_audio_buffer.append",
          audio: Buffer.alloc(640).toString("base64"),
        }));
        console.log("FORZA_QWEN_GISOO_REALTIME_CANARY_OK model=" + model +
          " voice=" + selectedVoice + " turn_detection=semantic_vad");
        setTimeout(() => {
          if (!settled) {
            console.log("FORZA_QWEN_GISOO_AUDIO_APPEND_OK");
            settle();
          }
        }, 350);
      }
    });
    socket.on("unexpected-response", (_request, response) => {
      response.resume();
      settle(new Error("FORZA_QWEN_GISOO_HTTP_" + String(response.statusCode || 0)));
    });
    socket.on("error", error => settle(new Error("FORZA_QWEN_GISOO_SOCKET_ERROR_" +
      String(error?.message || "unknown").slice(0, 160))));
    socket.on("close", (code, reason) => {
      if (!settled) settle(new Error("FORZA_QWEN_GISOO_CLOSED_" + code + "_" +
        String(reason || "").slice(0, 100)));
    });
  });
} else {
  throw new Error("FORZA_REALTIME_PROVIDER_NOT_GISOO_QWEN: " + realtimeProvider);
}

const liveCallProvider = await json(candidate, "/api/ai/forza-call-provider");
assert.equal(liveCallProvider.provider, "qwen", "FORZA_LIVE_CALL_PROVIDER_NOT_GISOO_QWEN");
console.log("FORZA_LIVE_CALL_PROVIDER_OK provider=qwen");

const health = await json(candidate, "/api/health");
assert.equal(health.database, "ok");

// Conversation is handled by Gisoo/Qwen Realtime above. Legacy AvalAI/GLM,
// Diba fallback STT, and browser Vosk readiness are intentionally not deploy gates.

const qwenMicWorklet = await probeFetch(candidate + "/forza-runtime/qwen-mic-worklet.js", {
  method: "HEAD",
  signal: AbortSignal.timeout(15000),
});
assert.equal(qwenMicWorklet.status, 200, "FORZA_QWEN_MIC_WORKLET_HTTP_" + qwenMicWorklet.status);
assert.match(qwenMicWorklet.headers.get("content-type") || "", /javascript/i);
console.log("FORZA_QWEN_MIC_WORKLET_ASSET_OK");

// Probe real, protected mutation handlers without an authenticated session.
// A correct endpoint rejects an anonymous write with JSON 401/403. An absent
// endpoint typically returns 404 HTML, which previously broke CRM and image
// mapping clients. Never send a customer payload or perform a test mutation.
for (const route of [
  "/api/admin/crm/customers",
  "/api/catalog/sku-transfer",
  "/api/catalog/direct-skus",
  "/api/catalog/menu-family-assignment",
  "/api/catalog/product-images/upload",
  "/api/catalog/category-images/upload",
]) {
  const upload = route.includes("/images/upload");
  const response = await probeFetch(candidate + route, {
    method: "POST",
    headers: {"Content-Type": upload ? "image/png" : "application/json"},
    body: upload ? new Uint8Array([0]) : "{}",
    signal: AbortSignal.timeout(15000),
  });
  assert.ok(response.status === 401 || response.status === 403,
    `API_ROUTE_MISSING_OR_UNPROTECTED ${route}: HTTP ${response.status}`);
  assert.match(response.headers.get("content-type") || "", /application\/json/,
    `API_RETURNED_NON_JSON ${route}`);
  const denied = await response.json();
  assert.equal(denied.success, false, `API_DENIAL_CONTRACT_FAILED ${route}`);
  console.log("PROTECTED_API_CONTRACT_OK", route, response.status);
}

const missingApi = await probeFetch(candidate + "/api/__contract_missing_route__", {
  signal: AbortSignal.timeout(15000),
});
assert.equal(missingApi.status, 404, "UNEXPECTED_MISSING_API_STATUS");
assert.match(missingApi.headers.get("content-type") || "", /application\/json/);
const missingBody = await missingApi.json();
assert.equal(missingBody.code, "API_NOT_FOUND");
console.log("API_NOT_FOUND_JSON_CONTRACT_OK");

const groups = await json(candidate, "/api/catalog/navigation-groups");
assert.ok(groups.success && Array.isArray(groups.groups) && groups.groups.length >= 6);

const categoryCatalog = await json(candidate, "/api/catalog/categories");
assert.ok(
  categoryCatalog.success && Array.isArray(categoryCatalog.categories),
  "PUBLIC_CATALOG_CATEGORIES_RESPONSE_INVALID",
);
const approvedCategories = categoryCatalog.categories.filter(category =>
  category?.active === true &&
  category?.menuSource === "industrial_megamenu_hierarchy_v2" &&
  /^excel-v2-[0-9]+-[0-9]+$/.test(String(category?.slug || "")),
);
assert.ok(
  approvedCategories.length >= 34,
  "PUBLIC_CATALOG_CATEGORIES_INCOMPLETE: expected at least 34 approved categories, received " + approvedCategories.length,
);
const approvedCategorySlugs = new Set(approvedCategories.map(category => category.slug));
assert.equal(approvedCategorySlugs.size, approvedCategories.length,
  "PUBLIC_CATALOG_CATEGORIES_DUPLICATE_SLUG");
assert.ok(approvedCategories.every(category =>
  typeof category.name === "string" && category.name.trim().length > 0 &&
  Number.isInteger(category.familyCount) && category.familyCount >= 0 &&
  Number.isInteger(category.directSkuCount) && category.directSkuCount >= 0 &&
  Number.isInteger(category.skuCount) && category.skuCount >= 0
), "PUBLIC_CATALOG_CATEGORIES_INVALID_FIELDS");
console.log("PUBLIC_CATALOG_CATEGORIES_API_OK", approvedCategories.length);


// Belt catalogue release gate: compare the published totals with both
// catalogue sources. A category may legitimately contain direct SKUs without
// any published family (for example, the welded CRC category); do not reject
// that valid state by requiring familyCount > 0.
// At least one real family or direct SKU must exist in each published belt category.
for (const slug of ["excel-v2-1-1","excel-v2-1-2","excel-v2-1-3","excel-v2-1-4"]) {
  const summary = approvedCategories.find(category => category.slug === slug);
  assert.ok(summary, "BELT_CATEGORY_MISSING: " + slug);
  assert.ok(summary.familyCount > 0 || summary.directSkuCount > 0,
    "BELT_CATEGORY_HAS_NO_FAMILIES_OR_DIRECT_SKUS: " + slug);
  assert.ok(summary.skuCount > 0,
    "BELT_CATEGORY_ZERO_SKUS: " + slug);

  const detail = await json(candidate, "/api/catalog/menu-category/" + slug);
  assert.ok(detail.success && detail.category?.slug === slug &&
    Array.isArray(detail.families),
    "BELT_CATEGORY_DETAILS_INVALID: " + slug);
  assert.equal(detail.families.length, summary.familyCount,
    "BELT_CATEGORY_FAMILY_COUNT_MISMATCH: " + slug);

  const direct = await json(candidate,
    "/api/catalog/direct-skus?categorySlug=" + encodeURIComponent(slug));
  assert.ok(direct.success && Array.isArray(direct.items),
    "BELT_CATEGORY_DIRECT_SKUS_INVALID: " + slug);
  assert.equal(direct.items.length, summary.directSkuCount,
    "BELT_CATEGORY_DIRECT_SKU_COUNT_MISMATCH: " + slug);
  const directCodes = direct.items.map(item => String(item.skuCode || ""));
  assert.ok(directCodes.every(Boolean), "BELT_CATEGORY_DIRECT_SKU_CODE_MISSING: " + slug);
  assert.equal(new Set(directCodes).size, directCodes.length,
    "BELT_CATEGORY_DIRECT_SKU_DUPLICATE: " + slug);

  const liveFamilySkuCount = detail.families.reduce(
    (total, family) => total + Math.max(0, Number(family.skuCount) || 0), 0);
  const liveTotalSkuCount = liveFamilySkuCount + direct.items.length;
  assert.equal(summary.skuCount, liveTotalSkuCount,
    "BELT_CATEGORY_SKU_COUNT_MISMATCH: " + slug);

  console.log("PRIVATE_CANARY_BELT_CATEGORY_OK",
    slug, "families=" + detail.families.length,
    "directSkus=" + direct.items.length, "totalSkus=" + liveTotalSkuCount);
}

// Verify the POPD reference catalogue against the exact database inherited
// from the currently serving VPS container. This catches a missing JSON archive
// before the candidate can replace the live website.
console.log("===== POPD REFERENCE CATALOGUE CANARY =====");
const referenceStatus = await json(candidate, "/api/catalog/reference/status");
assert.equal(referenceStatus.sourcePath, "github/javanwebi/POPD/server/data/engineeredCatalog.json",
  "POPD_REFERENCE_ARCHIVE_SOURCE_MISMATCH");
assert.equal(referenceStatus.familyCount, 506, "POPD_REFERENCE_FAMILY_COUNT_MISMATCH");
assert.equal(referenceStatus.skuCount, 10311, "POPD_REFERENCE_SKU_COUNT_MISMATCH");
assert.equal(referenceStatus.categoryCount, 40, "POPD_REFERENCE_CATEGORY_COUNT_MISMATCH");
assert.equal(referenceStatus.groupCount, 14, "POPD_REFERENCE_GROUP_COUNT_MISMATCH");
assert.equal(referenceStatus.quarantinedSkuCount, 127, "POPD_REFERENCE_QUARANTINE_COUNT_MISMATCH");
assert.equal(referenceStatus.rawDirectSkuCount, 678, "POPD_REFERENCE_DIRECT_AUDIT_COUNT_MISMATCH");
assert.equal(referenceStatus.standaloneDirectSkuRows, 0, "POPD_REFERENCE_STANDALONE_SKU_COUNT_MISMATCH");
assert.ok(referenceStatus.verifiedFamilyImageCount >= 28, "POPD_REFERENCE_FAMILY_IMAGE_COUNT_BELOW_VERIFIED_BASELINE");
assert.equal(referenceStatus.e869SourcePath, "github/javanwebi/POPD/deliverables/catalog-869-audit/e869_linked_catalog.json",
  "POPD_E869_IMAGE_SOURCE_MISMATCH");
// 856 exact SKU-image links remain after five family-scope references and eight unassigned
// archive images are excluded. Pillow-block photos 164/236/237 are exact SKU images;
// e(695) remains deliberately unassigned.
assert.equal(referenceStatus.linkedE869ImageCount, 856, "POPD_E869_SKU_IMAGE_LINK_COUNT_MISMATCH");
assert.equal(referenceStatus.verifiedVariantImageCount, 856, "POPD_REFERENCE_SKU_IMAGE_COUNT_MISMATCH");
assert.ok(typeof referenceStatus.e869SourceSha256 === "string" && referenceStatus.e869SourceSha256.length >= 32,
  "POPD_E869_IMAGE_ARCHIVE_SHA_MISSING");
assert.ok(typeof referenceStatus.sourceSha256 === "string" && referenceStatus.sourceSha256.length >= 32,
  "POPD_REFERENCE_ARCHIVE_SHA_MISSING");
console.log("POPD_REFERENCE_STATUS_OK",
  "families=" + referenceStatus.familyCount,
  "skus=" + referenceStatus.skuCount,
  "categories=" + referenceStatus.categoryCount,
  "groups=" + referenceStatus.groupCount,
  "familyImages=" + referenceStatus.verifiedFamilyImageCount,
  "skuImages=" + referenceStatus.verifiedVariantImageCount);

const [referenceCategoryPayload, referenceGroupPayload] = await Promise.all([
  json(candidate, "/api/catalog/reference/categories"),
  json(candidate, "/api/catalog/reference/navigation-groups"),
]);
const referenceCategories = referenceCategoryPayload.categories;
const referenceGroups = referenceGroupPayload.groups;
assert.ok(referenceCategoryPayload.success && Array.isArray(referenceCategories) &&
  referenceCategories.length === referenceStatus.categoryCount && referenceCategories.length >= 40,
  "POPD_REFERENCE_CATEGORIES_INVALID");
assert.ok(referenceGroupPayload.success && Array.isArray(referenceGroups) &&
  referenceGroups.length === referenceStatus.groupCount && referenceGroups.length >= 14,
  "POPD_REFERENCE_GROUPS_INVALID");
const referenceCategorySlugs = new Set(referenceCategories.map(category => category.slug));
assert.equal(referenceCategorySlugs.size, referenceCategories.length, "POPD_REFERENCE_DUPLICATE_CATEGORY_SLUG");
assert.deepEqual(
  referenceCategories.filter(category => category.familyCount === 0 && category.skuCount === 0).map(category => category.slug),
  ["excel-v2-2-2"],
  "POPD_REFERENCE_UNEXPECTED_EMPTY_CATEGORY_SET");
assert.ok(referenceCategories.every(category =>
  category.active === true &&
  typeof category.name === "string" && category.name.trim() &&
  Array.isArray(category.children)), 
  "POPD_REFERENCE_CATEGORY_METADATA_INCOMPLETE");
const groupMembership = new Map();
for (const group of referenceGroups) {
  assert.ok(group.active === true && Array.isArray(group.categorySlugs),
    "POPD_REFERENCE_GROUP_METADATA_INVALID: " + String(group.id));
  for (const slug of group.categorySlugs) {
    groupMembership.set(slug, (groupMembership.get(slug) || 0) + 1);
  }
}
assert.equal(groupMembership.size, referenceCategories.length, "POPD_REFERENCE_GROUP_CATEGORY_COVERAGE_MISMATCH");
assert.ok(referenceCategories.every(category => groupMembership.get(category.slug) === 1),
  "POPD_REFERENCE_CATEGORY_MUST_BELONG_TO_EXACTLY_ONE_GROUP");
assert.equal(referenceCategories.reduce((sum, category) => sum + category.familyCount, 0), referenceStatus.familyCount,
  "POPD_REFERENCE_CATEGORY_FAMILY_TOTAL_MISMATCH");
assert.equal(referenceCategories.reduce((sum, category) => sum + category.skuCount, 0), referenceStatus.skuCount,
  "POPD_REFERENCE_CATEGORY_SKU_TOTAL_MISMATCH");

const familyCodes = new Set();
const skuCodes = new Set();
const familyImageUrls = new Set();
const skuImageUrls = new Set();
let sampleFamilyCode = "";
let sampleVariantCode = "";
for (const category of referenceCategories) {
  const detail = await json(candidate,
    "/api/catalog/reference/menu-category/" + encodeURIComponent(category.slug));
  assert.ok(detail.success && detail.category?.slug === category.slug &&
    Array.isArray(detail.families) && Array.isArray(detail.products) && Array.isArray(detail.directSkus),
    "POPD_REFERENCE_CATEGORY_DETAIL_INVALID: " + category.slug);
  assert.equal(detail.families.length, category.familyCount,
    "POPD_REFERENCE_CATEGORY_FAMILY_COUNT_MISMATCH: " + category.slug);
  assert.equal(detail.products.length, category.familyCount,
    "POPD_REFERENCE_CATEGORY_PRODUCT_COUNT_MISMATCH: " + category.slug);
  assert.equal(detail.directSkus.length, Number(category.directSkuCount) || 0,
    "POPD_REFERENCE_CATEGORY_DIRECT_SKU_COUNT_MISMATCH: " + category.slug);
  const detailFamilyCodes = new Set(detail.families.map(family => family.code));
  assert.equal(detailFamilyCodes.size, detail.families.length,
    "POPD_REFERENCE_DUPLICATE_FAMILY_IN_CATEGORY: " + category.slug);
  let categorySkuCount = 0;
  for (const product of detail.products) {
    assert.ok(product.code && product.resolvedAssignment?.categorySlug === category.slug,
      "POPD_REFERENCE_FAMILY_CATEGORY_MISMATCH: " + String(product.code || "unknown"));
    assert.ok(detailFamilyCodes.has(product.code),
      "POPD_REFERENCE_FAMILY_PRODUCT_PAIR_MISMATCH: " + product.code);
    assert.ok(!familyCodes.has(product.code),
      "POPD_REFERENCE_FAMILY_DUPLICATE_ACROSS_CATEGORIES: " + product.code);
    familyCodes.add(product.code);
    if (!sampleFamilyCode) sampleFamilyCode = product.code;
    const familyGalleryUrls = new Set((product.galleryImages || [])
      .filter(image => image.scope === "family" && image.identityVerified === true && image.url)
      .map(image => image.url));
    const variantOwnedImageUrls = new Set((product.variants || [])
      .flatMap(variant => variant.images || []));
    for (const url of familyGalleryUrls) {
      assert.ok(typeof url === "string" &&
        (url.startsWith("/storage/products/") || url.startsWith("/images/")),
        "POPD_REFERENCE_FAMILY_IMAGE_URL_INVALID: " + product.code);
      assert.ok((product.images || []).includes(url),
        "POPD_REFERENCE_VERIFIED_FAMILY_IMAGE_NOT_EXPOSED: " + product.code + "/" + url);
      familyImageUrls.add(url);
    }
    // A non-belt family may intentionally use one exact SKU image as its card
    // preview. It remains SKU-owned and must never be counted as family artwork.
    for (const url of product.images || []) {
      assert.ok(typeof url === "string" &&
        (url.startsWith("/storage/products/") || url.startsWith("/images/")),
        "POPD_REFERENCE_FAMILY_IMAGE_URL_INVALID: " + product.code);
      if (!familyGalleryUrls.has(url)) {
        assert.ok(variantOwnedImageUrls.has(url),
          "POPD_REFERENCE_PRODUCT_PREVIEW_IMAGE_OWNER_MISMATCH: " + product.code + "/" + url);
      }
    }
    for (const variant of product.variants || []) {
      const code = String(variant.code || "");
      assert.ok(code, "POPD_REFERENCE_EMPTY_SKU_CODE: " + product.code);
      assert.ok(!skuCodes.has(code),
        "POPD_REFERENCE_DUPLICATE_SKU_ACROSS_CATEGORIES: " + code);
      skuCodes.add(code);
      categorySkuCount += 1;
      if (!sampleVariantCode) sampleVariantCode = code;
      for (const url of variant.images || []) {
        assert.ok(typeof url === "string" && url.startsWith("/storage/products/"),
          "POPD_REFERENCE_SKU_IMAGE_URL_INVALID: " + code);
        skuImageUrls.add(url);
      }
    }
  }
  for (const direct of detail.directSkus) {
    const code = String(direct.skuCode || "");
    assert.ok(code, "POPD_REFERENCE_EMPTY_DIRECT_SKU_CODE: " + category.slug);
    assert.ok(!skuCodes.has(code), "POPD_REFERENCE_DUPLICATE_DIRECT_SKU: " + code);
    skuCodes.add(code);
    categorySkuCount += 1;
    if (direct.imageUrl) {
      assert.ok(direct.imageUrl.startsWith("/storage/products/"),
        "POPD_REFERENCE_DIRECT_SKU_IMAGE_URL_INVALID: " + code);
    }
  }
  const expectedSubmenus = new Map();
  for (const family of detail.families) {
    const submenu = String(family.submenu || "").trim();
    assert.ok(submenu, "POPD_REFERENCE_FAMILY_SUBMENU_MISSING: " + family.code);
    if (!expectedSubmenus.has(submenu)) expectedSubmenus.set(submenu, new Set());
    const leaf = String(family.leaf || "").trim();
    if (leaf) expectedSubmenus.get(submenu).add(leaf);
  }
  for (const direct of detail.directSkus) {
    const submenu = String(direct.submenu || "").trim();
    assert.ok(submenu, "POPD_REFERENCE_DIRECT_SKU_SUBMENU_MISSING: " + direct.skuCode);
    if (!expectedSubmenus.has(submenu)) expectedSubmenus.set(submenu, new Set());
    const leaf = String(direct.subcategory || "").trim();
    if (leaf) expectedSubmenus.get(submenu).add(leaf);
  }
  const actualNodes = Array.isArray(detail.category.children) ? detail.category.children : [];
  assert.deepEqual(
    actualNodes.map(node => String(node.name || "")).sort(),
    [...expectedSubmenus.keys()].sort(),
    "POPD_REFERENCE_SUBMENU_ASSIGNMENT_DRIFT: " + category.slug);
  for (const node of actualNodes) {
    const expectedLeaves = [...(expectedSubmenus.get(String(node.name || "")) || new Set())].sort();
    const actualLeaves = (node.children || []).map(child => String(child.name || "")).sort();
    assert.deepEqual(actualLeaves, expectedLeaves,
      "POPD_REFERENCE_LEAF_ASSIGNMENT_DRIFT: " + category.slug + "/" + String(node.name || ""));
  }
  assert.equal(categorySkuCount, category.skuCount,
    "POPD_REFERENCE_CATEGORY_VARIANT_TOTAL_MISMATCH: " + category.slug);
}
assert.equal(familyCodes.size, referenceStatus.familyCount, "POPD_REFERENCE_UNIQUE_FAMILY_TOTAL_MISMATCH");
assert.equal(skuCodes.size, referenceStatus.skuCount, "POPD_REFERENCE_UNIQUE_SKU_TOTAL_MISMATCH");
assert.equal(familyImageUrls.size, referenceStatus.verifiedFamilyImageCount,
  "POPD_REFERENCE_FAMILY_IMAGE_ASSIGNMENT_DRIFT");
assert.equal(skuImageUrls.size, referenceStatus.verifiedVariantImageCount,
  "POPD_REFERENCE_SKU_IMAGE_ASSIGNMENT_DRIFT");
const sharedFamilySkuImageUrls = [...familyImageUrls].filter(url => skuImageUrls.has(url));
assert.equal(sharedFamilySkuImageUrls.length, 0,
  "POPD_REFERENCE_FAMILY_SKU_IMAGE_OVERLAP: " + JSON.stringify(sharedFamilySkuImageUrls.slice(0, 12)));

// Identity approval is not enough if the mounted /data volume is missing the
// underlying file. HEAD all approved URLs before promotion; no broken gallery
// image is allowed to enter the public catalogue.
const storageImageUrls = [...new Set([...familyImageUrls, ...skuImageUrls])];
const storageImageFailures = [];
for (let index = 0; index < storageImageUrls.length; index += 16) {
  const batch = storageImageUrls.slice(index, index + 16);
  const results = await Promise.all(batch.map(async url => {
    try {
      const response = await probeFetch(candidate + url, {
        method: "HEAD",
        signal: AbortSignal.timeout(20000),
      });
      const contentType = response.headers.get("content-type") || "";
      if (response.status !== 200 || !contentType.startsWith("image/")) {
        return { url, status: response.status, contentType };
      }
      return null;
    } catch (error) {
      return { url, error: String(error?.message || error) };
    }
  }));
  storageImageFailures.push(...results.filter(Boolean));
}
assert.equal(storageImageFailures.length, 0,
  "POPD_REFERENCE_STORAGE_IMAGES_MISSING: " + JSON.stringify(storageImageFailures.slice(0, 12)));
console.log("POPD_REFERENCE_STORAGE_IMAGES_OK", storageImageUrls.length);

// FORZA customer recognition is SKU-only: 14 exact SKU photos can be ranked.
// Five family references remain attached to family pages for display, never to recognition.
const forzaVisionStatus = await json(candidate, "/api/ai/local-vision-status");
assert.equal(forzaVisionStatus.enabled, true, "FORZA_LOCAL_VISION_DISABLED");
assert.equal(forzaVisionStatus.ready, true, "FORZA_LOCAL_VISION_NOT_READY");
assert.equal(forzaVisionStatus.approvedFamilies, 14, "FORZA_APPROVED_FAMILY_COUNT_MISMATCH");
assert.equal(forzaVisionStatus.approvedSkus, 26, "FORZA_APPROVED_SKU_COUNT_MISMATCH");
assert.equal(forzaVisionStatus.approvedImages, 14, "FORZA_APPROVED_IMAGE_COUNT_MISMATCH");
assert.equal(forzaVisionStatus.approvedSkuImages, 14, "FORZA_APPROVED_SKU_IMAGE_COUNT_MISMATCH");
assert.equal(forzaVisionStatus.approvedFamilyImages, 5, "FORZA_FAMILY_DISPLAY_IMAGE_COUNT_MISMATCH");
assert.equal(forzaVisionStatus.familyDisplayImages, 5, "FORZA_FAMILY_DISPLAY_ONLY_COUNT_MISMATCH");
assert.equal(forzaVisionStatus.familyCandidateCount, 0, "FORZA_FAMILY_IMAGE_MUST_NOT_BE_A_CANDIDATE");
assert.equal(forzaVisionStatus.searchOnlyImages, 850, "FORZA_SEARCH_ONLY_IMAGE_COUNT_MISMATCH");
assert.equal(forzaVisionStatus.nonRecognitionImages, 855, "FORZA_NON_RECOGNITION_IMAGE_COUNT_MISMATCH");
console.log("FORZA_VISION_14_SKU_IMAGE_ALLOWLIST_OK",
  "families=" + forzaVisionStatus.approvedFamilies,
  "skus=" + forzaVisionStatus.approvedSkus,
  "skuRecognitionImages=" + forzaVisionStatus.approvedSkuImages,
  "familyDisplayOnly=" + forzaVisionStatus.familyDisplayImages,
  "searchOnly=" + forzaVisionStatus.searchOnlyImages);

assert.ok(sampleFamilyCode && sampleVariantCode, "POPD_REFERENCE_PRODUCT_DETAIL_SAMPLES_MISSING");
const familyLookup = await json(candidate,
  "/api/catalog/reference/product/" + encodeURIComponent(sampleFamilyCode));
assert.ok(familyLookup.success && familyLookup.product?.code === sampleFamilyCode,
  "POPD_REFERENCE_FAMILY_DETAIL_ROUTE_FAILED");
const skuLookup = await json(candidate,
  "/api/catalog/reference/product/" + encodeURIComponent(sampleVariantCode));
assert.ok(skuLookup.success && skuLookup.product?.code === sampleFamilyCode,
  "POPD_REFERENCE_SKU_DETAIL_ROUTE_FAILED");
console.log("POPD_REFERENCE_CATEGORY_FAMILY_SKU_ROUTES_OK",
  "families=" + familyCodes.size, "skus=" + skuCodes.size);

for (const [route, key] of [
  ["/api/catalog/home-categories", "categories"],
  ["/api/catalog/home-preview", "products"],
]) {
  const data = await json(candidate, route);
  assert.ok(data.success && Array.isArray(data[key]) && data[key].length > 0);
}

// The old and candidate containers share PostgreSQL, but the old process may
// still hold its 120-second public-catalog cache. Compare only the unaffected
// catalogue: owner SKU moves, newly added SKUs, their former families and the
// explicitly reassigned image URLs are verified separately below.
const ownerCorrections = JSON.parse(
  fs.readFileSync(new URL("../scripts/owner-catalog-corrections.json", import.meta.url), "utf8"),
).corrections;
const pillowCodes = ["10042", "37180", "40078"];
const pillowFamilyCode = "PFAM-کفی-یاتاقان-صن-GENERIC--PILLOW-BLOCK-279";
const expectedOwnerFamilyCodes = new Set([
  pillowFamilyCode,
  ...ownerCorrections.map(group => group.familyCode),
]);
const ownerSkuCodes = new Set([
  ...pillowCodes,
  ...ownerCorrections.flatMap(group => group.variants.map(variant => String(variant.code))),
]);
const legacySkuCodes = new Set(["1052/13", "314/1", "OWNER-323-ALUMINUM"]);
const correctedImageUrls = new Set([
  "/storage/products/catalog/e(164).png",
  "/storage/products/catalog/e(236).png",
  "/storage/products/catalog/e(237).png",
  "/storage/products/catalog/e(695).png",
  ...ownerCorrections.flatMap(group => [
    ...(group.imageNumber ? ["/storage/products/catalog/e(" + group.imageNumber + ").png"] : []),
    ...group.variants.filter(variant => variant.imageNumber)
      .map(variant => "/storage/products/catalog/e(" + variant.imageNumber + ").png"),
  ]),
]);
const previousPayload = await json(old, "/api/runtime");
const runtimePayload = await json(candidate, "/api/runtime?includeProducts=1");
const affectedSourceFamilyCodes = new Set();
for (const runtime of [previousPayload, runtimePayload]) {
  assert.ok(runtime.success && Array.isArray(runtime.products));
  for (const family of runtime.products) {
    const familyImages = [
      ...(family.images || []),
      ...(family.galleryImages || []).map(image => image.url),
      ...(family.variants || []).flatMap(variant => variant.images || []),
    ];
    const hasMovedSku = (family.variants || []).some(variant => ownerSkuCodes.has(String(variant.code)) || legacySkuCodes.has(String(variant.code)));
    const hasCorrectedImage = familyImages.some(url => correctedImageUrls.has(String(url)));
    if (hasMovedSku || hasCorrectedImage) affectedSourceFamilyCodes.add(String(family.code));
  }
}
const ignoredFamilyCodes = new Set([...expectedOwnerFamilyCodes, ...affectedSourceFamilyCodes]);
function index(runtime) {
  assert.ok(runtime.success && Array.isArray(runtime.products));
  return {
    families: runtime.products.map(p => String(p.code)).filter(code => !ignoredFamilyCodes.has(code)).sort(),
    variants: runtime.products.flatMap(p => (p.variants || [])
      .filter(v => !ownerSkuCodes.has(String(v.code)) && !legacySkuCodes.has(String(v.code)))
      .map(v => p.code + "/" + v.code)).sort(),
  };
}
const previous = index(previousPayload);
const next = index(runtimePayload);
assert.deepEqual(next, previous, "CATALOG_DATABASE_PARITY_FAILED");
const pillowMatches = runtimePayload.products.filter(product =>
  product.name === "کفی کامل یاتاقان" &&
  pillowCodes.every(code => (product.variants || []).some(variant => String(variant.code) === code)),
);
assert.equal(pillowMatches.length, 1, "OWNER_CATALOG_PILLOW_FAMILY_MISSING_FROM_RUNTIME");
const pillow = pillowMatches[0];
assert.equal(pillow.code, pillowFamilyCode, "OWNER_CATALOG_PILLOW_FAMILY_CODE_MISMATCH");
assert.deepEqual(
  (pillow.variants || []).map(variant => String(variant.code)).sort(),
  [...pillowCodes].sort(),
  "OWNER_CATALOG_PILLOW_SKU_SET_MISMATCH",
);
assert.deepEqual(
  pillowCodes.map(code => {
    const variant = pillow.variants.find(item => String(item.code) === code);
    return {
      code: String(variant.code),
      name: variant.name,
      accountingCode: variant.accountingCode,
      vitrinCode: variant.vitrinCode || "",
      size: variant.size,
      model: variant.model,
      images: variant.images || [],
    };
  }),
  [
    { code: "10042", name: "کفی کامل یاتاقان", accountingCode: "10042", vitrinCode: "1056", size: "10×16", model: "تلاویز", images: ["/storage/products/catalog/e(164).png"] },
    { code: "37180", name: "کفی کامل یاتاقان", accountingCode: "37180", vitrinCode: "", size: "12×12", model: "تلویز", images: ["/storage/products/catalog/e(236).png"] },
    { code: "40078", name: "کفی کامل یاتاقان", accountingCode: "40078", vitrinCode: "", size: "10×10", model: "تلاویز", images: ["/storage/products/catalog/e(237).png"] },
  ],
  "OWNER_CATALOG_PILLOW_SKUS_MISMATCH",
);
for (const [code, image] of [["10042", "e(164).png"], ["37180", "e(236).png"], ["40078", "e(237).png"]]) {
  const url = "/storage/products/catalog/" + image;
  const variant = pillow.variants.find(item => String(item.code) === code);
  assert.ok((variant?.images || []).includes(url),
    "OWNER_CATALOG_PILLOW_SKU_IMAGE_MISSING_" + code);
  assert.ok((pillow.galleryImages || []).some(entry =>
    entry.scope === "variant" && entry.variantCode === code &&
    entry.identityVerified === true && entry.url === url
  ), "OWNER_CATALOG_PILLOW_SKU_GALLERY_IMAGE_MISSING_" + code);
  assert.ok(!(pillow.images || []).includes(url),
    "OWNER_CATALOG_PILLOW_IMAGE_MUST_NOT_BE_FAMILY_SCOPED_" + image);
 }

const ownerFamilyCodes = new Set([pillow.code, ...ownerCorrections.map(group => group.familyCode)]);
assert.equal(ownerFamilyCodes.size, 14, "OWNER_CATALOG_FAMILY_TOTAL_MISMATCH");
let ownerSkuCount = pillowCodes.length;
for (const group of ownerCorrections) {
  const family = runtimePayload.products.find(product => product.code === group.familyCode);
  assert.ok(family, "OWNER_CATALOG_FAMILY_MISSING_FROM_RUNTIME_" + group.familyCode);
  assert.equal(family.name, group.familyName, "OWNER_CATALOG_FAMILY_NAME_MISMATCH_" + group.familyCode);
  const actualCodes = (family.variants || []).map(variant => String(variant.code)).sort();
  const expectedCodes = group.variants.map(variant => String(variant.code)).sort();
  assert.deepEqual(actualCodes, expectedCodes, "OWNER_CATALOG_SKU_SET_MISMATCH_" + group.familyCode);
  for (const expected of group.variants) {
    const variant = family.variants.find(item => String(item.code) === String(expected.code));
    assert.equal(variant.name, expected.name, "OWNER_CATALOG_SKU_NAME_MISMATCH_" + expected.code);
    if (expected.accountingCode !== undefined) {
      assert.equal(variant.accountingCode, expected.accountingCode, "OWNER_CATALOG_ACCOUNTING_CODE_MISMATCH_" + expected.code);
    }
    assert.equal(String(variant.vitrinCode || ""), String(expected.vitrinCode || ""),
      "OWNER_CATALOG_VITRIN_CODE_MISMATCH_" + expected.code);
    if (expected.size !== undefined) {
      assert.equal(variant.size, expected.size, "OWNER_CATALOG_SIZE_MISMATCH_" + expected.code);
    }
    for (const spec of expected.technicalSpecs || []) {
      const actualSpec = (variant.technicalSpecs || []).find(item => item.key === spec.key);
      assert.equal(actualSpec?.value, spec.value, "OWNER_CATALOG_SPEC_MISMATCH_" + expected.code + "_" + spec.key);
    }
    if (expected.imageNumber) {
      assert.ok((variant.images || []).includes("/storage/products/catalog/e(" + expected.imageNumber + ").png"),
        "OWNER_CATALOG_SKU_IMAGE_MISSING_" + expected.code);
    }
    ownerSkuCount += 1;
  }
  if (group.imageScope === "family" && group.imageNumber) {
    assert.ok((family.images || []).includes("/storage/products/catalog/e(" + group.imageNumber + ").png"),
      "OWNER_CATALOG_FAMILY_IMAGE_MISSING_" + group.familyCode);
  }
  assert.ok(!(family.variants || []).some(variant =>
    ["1052/13", "314/1", "OWNER-323-ALUMINUM"].includes(String(variant.code))),
    "OWNER_CATALOG_LEGACY_PUBLIC_CODE_USED_AS_SKU_KEY_" + group.familyCode);
}
assert.equal(ownerSkuCount, 26, "OWNER_CATALOG_SKU_TOTAL_MISMATCH");

// Product detail pages read the reference endpoint, not /api/runtime. Verify
// that its three pillow-block dimensions and made-to-order inquiry flag agree.
const pillowDetail = await json(candidate, "/api/catalog/reference/product/10042");
assert.ok(pillowDetail.success && pillowDetail.product, "OWNER_CATALOG_PILLOW_DETAIL_API_FAILED");
assert.equal(pillowDetail.product.name, "کفی کامل یاتاقان");
assert.deepEqual(
  (pillowDetail.product.variants || []).map(variant => String(variant.code)).sort(),
  [...pillowCodes].sort(),
  "OWNER_CATALOG_PILLOW_DETAIL_VARIANTS_MISMATCH",
);
for (const [code, image] of [["10042", "e(164).png"], ["37180", "e(236).png"], ["40078", "e(237).png"]]) {
  const url = "/storage/products/catalog/" + image;
  const variant = pillowDetail.product.variants.find(item => String(item.code) === code);
  assert.ok((variant?.images || []).includes(url),
    "OWNER_CATALOG_PILLOW_DETAIL_SKU_IMAGE_MISSING_" + code);
  assert.ok((pillowDetail.product.galleryImages || []).some(entry =>
    entry.scope === "variant" && entry.variantCode === code &&
    entry.identityVerified === true && entry.url === url
  ), "OWNER_CATALOG_PILLOW_DETAIL_SKU_GALLERY_IMAGE_MISSING_" + code);
  assert.ok(!(pillowDetail.product.images || []).includes(url),
    "OWNER_CATALOG_PILLOW_DETAIL_IMAGE_MUST_NOT_BE_FAMILY_SCOPED_" + image);
 }
const madeToOrderDetail = await json(candidate, "/api/catalog/reference/product/39591");
assert.ok(madeToOrderDetail.success && madeToOrderDetail.product,
  "OWNER_CATALOG_MADE_TO_ORDER_DETAIL_API_FAILED");
const madeToOrderVariant = (madeToOrderDetail.product.variants || [])
  .find(variant => String(variant.code) === "39591");
assert.equal(madeToOrderVariant?.inquiryOnly, true, "OWNER_CATALOG_MADE_TO_ORDER_INQUIRY_ONLY_MISMATCH");

 // Every owner-provided internal/accounting/vitrin code must resolve to the
// expected SKU set. Four documented shared codes are intentional:
// 1273/20 maps to both table-base variants; 1056 is the pillow-block vitrin
// code for SKU 10042 and the existing DONGIL BX66 internal SKU 1056;
// 1023 is the teflon-guide vitrin code for SKU 32760 and the DONGIL BX33
// internal SKU 1023; 1033 is the roller-holder vitrin code for SKU 32142 and
// the existing DONGIL BX43 internal SKU 1033. Vitrin matches rank first.
const expectedPublicCodeToSkus = new Map();
const intentionalPublicCodeCollisions = new Map([
  ["1056", new Set(["10042", "1056"])],
  ["1023", new Set(["1023", "32760"])],
  ["1033", new Set(["1033", "32142"])],
]);
const dongilBx66Family = runtimePayload.products.find(product => product.code === "FAM-507");
assert.ok(
  dongilBx66Family?.variants?.some(variant => String(variant.code) === "1056"),
  "OWNER_CATALOG_DONGIL_BX66_SKU_1056_MISSING",
);
assert.ok(
  dongilBx66Family?.variants?.some(variant => String(variant.code) === "1023"),
  "OWNER_CATALOG_DONGIL_BX33_SKU_1023_MISSING",
);
const teflonGuideFamily = runtimePayload.products.find(product =>
  product.code === "PFAM-OWNER-IMAGE-283-TEFLON-GUIDE-RAIL",
);
assert.ok(
  teflonGuideFamily?.variants?.some(variant =>
    String(variant.code) === "32760" && String(variant.vitrinCode) === "1023",
  ),
  "OWNER_CATALOG_TEFLON_GUIDE_VITRIN_1023_MISSING",
);
const dongilBx43Family = runtimePayload.products.find(product => product.code === "FAM-507");
assert.ok(
  dongilBx43Family?.variants?.some(variant => String(variant.code) === "1033"),
  "OWNER_CATALOG_DONGIL_BX43_SKU_1033_MISSING",
);
const rollerHolderFamily = runtimePayload.products.find(product =>
  product.code === "PFAM-OWNER-IMAGE-344-ROLLER-HOLDER-BASE",
);
assert.ok(
  rollerHolderFamily?.variants?.some(variant =>
    String(variant.code) === "32142" && String(variant.vitrinCode) === "1033",
  ),
  "OWNER_CATALOG_ROLLER_HOLDER_VITRIN_1033_MISSING",
);
const normalizePublicCode = value => String(value || "")
  .replace(/[۰-۹]/g, digit => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
  .replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
  .replace(/[^a-z0-9/]/gi, "")
  .toLowerCase();
const registerPublicCode = (publicCode, skuCode) => {
  const code = normalizePublicCode(publicCode);
  if (!code) return;
  const values = expectedPublicCodeToSkus.get(code) || new Set();
  values.add(String(skuCode));
  expectedPublicCodeToSkus.set(code, values);
};
const ownerFamiliesForCodeCheck = [pillow, ...ownerCorrections.map(group =>
  runtimePayload.products.find(product => product.code === group.familyCode),
)];
for (const family of ownerFamiliesForCodeCheck) {
  for (const variant of family.variants || []) {
    registerPublicCode(variant.code, variant.code);
    registerPublicCode(variant.accountingCode, variant.code);
    registerPublicCode(variant.vitrinCode, variant.code);
    for (const alias of variant.vitrinCodeAliases || []) registerPublicCode(alias, variant.code);
  }
}
for (const [publicCode, expectedSkus] of expectedPublicCodeToSkus) {
  const actualSkus = new Set();
  for (const family of runtimePayload.products) {
    for (const variant of family.variants || []) {
      const searchable = [
        variant.code,
        variant.accountingCode,
        variant.vitrinCode,
        ...(variant.vitrinCodeAliases || []),
      ].map(normalizePublicCode);
      if (searchable.includes(publicCode)) actualSkus.add(String(variant.code));
    }
  }
  const allowedSkus = intentionalPublicCodeCollisions.get(publicCode) || expectedSkus;
  assert.deepEqual(
    [...actualSkus].sort(),
    [...allowedSkus].sort(),
    "OWNER_CATALOG_PUBLIC_CODE_COLLISION_" + publicCode,
  );
}
console.log("OWNER_CATALOG_INTENTIONAL_CODE_COLLISION_OK code=1056 skus=10042,1056");
console.log("OWNER_CATALOG_INTENTIONAL_CODE_COLLISION_OK code=1023 skus=1023,32760");
console.log("OWNER_CATALOG_INTENTIONAL_CODE_COLLISION_OK code=1033 skus=1033,32142");
const wrongPillowImage = "/storage/products/catalog/e(695).png";
assert.ok(!runtimePayload.products.some(product =>
  (product.images || []).includes(wrongPillowImage) ||
  (product.variants || []).some(variant => (variant.images || []).includes(wrongPillowImage)),
), "OWNER_CATALOG_WRONG_PILLOW_IMAGE_STILL_VISIBLE");
console.log("OWNER_CATALOG_RUNTIME_SYNC_OK", "families=" + ownerFamilyCodes.size, "skus=" + ownerSkuCount);

const html = await (await get(candidate, "/")).text();
assert.match(html, /\/assets\/[^"]+\.js/);
console.log("PRIVATE_CANARY_CATALOG_AND_ASSETS_OK", next.families.length, next.variants.length);
