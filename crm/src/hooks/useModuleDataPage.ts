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

export function useModuleDataPage(config: ModulePageConfig | null, sessionToken: string | null, sourceVersion?: string) {
  const [query, setQuery] = useState<ModulePageQuery>({ page: 1, pageSize: 25, q: '', filterValue: '', sort: '', direction: 'desc' });
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [result, setResult] = useState<{ module: ModulePageConfig['module']; data: any[]; total: number; totalPages: number; version: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setQuery((current) => ({ ...current, page: 1, q: '', filterValue: '', sort: '', direction: 'desc' }));
    setResult(null);
    setError('');
  }, [config?.module, sessionToken]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(query.q.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [query.q]);

  const filters = useMemo(() => {
    if (!config?.filterField || !query.filterValue) return {};
    return { [config.filterField]: query.filterValue };
  }, [config?.filterField, query.filterValue]);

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
      setResult({ module: config.module, data: response.data, total: response.total, totalPages: Math.max(1, response.totalPages), version: response.version });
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
