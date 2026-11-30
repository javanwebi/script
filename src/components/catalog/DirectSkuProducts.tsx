import React, { useEffect, useMemo, useState } from "react";
import { ProductCard } from "../product/ProductCard";
import { resolveDisplayBrand } from "../../utils/catalogBrands";
import { canShareNonBeltFamilyPhoto } from "../../utils/nonBeltFamilyDisplay";
import type { Product, TechnicalSpec } from "../../types";

export type DirectSku = {
  skuCode: string;
  name: string;
  categorySlug: string;
  categoryName: string;
  submenu: string;
  subcategory: string;
  brand: string;
  imageUrl: string | null;
  technicalSpecs: TechnicalSpec[];
  priceSnapshot: Record<string, unknown>;
  sourceFamilyCode?: string | null;
  vitrinCode?: string | null;
  imageScope?: 'sku-verified' | 'family-example';
  active: boolean;
};

export function useDirectSkus(categorySlug?: string, categoryPrefix?: string) {
  const [items, setItems] = useState<DirectSku[]>([]);

  useEffect(() => {
    let alive = true;
    const refresh = () => {
      const params = new URLSearchParams();
      if (categorySlug) params.set("categorySlug", categorySlug);
      if (categoryPrefix) params.set("categoryPrefix", categoryPrefix);
      const query = params.toString();
      return fetch("/api/catalog/direct-skus" + (query ? "?" + query : ""), {
        credentials: "same-origin",
        cache: "no-store",
      })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          if (!alive || !data?.success || !Array.isArray(data.items)) return;
          const seen = new Set<string>();
          const next = (data.items as DirectSku[]).filter((item) => {
            const code = String(item?.skuCode || "").trim();
            if (!code || item.active === false || seen.has(code.toLowerCase())) return false;
            seen.add(code.toLowerCase());
            return true;
          });
          setItems(next);
        })
        .catch(() => {
          // Preserve the last successful catalogue snapshot during transient network errors.
        });
    };

    void refresh();
    window.addEventListener("catalog-direct-skus-updated", refresh);
    return () => {
      alive = false;
      window.removeEventListener("catalog-direct-skus-updated", refresh);
    };
  }, [categorySlug, categoryPrefix]);

  return items;
}

export function toDirectSkuProduct(item: DirectSku): Product {
  const image = typeof item.imageUrl === "string" ? item.imageUrl : "";
  return {
    code: item.skuCode,
    name: item.name || item.skuCode,
    brand: resolveDisplayBrand(item.brand, item.name),
    categorySlug: item.categorySlug,
    categoryName: item.categoryName,
    submenu: item.submenu || "",
    subcategory: item.subcategory || "",
    technicalSpecs: Array.isArray(item.technicalSpecs) ? item.technicalSpecs : [],
    prices: { base: 0, retail: 0, wholesale: 0, dealer: 0 },
    stock: 0,
    stockKnown: false,
    inquiryOnly: true,
    images: image ? [image] : [],
    image: image || undefined,
    vitrinCode: item.vitrinCode || undefined,
    tags: [],
    unit: "عدد",
    variants: [],
    active: item.active !== false,
    hasCatalogueImage: Boolean(image),
    imageScope: image ? (item.imageScope || "sku-verified") : undefined,
  };
}

export function directSkuMatchesSubcategory(item: DirectSku, selection = "all"): boolean {
  if (selection === "all") return true;
  const normalize = (value: string) =>
    String(value || "")
      .replace(/ي/g, "ی")
      .replace(/ك/g, "ک")
      .replace(/[\u200c\s]+/g, " ")
      .trim();
  const target = normalize(selection);
  return [item.submenu, item.subcategory].some((value) => normalize(value) === target);
}

export function DirectSkuProductCard({
  item,
  variant = "default",
  compareControl,
}: {
  item: DirectSku;
  variant?: "default" | "excel-grid" | "excel-list";
  compareControl?: React.ReactNode;
}) {
  const product = useMemo(() => toDirectSkuProduct(item), [item]);
  return (
    <ProductCard
      product={product}
      variant={variant}
      detailPath={"/direct-product/" + encodeURIComponent(item.skuCode)}
      disableSiteFallback
      compareControl={compareControl}
    />
  );
}

/**
 * Inline compatibility renderer. It deliberately emits only product cards:
 * no separate heading, panel or second catalogue section.
 */
export function DirectSkuProducts({
  categorySlug,
  selectedSub = "all",
  selectedBrands = [],
  search = "",
  imageOnly = false,
  inStockOnly = false,
  viewMode = "default",
}: {
  categorySlug: string;
  selectedSub?: string;
  selectedBrands?: string[];
  search?: string;
  imageOnly?: boolean;
  inStockOnly?: boolean;
  viewMode?: "default" | "excel-grid" | "excel-list";
}) {
  const all = useDirectSkus();
  const items = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("fa-IR");
    const familyImages = new Map<string, string>();
    for (const candidate of all) {
      if (!candidate.sourceFamilyCode || !candidate.imageUrl || familyImages.has(candidate.sourceFamilyCode)) continue;
      const siblings = all.filter(row => row.sourceFamilyCode === candidate.sourceFamilyCode);
      const familyIdentity = {
        categorySlug: candidate.categorySlug,
        name: candidate.name,
        variants: siblings.map(row => ({
          code: row.skuCode,
          name: row.name,
          active: row.active,
          technicalSpecs: row.technicalSpecs || [],
        })),
      };
      if (canShareNonBeltFamilyPhoto(familyIdentity as any)) {
        familyImages.set(candidate.sourceFamilyCode, candidate.imageUrl);
      }
    }
    return all.flatMap((item) => {
      if (item.categorySlug !== categorySlug || !directSkuMatchesSubcategory(item, selectedSub)) return [];
      if (selectedBrands.length && !selectedBrands.includes(resolveDisplayBrand(item.brand, item.name))) return [];
      // A missing size-specific photo may use a verified photo from the same engineering family.
      const sharedFamilyImage = item.sourceFamilyCode ? familyImages.get(item.sourceFamilyCode) : undefined;
      const displayItem = !item.imageUrl && sharedFamilyImage
        ? { ...item, imageUrl: sharedFamilyImage, imageScope: 'family-example' as const }
        : item;
      if (imageOnly && !displayItem.imageUrl) return [];
      // The public direct-SKU endpoint does not expose authoritative stock.
      if (inStockOnly) return [];
      if (query) {
        const haystack = [
          item.skuCode, item.vitrinCode || '', item.name, item.brand, item.submenu, item.subcategory,
          ...(item.technicalSpecs || []).flatMap((spec) => [spec.key, spec.value]),
        ].join(" ").toLocaleLowerCase("fa-IR");
        if (!haystack.includes(query)) return [];
      }
      return [displayItem];
    });
  }, [all, categorySlug, selectedSub, selectedBrands.join("|"), search, imageOnly, inStockOnly]);

  return (
    <>
      {items.map((item) => (
        <div className="catalogue-product-item-wrap" key={item.skuCode}>
          <DirectSkuProductCard item={item} variant={viewMode} />
        </div>
      ))}
    </>
  );
}
