import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Job, JobsResponse } from '../types';
import * as api from '../services/api';
import { useAppEvents } from '../context/EventsContext';
import { useToast } from '../context/ToastContext';
import { EMPTY_FILTERS, filtersToParams, type JobFilters } from '../utils/jobFilters';

interface UseJobsQueryOptions {
  /** Filtros fijos que siempre se aplican (ej. Favoritos: favorite=true). */
  preset?: Partial<JobFilters>;
  initialFilters?: Partial<JobFilters>;
  initialSort?: string;
  initialPageSize?: number;
}

/** Consulta paginada de ofertas con debounce, SSE, polling y acciones de tarjeta. */
export function useJobsQuery(options: UseJobsQueryOptions = {}) {
  const { preset, initialFilters, initialSort, initialPageSize } = options;
  const { toast } = useToast();
  const [filters, setFiltersState] = useState<JobFilters>(() => ({ ...EMPTY_FILTERS, ...(initialFilters || {}) }));
  const [page, setPage] = useState(1);
  const [sort, setSortState] = useState(initialSort || 'relevance');
  const [pageSize, setPageSizeState] = useState(initialPageSize || 12);
  const [data, setData] = useState<JobsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);
  const firstRef = useRef(true);

  const params = useMemo(() => ({
    // Los filtros fijos (preset) siempre tienen prioridad sobre los filtros del usuario
    filters: { ...EMPTY_FILTERS, ...filters, ...(preset || {}) },
    page,
    limit: pageSize,
    sort,
  }), [filters, preset, page, pageSize, sort]);
  const paramsRef = useRef(params);
  paramsRef.current = params;

  const fetchJobs = useCallback(async (silent = false) => {
    const id = ++seqRef.current;
    if (!silent) setLoading(true);
    setError(null);
    try {
      const p = paramsRef.current;
      const res = await api.getJobs(filtersToParams(p.filters, p.page, p.limit, p.sort));
      if (id !== seqRef.current) return;
      setData(res);
      if (res.page && res.page !== p.page) setPage(res.page);
    } catch (err) {
      if (id === seqRef.current) setError(api.getErrorText(err, 'No se pudieron cargar las ofertas.'));
    } finally {
      if (id === seqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { fetchJobs(false); }, firstRef.current ? 0 : 300);
    firstRef.current = false;
    return () => window.clearTimeout(timer);
  }, [params, fetchJobs]);

  // Actualización en tiempo real (SSE) con debounce y polling de respaldo
  const sseTimer = useRef<number | null>(null);
  useAppEvents((event) => {
    if (event.type !== 'jobs' || document.visibilityState !== 'visible') return;
    if (sseTimer.current) window.clearTimeout(sseTimer.current);
    sseTimer.current = window.setTimeout(() => { fetchJobs(true); }, 1500);
  });

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') fetchJobs(true);
    }, 60_000);
    return () => {
      window.clearInterval(interval);
      if (sseTimer.current) window.clearTimeout(sseTimer.current);
    };
  }, [fetchJobs]);

  const updateFilters = useCallback((patch: Partial<JobFilters> | ((prev: JobFilters) => JobFilters)) => {
    setFiltersState((prev) => (typeof patch === 'function' ? patch(prev) : { ...prev, ...patch }));
    setPage(1);
  }, []);

  const resetFilters = useCallback(() => {
    setFiltersState({ ...EMPTY_FILTERS });
    setPage(1);
  }, []);

  const setFilters = useCallback((next: JobFilters) => {
    setFiltersState({ ...EMPTY_FILTERS, ...next });
    setPage(1);
  }, []);

  const setSort = useCallback((value: string) => { setSortState(value); setPage(1); }, []);
  const setPageSize = useCallback((value: number) => { setPageSizeState(value); setPage(1); }, []);
  const reload = useCallback(() => fetchJobs(true), [fetchJobs]);

  const toggleFavorite = useCallback(async (job: Job) => {
    const next = Number(job.is_favorite) !== 1;
    setData((prev) => prev ? {
      ...prev,
      jobs: prev.jobs.map((j) => (j.id === job.id ? { ...j, is_favorite: next ? 1 : 0 } : j)),
    } : prev);
    try {
      await api.patchJob(job.id, { is_favorite: next });
      toast(next ? 'Agregada a favoritos.' : 'Quitada de favoritos.', 'success');
    } catch (err) {
      toast(api.getErrorText(err, 'No se pudo actualizar favoritos.'), 'error');
    }
    await fetchJobs(true);
  }, [fetchJobs, toast]);

  const discard = useCallback(async (job: Job) => {
    try {
      await api.patchJob(job.id, { status: 'Descartado' });
      toast('Oferta descartada. Puedes recuperarla activando «Incluir descartadas».', 'success');
    } catch (err) {
      toast(api.getErrorText(err, 'No se pudo descartar la oferta.'), 'error');
    }
    await fetchJobs(true);
  }, [fetchJobs, toast]);

  const restore = useCallback(async (job: Job) => {
    try {
      await api.restoreJob(job.id);
      toast('Oferta restaurada.', 'success');
    } catch (err) {
      toast(api.getErrorText(err, 'No se pudo restaurar la oferta.'), 'error');
    }
    await fetchJobs(true);
  }, [fetchJobs, toast]);

  return {
    filters, updateFilters, resetFilters, setFilters,
    page, setPage, sort, setSort, pageSize, setPageSize,
    data, loading, error, reload, refetch: () => fetchJobs(false),
    toggleFavorite, discard, restore,
  };
}
