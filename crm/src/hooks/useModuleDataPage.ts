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
  extraFilters?: Record<string, string>;
}

export function useModuleDataPage(config: ModulePageConfig | null, sessionToken: string | null, sourceVersion?: string) {
  const [query, setQuery] = useState<ModulePageQuery>({ page: 1, pageSize: 25, q: '', filterValue: '', sort: '', direction: 'desc', extraFilters: {} });
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [result, setResult] = useState<{ module: ModulePageConfig['module']; data: any[]; total: number; totalPages: number; version: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [settledSourceVersion, setSettledSourceVersion] = useState(sourceVersion);

  useEffect(() => {
    setQuery((current) => ({ ...current, page: 1, q: '', filterValue: '', sort: '', direction: 'desc', extraFilters: {} }));
    setResult(null);
    setError('');
  }, [config?.module, sessionToken]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(query.q.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [query.q]);

  const filters = useMemo(() => {
    const extra = Object.fromEntries(Object.entries(query.extraFilters || {}).filter(([, value]) => value));
    return config?.filterField && query.filterValue ? { ...extra, [config.filterField]: query.filterValue } : extra;
  }, [config?.filterField, query.filterValue, query.extraFilters]);

  // State (not ref.current) must change to trigger a scoped refresh.
  useEffect(() => {
    const timer = window.setTimeout(() => setSettledSourceVersion(sourceVersion), 300);
    return () => window.clearTimeout(timer);
  }, [sourceVersion]);

  useEffect(() => {
    if (!config || !sessionToken) return;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    void crmApi.moduleData<any>(config.module, {
      page: query.page,
      pageSize: query.pageSize,
      q: debouncedSearch,
      sort: query.sort || config.sorts[0]?.value || 'id',
      direction: query.direction,
      filters,
    }, controller.signal).then((response) => {
      if (controller.signal.aborted || getAuthToken() !== sessionToken) return;
      // A malformed page is an error, not an empty authoritative result.
      // Never let undefined pagination counts reach the formatting UI.
      if (!Array.isArray(response.data) || !Number.isSafeInteger(response.total) || response.total < 0
        || !Number.isSafeInteger(response.totalPages) || response.totalPages < 0
        || typeof response.version !== 'string') {
        throw new Error('پاسخ صفحه‌بندی معتبر نیست؛ دوباره تلاش کنید.');
      }
      setResult({ module: config.module, data: response.data, total: response.total, totalPages: Math.max(1, response.totalPages), version: response.version });
    }).catch((cause: any) => {
      if (controller.signal.aborted || cause?.name === 'AbortError') return;
      setError(cause?.message || 'دریافت صفحه انجام نشد.');
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [config, sessionToken, settledSourceVersion, query.page, query.pageSize, query.sort, query.direction, debouncedSearch, filters]);

  const update = (patch: Partial<ModulePageQuery>) => setQuery((current) => ({ ...current, ...patch, page: patch.page ?? 1 }));
  return { query, update, result, loading, error };
}
