import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { useJobsQuery } from '../hooks/useJobsQuery';
import { JobCard, JobCardSkeleton } from '../components/JobCard';
import { Pagination } from '../components/Pagination';
import { JobDetailModal } from '../components/JobDetailModal';
import { Icon } from '../components/icons';
import { APPLIED_STATUSES, STATUS_OPTIONS, cx } from '../utils/format';

const PRESET = { status: APPLIED_STATUSES };
const SORTS = [
  { value: 'date', label: 'Más recientes' },
  { value: 'compatibility', label: 'Mayor compatibilidad' },
  { value: 'salary', label: 'Mayor sueldo' },
  { value: 'published', label: 'Publicación más reciente' },
  { value: 'relevance', label: 'Relevancia' },
];

/** Seguimiento de postulaciones enviadas y sus etapas. */
export function ApplicationsPage() {
  const { data, loading, error, setPage, sort, setSort, reload, refetch, toggleFavorite, discard, restore } = useJobsQuery({
    preset: PRESET, initialSort: 'date', initialPageSize: 12,
  });
  const [modalJobId, setModalJobId] = useState<number | null>(null);
  const closeJob = useCallback(() => setModalJobId(null), []);

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-2 p-3 sm:p-4">
        <div className="flex-1">
          <p className="flex items-center gap-2 text-sm text-muted">
            <Icon name="send" className="h-4 w-4 text-primary" />
            Ofertas en estados de postulación: {APPLIED_STATUSES.map((s) => STATUS_OPTIONS.find((o) => o.value === s)?.label || s).join(', ')}.
          </p>
          <p className="mt-1 text-xs text-muted">Cambia estados y registra fechas de postulación o entrevista desde el detalle de cada oferta. Para organizarlas visualmente usa el <Link to="/kanban" className="text-primary hover:underline">tablero Kanban</Link>.</p>
        </div>
        <select className="input w-auto" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Ordenar postulaciones">
          {SORTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <button type="button" className="btn-ghost px-2.5" onClick={() => refetch()} aria-label="Actualizar postulaciones" disabled={loading}>
          <Icon name="refresh" className={cx('h-4 w-4', loading && 'animate-spin')} />
        </button>
      </div>

      {error && (
        <div className="card-pad flex flex-wrap items-center justify-between gap-3 border-red-200 dark:border-red-800/60">
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          <button className="btn-secondary" onClick={() => refetch()}>Reintentar</button>
        </div>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => <JobCardSkeleton key={i} />)}
        </div>
      ) : data && data.jobs.length === 0 ? (
        <div className="card-pad py-14 text-center">
          <Icon name="send" className="mx-auto mb-3 h-10 w-10 text-muted/40" />
          <h3 className="text-base font-semibold">Todavía no registras postulaciones</h3>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted">
            Esta aplicación no postula por ti: abre una oferta, prepara tu postulación y, cuando la envíes, cámbiala al estado «Pendiente de postulación» o «Postulada» para seguirla aquí.
          </p>
          <Link to="/ofertas" className="btn-primary mt-4"><Icon name="briefcase" className="h-4 w-4" />Ir a Ofertas</Link>
        </div>
      ) : data && (
        <>
          <div className={cx('grid grid-cols-1 gap-4 md:grid-cols-2', loading && 'opacity-60')}>
            {data.jobs.map((job) => (
              <JobCard key={job.id} job={job} onOpen={setModalJobId} onToggleFavorite={toggleFavorite} onDiscard={discard} onRestore={restore} />
            ))}
          </div>
          <Pagination page={data.page} totalPages={data.totalPages} total={data.total} pageSize={data.pageSize} onPage={setPage} />
        </>
      )}

      <JobDetailModal jobId={modalJobId} onClose={closeJob} onChanged={reload} />
    </div>
  );
}
