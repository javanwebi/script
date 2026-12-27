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

// Cache is local to this hook and discarded on session or source-version changes.
type ModulePageResult = { module: ModulePageConfig['module']; data: any[]; total: number; totalPages: number; version: string };
const MODULE_PAGE_CACHE_LIMIT = 60;
const DEFAULT_QUERY: ModulePageQuery = { page: 1, pageSize: 25, q: '', filterValue: '', sort: '', direction: 'desc' };

export function useModuleDataPage(config: ModulePageConfig | null, sessionToken: string | null, sourceVersion?: string) {
  const scope = JSON.stringify([sessionToken, config?.module]);
  const [queryState, setQueryState] = useState({ scope, value: DEFAULT_QUERY });
  const query = queryState.scope === scope ? queryState.value : DEFAULT_QUERY;
  const [searchState, setSearchState] = useState({ scope, value: '' });
  const debouncedSearch = searchState.scope === scope ? searchState.value : '';
  const cache = useMemo(() => new Map<string, ModulePageResult>(), [sessionToken, sourceVersion]);
  const [outcome, setOutcome] = useState<{ key: string; error: string } | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearchState({ scope, value: query.q.trim() }), 180);
    return () => window.clearTimeout(timer);
  }, [scope, query.q]);

  const filters = useMemo<Record<string, string>>(() => {
    if (!config?.filterField || !query.filterValue) return {};
    return { [config.filterField]: query.filterValue };
  }, [config?.filterField, query.filterValue]);
  const sort = query.sort || config?.sorts[0]?.value || 'id';
  const cacheKey = config && sessionToken
    ? JSON.stringify([sessionToken, sourceVersion, config.module, query.page, query.pageSize, debouncedSearch, sort, query.direction, filters])
    : null;

  useEffect(() => {
    if (!config || !sessionToken || !cacheKey) return;
    const controller = new AbortController();
    setOutcome(null);
    void crmApi.moduleData<any>(config.module, {
      page: query.page, pageSize: query.pageSize, q: debouncedSearch, sort, direction: query.direction, filters,
    }, controller.signal).then((response) => {
      if (controller.signal.aborted || getAuthToken() !== sessionToken) return;
      const next: ModulePageResult = {
        module: config.module,
        data: response.data,
        total: response.total,
        totalPages: Math.max(1, response.totalPages),
        version: response.version,
      };
      cache.delete(cacheKey);
      cache.set(cacheKey, next);
      while (cache.size > MODULE_PAGE_CACHE_LIMIT) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey === undefined) break;
        cache.delete(oldestKey);
      }
      setRevision((value) => value + 1);
    }).catch((cause: any) => {
      if (controller.signal.aborted || cause?.name === 'AbortError' || getAuthToken() !== sessionToken) return;
      // Do not display cached records after a failed authorization or fetch.
      cache.delete(cacheKey);
      setOutcome({ key: cacheKey, error: cause?.message || 'دریافت صفحه انجام نشد.' });
    });
    return () => controller.abort();
  }, [cache, cacheKey, config, sessionToken, query.page, query.pageSize, debouncedSearch, sort, query.direction, filters]);

  // Read only the exact current session, module, version and query key at render
  // time, rather than restoring old results in an effect after paint.
  const result = useMemo(() => cacheKey ? cache.get(cacheKey) || null : null, [cache, cacheKey, revision, outcome]);
  const error = cacheKey && outcome?.key === cacheKey ? outcome.error : '';
  const loading = Boolean(cacheKey && !result && !error);
  const update = (patch: Partial<ModulePageQuery>) => setQueryState((current) => ({
    scope, value: { ...(current.scope === scope ? current.value : DEFAULT_QUERY), ...patch, page: patch.page ?? 1 },
  }));
  return { query, update, result, loading, error };
}
