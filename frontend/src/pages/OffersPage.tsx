import { CompareOffers } from '../components/CompareOffers';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Job, SavedFilter } from '../types';
import * as api from '../services/api';
import { useJobsQuery } from '../hooks/useJobsQuery';
import { useToast } from '../context/ToastContext';
import { JobCard, JobCardSkeleton } from '../components/JobCard';
import { FiltersPanel } from '../components/FiltersPanel';
import { Pagination } from '../components/Pagination';
import { JobDetailModal } from '../components/JobDetailModal';
import { Icon } from '../components/icons';
import {
  EMPTY_FILTERS, SORT_OPTIONS, activeFilterChips, clearedFilter, countActiveFilters, type JobFilters,
} from '../utils/jobFilters';
import { STATUS_OPTIONS, cx } from '../utils/format';

const LS_FILTERS = 'offers-filters';
const LS_SORT = 'offers-sort';
const LS_PAGESIZE = 'offers-page-size';
const LS_SHOWFILTERS = 'offers-show-filters';

interface InitialState {
  filters: Partial<JobFilters>;
  sort: string;
  pageSize: number;
  showFilters: boolean;
  jobId: number | null;
  urlParamsToClear: boolean;
}

/** Lee filtros iniciales desde localStorage y parámetros de URL (enlaces desde notificaciones/dashboard). */
function readInitial(search: URLSearchParams): InitialState {
  let filters: Partial<JobFilters> = {};
  let sort = 'priority';
  let pageSize = 12;
  let showFilters = false;
  try {
    const saved = localStorage.getItem(LS_FILTERS);
    if (saved) filters = { ...EMPTY_FILTERS, ...JSON.parse(saved) };
    const s = localStorage.getItem(LS_SORT);
    if (s && SORT_OPTIONS.some((o) => o.value === s)) sort = s;
    const ps = Number(localStorage.getItem(LS_PAGESIZE));
    if ([12, 20, 50].includes(ps)) pageSize = ps;
    showFilters = localStorage.getItem(LS_SHOWFILTERS) === '1';
  } catch { /* ignorar almacenamiento corrupto */ }

  let touchedUrl = false;
  const set = (patch: Partial<JobFilters>) => { filters = { ...filters, ...patch }; touchedUrl = true; };
  const q = search.get('q');
  if (q) set({ q });
  const status = search.get('status');
  if (status) {
    const valid = status.split(',').map((s) => s.trim()).filter((s) => STATUS_OPTIONS.some((o) => o.value === s));
    if (valid.length) set({ status: valid });
  }
  const availability = search.get('availability');
  if (availability) set({ availability: availability.split(',').map((s) => s.trim()).filter(Boolean) });
  const aiStatus = search.get('aiStatus');
  if (aiStatus) set({ aiStatus: aiStatus.split(',').map((s) => s.trim()).filter(Boolean) });
  const minCompatibility = search.get('minCompatibility');
  if (minCompatibility) set({ minCompatibility });
  if (search.get('favorite') === '1') set({ favorite: true });
  if (search.get('unreviewed') === '1') set({ unreviewed: true });
  if (search.get('hasSalary') === '1') set({ hasSalary: true });
  if (search.get('includeDiscarded') === '1') set({ includeDiscarded: true });
  const title = search.get('title');
  if (title) set({ title });
  const company = search.get('company');
  if (company) set({ company });
  const platform = search.get('platform');
  if (platform) set({ platforms: platform.split(',').map((s) => s.trim()).filter(Boolean) });

  const jobParam = Number(search.get('job'));
  const jobId = Number.isFinite(jobParam) && jobParam > 0 ? jobParam : null;
  return { filters, sort, pageSize, showFilters, jobId, urlParamsToClear: touchedUrl };
}

/** Página principal de ofertas: búsqueda, filtros avanzados, orden, paginación y detalle. */
export function OffersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { toast } = useToast();
  const initialRef = useRef<InitialState | null>(null);
  if (!initialRef.current) initialRef.current = readInitial(searchParams);
  const initial = initialRef.current;

  const query = useJobsQuery({
    initialFilters: initial.filters,
    initialSort: initial.sort,
    initialPageSize: initial.pageSize,
  });
  const {
    filters, updateFilters, resetFilters, setFilters, setPage, sort, setSort, pageSize, setPageSize,
    data, loading, error, reload, refetch, toggleFavorite, discard, restore,
  } = query;

  const [showFilters, setShowFilters] = useState(initial.showFilters);
  const [modalJobId, setModalJobId] = useState<number | null>(initial.jobId);
  const [comparison, setComparison] = useState<Job[]>([]);
  const compare = (job: Job) => {
    if (comparison.some(item => item.id === job.id)) setComparison(comparison.filter(item => item.id !== job.id));
    else if (comparison.length < 3) setComparison([...comparison, job]);
    else toast('Quita una oferta para comparar otra.', 'info');
  };
  const [savedFilters, setSavedFilters] = useState<SavedFilter[]>([]);

  // Limpiar parámetros de filtros de la URL una vez aplicados; conservar ?job si existe
  useEffect(() => {
    if (initial.urlParamsToClear && searchParams.toString()) {
      const next = new URLSearchParams();
      const job = searchParams.get('job');
      if (job) next.set('job', job);
      setSearchParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(LS_FILTERS, JSON.stringify(filters));
      localStorage.setItem(LS_SORT, sort);
      localStorage.setItem(LS_PAGESIZE, String(pageSize));
      localStorage.setItem(LS_SHOWFILTERS, showFilters ? '1' : '0');
    } catch { /* ignorar */ }
  }, [filters, sort, pageSize, showFilters]);

  const loadSavedFilters = useCallback(async () => {
    try {
      const res = await api.getSavedFilters();
      setSavedFilters(res.filters || []);
    } catch { /* no crítico */ }
  }, []);

  useEffect(() => { loadSavedFilters(); }, [loadSavedFilters]);

  const openJob = useCallback((id: number) => {
    setModalJobId(id);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('job', String(id));
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const closeJob = useCallback(() => {
    setModalJobId(null);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('job');
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const activeCount = countActiveFilters(filters);
  const chips = useMemo(() => activeFilterChips(filters), [filters]);
  const effectiveFilters: JobFilters = { ...EMPTY_FILTERS, ...filters };

  const handleSaveFilter = async (name: string) => {
    try {
      await api.saveFilter(name, { ...filters } as unknown as Record<string, unknown>);
      await loadSavedFilters();
      toast(`Filtro «${name}» guardado.`, 'success');
    } catch (err) {
      toast(api.getErrorText(err, 'No se pudo guardar el filtro.'), 'error');
    }
  };

  const handleDeleteFilter = async (id: number) => {
    try {
      await api.deleteSavedFilter(id);
      await loadSavedFilters();
      toast('Filtro guardado eliminado.', 'success');
    } catch (err) {
      toast(api.getErrorText(err, 'No se pudo eliminar el filtro.'), 'error');
    }
  };

  const handleApplySaved = (saved: Record<string, unknown>) => {
    setFilters({ ...EMPTY_FILTERS, ...(saved as Partial<JobFilters>) });
    toast('Filtros aplicados.', 'info');
  };

  return (
    <div className="space-y-4">
      {/* Barra de herramientas */}
      <div className="card flex flex-wrap items-center gap-2 p-3 sm:p-4">
        <div className="relative min-w-[200px] flex-1">
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            type="search"
            className="input pl-9"
            placeholder="Buscar cargos relacionados, empresas o habilidades…"
            value={filters.q}
            onChange={(e) => updateFilters({ q: e.target.value })}
            aria-label="Buscar ofertas"
          />
        </div>
        <button
          type="button"
          className={cx('btn-secondary', showFilters && 'border-primary/40 bg-primary/5 text-primary')}
          onClick={() => setShowFilters((s) => !s)}
          aria-expanded={showFilters}
        >
          <Icon name="filter" className="h-4 w-4" />Filtros avanzados
          {activeCount > 0 && <span className="rounded-full bg-primary px-1.5 text-[10px] font-bold text-white">{activeCount}</span>}
        </button>
        <select className="input w-auto max-w-full" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Ordenar ofertas">
          {SORT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <select className="input hidden w-auto sm:block" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} aria-label="Ofertas por página">
          {[12, 20, 50].map((n) => <option key={n} value={n}>{n} por página</option>)}
        </select>
        <button type="button" className="btn-ghost px-2.5" onClick={() => refetch()} title="Actualizar ofertas" aria-label="Actualizar ofertas" disabled={loading}>
          <Icon name="refresh" className={cx('h-4 w-4', loading && 'animate-spin')} />
        </button>
      </div>

      {sort === 'priority' && <p className="text-xs text-muted">
        La prioridad combina compatibilidad, antigüedad, sueldo y preferencias. Revisa el detalle para ver los ajustes y alertas.
      </p>}
      {showFilters && (
        <FiltersPanel
          filters={effectiveFilters}
          onChange={updateFilters}
          onReset={() => { resetFilters(); toast('Filtros limpiados.', 'info'); }}
          activeCount={activeCount}
          savedFilters={savedFilters}
          onSaveFilter={handleSaveFilter}
          onDeleteFilter={handleDeleteFilter}
          onApplySaved={handleApplySaved}
        />
      )}

      <CompareOffers jobs={comparison.map(j => data?.jobs.find(row => row.id === j.id) || j)} remove={compare} onOpen={openJob} />
      {/* Chips de filtros activos */}
      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-muted">Filtros activos:</span>
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => updateFilters({ [c.key]: clearedFilter(c.key) } as Partial<JobFilters>)}
              className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-primary transition-colors hover:bg-primary/20"
              title="Quitar filtro"
            >
              {c.label}<Icon name="close" className="h-3 w-3" />
            </button>
          ))}
          <button type="button" onClick={resetFilters} className="text-[11px] font-semibold text-red-600 hover:underline dark:text-red-400">Limpiar todo</button>
        </div>
      )}

      {error && (
        <div className="card-pad flex flex-wrap items-center justify-between gap-3 border-red-200 dark:border-red-800/60">
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          <button className="btn-secondary" onClick={() => refetch()}>Reintentar</button>
        </div>
      )}

      {data && (
        <p className="text-xs text-muted">
          <span className="font-semibold text-fg">{data.total}</span> oferta(s) encontrada(s){filters.q ? ` para «${filters.q.trim()}»` : ''}. Se actualiza automáticamente cuando los bots agregan ofertas.
        </p>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {Array.from({ length: 6 }).map((_, i) => <JobCardSkeleton key={i} />)}
        </div>
      ) : data && data.jobs.length === 0 ? (
        <div className="card-pad py-14 text-center">
          <Icon name="search" className="mx-auto mb-3 h-10 w-10 text-muted/40" />
          <h3 className="text-base font-semibold">No hay ofertas con estos filtros</h3>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted">
            Prueba con otras palabras clave o quita algunos filtros. Si nunca has ejecutado un bot, ve a «Bots» para recolectar ofertas.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {activeCount > 0 && <button className="btn-secondary" onClick={resetFilters}>Limpiar filtros</button>}
            <button className="btn-ghost" onClick={() => refetch()}>Actualizar</button>
          </div>
        </div>
      ) : data && (
        <>
          <div className={cx('grid grid-cols-1 gap-4 md:grid-cols-2', loading && 'opacity-60 transition-opacity')}>
            {data.jobs.map((job) => (
              <JobCard
                key={job.id}
                job={job}
                onCompare={compare}
                selected={comparison.some(item => item.id === job.id)}
                onOpen={openJob}
                onToggleFavorite={toggleFavorite}
                onDiscard={discard}
                onRestore={restore}
              />
            ))}
          </div>
          <Pagination page={data.page} totalPages={data.totalPages} total={data.total} pageSize={data.pageSize} onPage={setPage} />
        </>
      )}

      <JobDetailModal jobId={modalJobId} onClose={closeJob} onChanged={reload} />
    </div>
  );
}
