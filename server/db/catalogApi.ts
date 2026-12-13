import type { Request, Response } from 'express';
import { adoptedSchema, database, databaseEnabled } from './connection';
import { publicCatalog } from '../../src/utils/catalogPrivacy';
import { sendCatalogJson } from './compactJson';

const cacheHeaders = (res: Response) => {
  res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=30');
};
const asText = (value: unknown, max = 120) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

export const positive = (value: unknown, fallback: number, cap: number) => {
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 1 ? Math.min(number, cap) : fallback;
};

function normalizeCodeQuery(value: string): string {
  return value
    .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .trim();
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export function buildCatalogFilter(query: Record<string, unknown> = {}) {
  const predicates = ['f.is_active = true', 'f.is_deleted = false'];
  const params: unknown[] = [];
  const bind = (value: unknown) => {
    params.push(value);
    return '$' + params.length;
  };

  const category = asText(query.category);
  const sub = asText(query.sub);
  const brand = asText(query.brand);
  const search = asText(query.q);

  if (category) predicates.push('f.category_slug = ' + bind(category));
  if (sub) {
    const parameter = bind(sub);
    predicates.push('(f.submenu = ' + parameter + ' or f.subcategory = ' + parameter + ')');
  }
  if (brand) predicates.push('f.brand = ' + bind(brand));
  if (search) {
    const like = bind('%' + escapeLike(search) + '%');
    const normalizedCode = normalizeCodeQuery(search);
    const codeLike = bind('%' + escapeLike(normalizedCode) + '%');
    const exactCode = bind(normalizedCode);
    predicates.push(
      '(f.code ilike ' + codeLike +
      ' or f.name ilike ' + like +
      ' or coalesce(f.brand, \'\') ilike ' + like +
      ' or exists (select 1 from public.catalog_variants v ' +
        'where v.family_code=f.code and v.active=true and (' +
          'v.code ilike ' + codeLike +
          ' or coalesce(v.name, \'\') ilike ' + like +
          ' or coalesce(v.size, \'\') ilike ' + like +
          ' or coalesce(v.accounting_code, \'\') ilike ' + codeLike +
          ' or coalesce(v.vitrin_code, \'\') ilike ' + codeLike +
          ' or v.vitrin_code_aliases @> jsonb_build_array(' + exactCode + ')' +
        '))' +
      ')'
    );
  }

  return { where: predicates.join(' and '), params };
}

export const catalogListFields = (family: Record<string, any>, variants: any[] = []) => ({
  code: family.code,
  name: family.name,
  brand: family.brand,
  categorySlug: family.category_slug,
  categoryName: family.category_name,
  submenu: family.submenu || '',
  subcategory: family.subcategory || '',
  unit: family.unit,
  description: family.description,
  images: Array.isArray(family.images) ? family.images : [],
  hasCatalogueImage: family.has_catalogue_image === true,
  technicalSpecs: Array.isArray(family.technical_specs) ? family.technical_specs : [],
  tags: Array.isArray(family.tags) ? family.tags : [],
  variants,
  active: family.is_active !== false,
});

const fail = (res: Response, error: unknown) => {
  console.error('[catalog API]', error instanceof Error ? error.name : 'unknown');
  res.setHeader('Cache-Control', 'no-store');
  return res.status(503).json({
    success: false,
    message: 'دریافت کاتالوگ از پایگاه داده ممکن نشد.',
  });
};

const ready = (res: Response) => {
  if (databaseEnabled() && adoptedSchema()) return true;
  res.setHeader('Cache-Control', 'no-store');
  res.status(503).json({
    success: false,
    message: 'کاتالوگ PostgreSQL در دسترس نیست.',
  });
  return false;
};

export async function catalogSummaryApi(req: Request, res: Response) {
  if (!ready(res)) return;
  try {
    const db = database();
    const [counts, categories] = await Promise.all([
      db.query(
        'select ' +
        '(select count(*)::int from public.catalog_families where is_active and not is_deleted) as "familyCount", ' +
        '(select count(*)::int from public.catalog_variants v join public.catalog_families f on f.code=v.family_code ' +
          'where v.active and f.is_active and not f.is_deleted) as "skuCount", ' +
        '(select count(*)::int from public.catalog_direct_skus where is_active) as "directSkuCount"'
      ),
      db.query(
        'select slug,name,description,image_url as "imageUrl",sort_order as "sortOrder" ' +
        'from public.catalog_categories where is_active order by sort_order,name'
      ),
    ]);
    cacheHeaders(res);
    return sendCatalogJson(req, res, {
      success: true,
      ...(counts.rows[0] || { familyCount: 0, skuCount: 0, directSkuCount: 0 }),
      categories: categories.rows,
    });
  } catch (error) {
    return fail(res, error);
  }
}

export async function catalogProductsApi(req: Request, res: Response) {
  if (!ready(res)) return;
  const page = positive(req.query.page, 1, 10000);
  const limit = positive(req.query.limit, 24, 100);
  const offset = (page - 1) * limit;
  const filter = buildCatalogFilter(req.query as Record<string, unknown>);

  try {
    const db = database();
    const limitParameter = '$' + (filter.params.length + 1);
    const offsetParameter = '$' + (filter.params.length + 2);
    const listParams = [...filter.params, limit, offset];
    const [countResult, familyResult] = await Promise.all([
      db.query(
        'select count(*)::int as total from public.catalog_families f where ' + filter.where,
        filter.params
      ),
      db.query(
        'select f.code,f.name,f.brand,f.category_slug,f.category_name,f.submenu,f.subcategory,' +
          'f.unit,f.description,f.images,f.has_catalogue_image,f.technical_specs,f.tags,f.is_active ' +
        'from public.catalog_families f where ' + filter.where +
        ' order by f.code limit ' + limitParameter + ' offset ' + offsetParameter,
        listParams
      ),
    ]);

    // Transfer only the SKU identity fields required by list/search cards.
    // Technical reports and commercial data stay on their dedicated protected/read-only paths.
    const familyCodes = familyResult.rows.map(row => row.code);
    const variants = familyCodes.length
      ? (await db.query(
          'select family_code,code,name,size,model,brand,unit,accounting_code,vitrin_code,' +
            'vitrin_code_aliases,active ' +
          'from public.catalog_variants where active=true and family_code = any($1::text[]) ' +
          'order by family_code,sort_order,code',
          [familyCodes]
        )).rows
      : [];

    const variantsByFamily = new Map<string, any[]>();
    for (const variant of variants) {
      const list = variantsByFamily.get(variant.family_code) || [];
      list.push({
        code: variant.code,
        accountingCode: variant.accounting_code ||
          (String(variant.code).startsWith('OWNER-') ? undefined : variant.code),
        vitrinCode: variant.vitrin_code || undefined,
        vitrinCodeAliases: Array.isArray(variant.vitrin_code_aliases)
          ? variant.vitrin_code_aliases : [],
        name: variant.name,
        size: variant.size,
        model: variant.model,
        brand: variant.brand,
        unit: variant.unit,
        active: variant.active === true,
      });
      variantsByFamily.set(variant.family_code, list);
    }

    cacheHeaders(res);
    const total = Number(countResult.rows[0]?.total || 0);
    return sendCatalogJson(req, res, {
      success: true,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      products: publicCatalog(
        familyResult.rows.map(family =>
          catalogListFields(family, variantsByFamily.get(family.code) || [])
        )
      ),
    });
  } catch (error) {
    return fail(res, error);
  }
}

export async function catalogProductDetailApi(req: Request, res: Response) {
  if (!ready(res)) return;
  const code = asText(req.params.id, 180);
  if (!code) {
    return res.status(400).json({ success: false, message: 'کد کالا الزامی است.' });
  }

  try {
    const db = database();
    const lookupCode = normalizeCodeQuery(code);
    const families = await db.query(
      'select f.code,f.name,f.brand,f.category_slug,f.category_name,f.submenu,f.subcategory,' +
        'f.unit,f.description,f.images,f.has_catalogue_image,f.technical_specs,f.tags,f.is_active ' +
      'from public.catalog_families f ' +
      'where f.is_active=true and f.is_deleted=false and (' +
        'lower(f.code)=lower($1) or exists (' +
          'select 1 from public.catalog_variants v where v.family_code=f.code and v.active=true and (' +
            'lower(v.code)=lower($1) or v.accounting_code=$1 or v.vitrin_code=$1 ' +
            'or v.vitrin_code_aliases @> jsonb_build_array($1)' +
          ')' +
        ')' +
      ') order by (lower(f.code)=lower($1)) desc limit 1',
      [lookupCode]
    );

    if (!families.rows.length) {
      return res.status(404).json({ success: false, message: 'محصول یافت نشد.' });
    }

    const family = families.rows[0];
    const [variantResult, galleryResult] = await Promise.all([
      db.query(
        'select code,name,size,model,brand,unit,images,technical_specs,' +
          'accounting_code,vitrin_code,vitrin_code_aliases,active ' +
        'from public.catalog_variants where family_code=$1 and active=true ' +
        'order by sort_order,code',
        [family.code]
      ),
      db.query(
        `select gi.id,gi.url,gi.file_name,gi.scope,gi.variant_code,gi.identity_verified,gi.title,gi.sort_order
         from public.catalog_gallery_images gi
         inner join public.catalog_image_audits ia
           on lower(ia.image_url)=lower(gi.url)
         where gi.family_code=$1
           and gi.identity_verified=true
           and ia.review_status='approved'
           and ia.identity_status='verified'
           and (
             (gi.scope in ('family','family-example') and ia.sku_verified=false
               and upper(ia.family_code)=upper(gi.family_code))
             or (gi.scope='variant' and ia.sku_verified=true
               and upper(ia.family_code)=upper(gi.family_code)
               and upper(ia.exact_sku)=upper(gi.variant_code))
           )
         order by gi.sort_order,gi.id`,
        [family.code]
      ),
    ]);

    const product = catalogListFields(family, variantResult.rows.map(variant => ({
      code: variant.code,
      accountingCode: variant.accounting_code ||
        (String(variant.code).startsWith('OWNER-') ? undefined : variant.code),
      vitrinCode: variant.vitrin_code || undefined,
      vitrinCodeAliases: Array.isArray(variant.vitrin_code_aliases)
        ? variant.vitrin_code_aliases : [],
      name: variant.name,
      size: variant.size,
      model: variant.model,
      brand: variant.brand,
      unit: variant.unit,
      images: Array.isArray(variant.images) ? variant.images : [],
      technicalSpecs: Array.isArray(variant.technical_specs) ? variant.technical_specs : [],
      active: variant.active === true,
      // technicalReview is intentionally loaded from /api/catalog/variant-review/:code.
    })));

    cacheHeaders(res);
    return sendCatalogJson(req, res, {
      success: true,
      product: publicCatalog({
        ...product,
        galleryImages: galleryResult.rows.map(image => ({
          id: image.id,
          url: image.url,
          fileName: image.file_name,
          scope: image.scope,
          variantCode: image.variant_code,
          identityVerified: image.identity_verified === true,
          title: image.title,
          order: image.sort_order,
        })),
      }),
    });
  } catch (error) {
    return fail(res, error);
  }
}
