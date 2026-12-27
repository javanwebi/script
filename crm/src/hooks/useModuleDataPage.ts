import { useEffect, useMemo, useState } from 'react';
import { crmApi, getAuthToken } from '../services/crmApi';

export interface ModulePageConfig {
  module: 'contacts' | 'deals' | 'proformas' | 'orders' | 'payments' | 'activities' | 'supply' | 'shipments' | 'returns' | 'cheques';
  key: 'contacts' | 'deals' | 'proformas' | 'orders' | 'payments' | 'activities' | 'supplyRequests' | 'shipments' | 'returns' | 'cheques';
  title: string;
  filterField?: string;
  filterLabel?: string;
  filterOptions?: Array<{ value: string; label: string }>;
  sorts: Array<{ value: string; label: string }>;
}

export interface ModulePageQuery {
  page: number;
  pageSize: number;
  q: string;
  filterValue: string;
  sort: string;
  direction: 'asc' | 'desc';
}

// Small in-memory cache keeps recently visited module pages immediately available.
// Entries are still revalidated in the background when the source version changes.
type ModulePageResult = { module: ModulePageConfig['module']; data: any[]; total: number; totalPages: number; version: string };
const MODULE_PAGE_CACHE = new Map<string, ModulePageResult>();
const MODULE_PAGE_CACHE_LIMIT = 60;

function modulePageCacheKey(sessionToken: string, module: ModulePageConfig['module'], query: ModulePageQuery, search: string, filters: Record<string, string>) {
  // Never reuse data across authenticated sessions or staff identities.
  return JSON.stringify([sessionToken, module, query.page, query.pageSize, search, query.sort, query.direction, filters]);
}

export function useModuleDataPage(config: ModulePageConfig | null, sessionToken: string | null, sourceVersion?: string) {
  const [query, setQuery] = useState<ModulePageQuery>({ page: 1, pageSize: 25, q: '', filterValue: '', sort: '', direction: 'desc' });
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [result, setResult] = useState<ModulePageResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setQuery((current) => ({ ...current, page: 1, q: '', filterValue: '', sort: '', direction: 'desc' }));
    setResult(null);
    setError('');
  }, [config?.module, sessionToken]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(query.q.trim()), 180);
    return () => window.clearTimeout(timer);
  }, [query.q]);

  const filters = useMemo(() => {
    if (!config?.filterField || !query.filterValue) return {};
    return { [config.filterField]: query.filterValue };
  }, [config?.filterField, query.filterValue]);

  useEffect(() => {
    if (!config || !sessionToken) {
      setLoading(false);
      return;
    }
    const requestQuery = {
      page: query.page,
      pageSize: query.pageSize,
      q: debouncedSearch,
      sort: query.sort || config.sorts[0]?.value || 'id',
      direction: query.direction,
      filters,
    };
    const cacheKey = modulePageCacheKey(sessionToken, config.module, query, debouncedSearch, filters);
    const cached = MODULE_PAGE_CACHE.get(cacheKey);
    if (cached) {
      // Refresh LRU position and paint cached data without waiting for the API.
      MODULE_PAGE_CACHE.delete(cacheKey);
      MODULE_PAGE_CACHE.set(cacheKey, cached);
      setResult(cached);
    }
    setLoading(!cached);
    setError('');

    const controller = new AbortController();
    void crmApi.moduleData<any>(config.module, requestQuery, controller.signal).then((response) => {
      if (controller.signal.aborted || getAuthToken() !== sessionToken) return;
      const next: ModulePageResult = {
        module: config.module,
        data: response.data,
        total: response.total,
        totalPages: Math.max(1, response.totalPages),
        version: response.version,
      };
      MODULE_PAGE_CACHE.delete(cacheKey);
      MODULE_PAGE_CACHE.set(cacheKey, next);
      while (MODULE_PAGE_CACHE.size > MODULE_PAGE_CACHE_LIMIT) {
        const oldestKey = MODULE_PAGE_CACHE.keys().next().value;
        if (oldestKey === undefined) break;
        MODULE_PAGE_CACHE.delete(oldestKey);
      }
      setResult(next);
    }).catch((cause: any) => {
      if (controller.signal.aborted || cause?.name === 'AbortError') return;
      setError(cause?.message || 'دریافت صفحه انجام نشد.');
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [config, sessionToken, sourceVersion, query.page, query.pageSize, query.sort, query.direction, debouncedSearch, filters]);

  const update = (patch: Partial<ModulePageQuery>) => setQuery((current) => ({ ...current, ...patch, page: patch.page ?? 1 }));
  return { query, update, result, loading, error };
}
