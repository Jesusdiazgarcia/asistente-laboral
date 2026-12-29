import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { useJobsQuery } from '../hooks/useJobsQuery';
import { JobCard, JobCardSkeleton } from '../components/JobCard';
import { Pagination } from '../components/Pagination';
import { JobDetailModal } from '../components/JobDetailModal';
import { Icon } from '../components/icons';
import { cx } from '../utils/format';

const PRESET = { favorite: true };
const SORTS = [
  { value: 'relevance', label: 'Relevancia' },
  { value: 'compatibility', label: 'Mayor compatibilidad' },
  { value: 'date', label: 'Más recientes' },
  { value: 'salary', label: 'Mayor sueldo' },
];

/** Ofertas marcadas como favoritas por el usuario. */
export function FavoritesPage() {
  const { data, loading, error, setPage, sort, setSort, reload, refetch, toggleFavorite, discard, restore } = useJobsQuery({
    preset: PRESET, initialSort: 'relevance', initialPageSize: 12,
  });
  const [modalJobId, setModalJobId] = useState<number | null>(null);
  const closeJob = useCallback(() => setModalJobId(null), []);

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-2 p-3 sm:p-4">
        <p className="flex flex-1 items-center gap-2 text-sm text-muted">
          <Icon name="heart" className="h-4 w-4 text-rose-500" filled />
          Tus ofertas guardadas. Al quitar una de favoritos desaparece de esta lista, pero sigue en «Ofertas».
        </p>
        <select className="input w-auto" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Ordenar favoritos">
          {SORTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <button type="button" className="btn-ghost px-2.5" onClick={() => refetch()} aria-label="Actualizar favoritos" disabled={loading}>
          <Icon name="refresh" className={cx('h-4 w-4', loading && 'animate-spin')} />
        </button>
        <Link to="/ofertas" className="btn-secondary px-3 py-1.5 text-xs"><Icon name="briefcase" className="h-3.5 w-3.5" />Ir a Ofertas</Link>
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
          <Icon name="heart" className="mx-auto mb-3 h-10 w-10 text-muted/40" />
          <h3 className="text-base font-semibold">Aún no tienes ofertas favoritas</h3>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted">Pulsa el corazón en cualquier oferta para guardarla aquí y revisarla más tarde.</p>
          <Link to="/ofertas" className="btn-primary mt-4"><Icon name="briefcase" className="h-4 w-4" />Explorar ofertas</Link>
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
