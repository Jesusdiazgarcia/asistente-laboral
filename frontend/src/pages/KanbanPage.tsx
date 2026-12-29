import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { KanbanCard, KanbanResponse } from '../types';
import * as api from '../services/api';
import { useAppEvents } from '../context/EventsContext';
import { useToast } from '../context/ToastContext';
import { JobDetailModal } from '../components/JobDetailModal';
import { Icon } from '../components/icons';
import {
  KANBAN_COLUMNS, aiStatusBadge, colorFromScore, compatStyles, cx, platformBadge, statusMeta, timeAgo,
} from '../utils/format';

/** Tablero Kanban de 9 columnas con arrastrar y soltar y cambio de estado accesible. */
export function KanbanPage() {
  const { toast } = useToast();
  const [board, setBoard] = useState<KanbanResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dragJobId, setDragJobId] = useState<number | null>(null);
  const [overCol, setOverCol] = useState<string | null>(null);
  const [moving, setMoving] = useState<number | null>(null);
  const [modalJobId, setModalJobId] = useState<number | null>(null);
  const pages = useRef<Record<string, number>>({});
  const request = useRef(0);
  const timerRef = useRef<number | null>(null);

  const load = useCallback(async (silent = false) => {
    const current = ++request.current;
    if (!silent) setLoading(true);
    setError(null);
    try {
      const next = await api.getKanban(pages.current);
      if (current !== request.current) return;
      pages.current = Object.fromEntries(next.columns.map(c => [c.key, c.page]));
      setBoard(next);
    } catch (err) {
      if (current === request.current) setError(api.getErrorText(err, 'No se pudo cargar el tablero Kanban.'));
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(false);
    const interval = window.setInterval(() => { if (document.visibilityState === 'visible') load(true); }, 45_000);
    return () => { window.clearInterval(interval); if (timerRef.current) window.clearTimeout(timerRef.current); };
  }, [load]);

  useAppEvents((event) => {
    if (!['jobs', 'bot'].includes(String(event.type)) || document.visibilityState !== 'visible') return;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => load(true), 1500);
  });

  const moveJob = useCallback(async (jobId: number, toStatus: string) => {
    if (!board) return;
    const fromCol = board.columns.find((c) => c.jobs.some((j) => j.id === jobId));
    const job = fromCol?.jobs.find((j) => j.id === jobId);
    if (!fromCol || !job || fromCol.key === toStatus) return;
    setMoving(jobId);
    // Actualización optimista
    setBoard((prev) => prev ? {
      ...prev,
      columns: prev.columns.map((c) => {
        if (c.key === fromCol.key) return { ...c, jobs: c.jobs.filter((j) => j.id !== jobId) };
        if (c.key === toStatus) return { ...c, jobs: [{ ...job, status: toStatus, status_changed_at: new Date().toISOString() }, ...c.jobs] };
        return c;
      }),
    } : prev);
    try {
      await api.patchJob(jobId, { status: toStatus });
      toast(`Oferta movida a «${statusMeta(toStatus).label}».`, 'success');
    } catch (err) {
      toast(api.getErrorText(err, 'No se pudo cambiar el estado de la oferta.'), 'error');
    } finally {
      setMoving(null);
      await load(true);
    }
  }, [board, load, toast]);

  const toggleFavorite = async (job: KanbanCard) => {
    const next = Number(job.is_favorite) !== 1;
    setBoard((prev) => prev ? {
      ...prev,
      columns: prev.columns.map((c) => ({ ...c, jobs: c.jobs.map((j) => (j.id === job.id ? { ...j, is_favorite: next ? 1 : 0 } : j)) })),
    } : prev);
    try {
      await api.patchJob(job.id, { is_favorite: next });
    } catch (err) {
      toast(api.getErrorText(err, 'No se pudo actualizar favoritos.'), 'error');
      await load(true);
    }
  };

  const handleDrop = (toStatus: string, e: React.DragEvent) => {
    e.preventDefault();
    setOverCol(null);
    const raw = e.dataTransfer.getData('text/plain') || (dragJobId ? String(dragJobId) : '');
    const id = Number(raw);
    setDragJobId(null);
    if (Number.isFinite(id) && id > 0) moveJob(id, toStatus);
  };

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-2 p-3 sm:p-4">
        <p className="flex flex-1 items-center gap-2 text-sm text-muted">
          <Icon name="kanban" className="h-4 w-4 text-primary" />
          Arrastra las tarjetas entre columnas para cambiar su estado. En pantallas táctiles usa el selector de estado de cada tarjeta.
        </p>
        <button type="button" className="btn-ghost px-2.5" onClick={() => load(true)} aria-label="Actualizar tablero">
          <Icon name="refresh" className={cx('h-4 w-4', loading && 'animate-spin')} />
        </button>
        <Link to="/ofertas" className="btn-secondary px-3 py-1.5 text-xs"><Icon name="briefcase" className="h-3.5 w-3.5" />Ver ofertas</Link>
      </div>

      {board && board.discarded > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-4 py-2.5 text-xs text-muted">
          <span>Hay <strong className="text-fg">{board.discarded}</strong> oferta(s) descartada(s) que no se muestran en el tablero. Se conservan y puedes recuperarlas.</span>
          <Link to="/ofertas" className="font-semibold text-primary hover:underline">Gestionar descartadas</Link>
        </div>
      )}

      {error && (
        <div className="card-pad flex flex-wrap items-center justify-between gap-3 border-red-200 dark:border-red-800/60">
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          <button className="btn-secondary" onClick={() => load(false)}>Reintentar</button>
        </div>
      )}

      {loading && !board ? (
        <div className="flex gap-4 overflow-x-auto pb-4">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="skeleton h-[420px] w-72 shrink-0" />)}
        </div>
      ) : board && (
        <div className="flex gap-3 overflow-x-auto pb-4 scrollbar-thin" role="list" aria-label="Columnas del tablero">
          {board.columns.map((col) => {
            const meta = statusMeta(col.key);
            const isOver = overCol === col.key;
            return (
              <div
                key={col.key}
                role="listitem"
                onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (overCol !== col.key) setOverCol(col.key); }}
                onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOverCol(null); }}
                onDrop={(e) => handleDrop(col.key, e)}
                className={cx(
                  'flex w-[272px] shrink-0 flex-col rounded-xl border bg-surface2/50 transition-colors',
                  isOver ? 'border-primary bg-primary/5 ring-2 ring-primary/20' : 'border-border',
                )}
              >
                <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3 py-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className={cx('badge min-w-0 truncate', meta.badge)}>{meta.label}</span>
                  </div>
                  <span className="shrink-0 rounded-full bg-surface px-2 py-0.5 text-[11px] font-bold text-muted shadow-sm">{col.total}</span>
                </div>

                <div className="flex min-h-[140px] flex-1 flex-col gap-2 overflow-y-auto p-2" style={{ maxHeight: 'calc(100vh - 240px)' }}>
                  {col.totalPages > 1 && (
                    <div className="flex items-center justify-between gap-1 py-1 text-xs">
                      <button type="button" className="btn-secondary p-1" disabled={col.page <= 1}
                        onClick={() => { pages.current[col.key] = col.page - 1; load(true); }}>Anterior</button>
                      <span>{col.page} de {col.totalPages}</span>
                      <button type="button" className="btn-secondary p-1" disabled={col.page >= col.totalPages}
                        onClick={() => { pages.current[col.key] = col.page + 1; load(true); }}>Siguiente</button>
                    </div>
                  )}
                  {col.jobs.length === 0 && (
                    <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border p-4 text-center text-[11px] text-muted">
                      {isOver ? 'Suelta aquí la oferta' : 'Sin ofertas en esta columna'}
                    </div>
                  )}
                  {col.jobs.map((job) => {
                    const comp = job.compatibility_score;
                    const styles = compatStyles(colorFromScore(comp));
                    const ai = job.ai_status ? aiStatusBadge(job.ai_status) : null;
                    const isUrgentAi = job.ai_status === 'Error temporal' || job.ai_status === 'Pendiente de reintento';
                    return (
                      <article
                        key={job.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('text/plain', String(job.id));
                          e.dataTransfer.effectAllowed = 'move';
                          setDragJobId(job.id);
                        }}
                        onDragEnd={() => { setDragJobId(null); setOverCol(null); }}
                        className={cx(
                          'group cursor-grab rounded-lg border border-border bg-surface p-3 shadow-sm transition-all hover:shadow-md active:cursor-grabbing',
                          dragJobId === job.id && 'opacity-50',
                          moving === job.id && 'pointer-events-none opacity-60',
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button type="button" onClick={() => setModalJobId(job.id)} className="min-w-0 flex-1 text-left">
                            <h4 className="line-clamp-2 text-[13px] font-semibold leading-snug group-hover:text-primary">{job.title}</h4>
                            <p className="mt-0.5 truncate text-[11px] text-muted">{job.company || 'Empresa no informada'}</p>
                          </button>
                          {typeof comp === 'number' && (
                            <span className={cx('shrink-0 rounded-md border px-1.5 py-0.5 text-[11px] font-bold', styles.badge)} title="Compatibilidad">{comp}</span>
                          )}
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-1 text-[10px] text-muted">
                          <span className={cx('badge px-1.5 py-0 text-[10px]', platformBadge(job.platform))}>{job.platform}</span>
                          {job.location && <span className="inline-flex items-center gap-0.5"><Icon name="mapPin" className="h-3 w-3" />{job.location}</span>}
                          <span>· {timeAgo(job.published_at || job.created_at)}</span>
                        </div>
                        {job.salary_text && <p className="mt-1 truncate text-[11px] font-medium text-emerald-700 dark:text-emerald-400">{job.salary_text}</p>}
                        {job.interview_at && (
                          <p className="mt-1 text-[10px] font-semibold text-amber-600 dark:text-amber-400">Entrevista: {new Date(job.interview_at).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' })}</p>
                        )}
                        {isUrgentAi && ai && <span className={cx('badge mt-1.5 px-1.5 py-0 text-[10px]', ai.className)}>{ai.label}</span>}
                        {job.notes && <p className="mt-1.5 line-clamp-2 text-[10px] italic text-muted">“{job.notes}”</p>}

                        <div className="mt-2.5 flex items-center gap-1.5 border-t border-border/60 pt-2">
                          <select
                            className="input min-w-0 flex-1 !px-1.5 !py-1 text-[11px]"
                            value={job.status}
                            onChange={(e) => moveJob(job.id, e.target.value)}
                            aria-label={`Cambiar estado de ${job.title}`}
                            disabled={moving === job.id}
                          >
                            {KANBAN_COLUMNS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                          </select>
                          <button
                            type="button"
                            onClick={() => toggleFavorite(job)}
                            className={cx('rounded-md p-1.5 transition-colors', Number(job.is_favorite) === 1 ? 'text-rose-500' : 'text-muted hover:text-rose-500')}
                            aria-label={Number(job.is_favorite) === 1 ? 'Quitar de favoritos' : 'Agregar a favoritos'}
                          >
                            <Icon name="heart" className="h-3.5 w-3.5" filled={Number(job.is_favorite) === 1} />
                          </button>
                          <button type="button" onClick={() => setModalJobId(job.id)} className="rounded-md p-1.5 text-muted transition-colors hover:text-primary" aria-label={`Abrir detalle de ${job.title}`}>
                            <Icon name="eye" className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <JobDetailModal jobId={modalJobId} onClose={() => setModalJobId(null)} onChanged={() => load(true)} />
    </div>
  );
}
