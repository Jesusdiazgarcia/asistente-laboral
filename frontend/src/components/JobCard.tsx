import type { Job } from '../types';
import { Icon } from './icons';
import {
  aiStatusBadge, colorFromScore, compatStyles, cx, platformBadge, salaryLabel, statusMeta, timeAgo,
} from '../utils/format';

interface JobCardProps {
  job: Job;
  onOpen: (id: number) => void;
  onToggleFavorite: (job: Job) => void;
  onDiscard?: (job: Job) => void;
  onRestore?: (job: Job) => void;
  busy?: boolean;
  onCompare?: (job: Job) => void;
  selected?: boolean;
}

/** Tarjeta de oferta con compatibilidad, requisitos, tecnologías y acciones rápidas. */
export function JobCard({ job, onOpen, onToggleFavorite, onDiscard, onRestore, onCompare, selected, busy = false }: JobCardProps) {
  const comp = job.compatibility;
  const score = comp?.score ?? job.compatibility_score ?? null;
  const color = comp?.color ?? colorFromScore(score);
  const styles = compatStyles(color);
  const salary = salaryLabel(job);
  const status = statusMeta(job.status);
  const ai = job.ai_status ? aiStatusBadge(job.ai_status) : null;
  const fav = Number(job.is_favorite) === 1;
  const techs = job.technologies || [];
  const shownTechs = techs.slice(0, 6);
  const isDiscarded = job.status === 'Descartado';
  const showAiBadge = !!ai && job.ai_status !== 'Aprobada';
  const possiblyExpired = job.availability_status === 'Posiblemente vencida';
  const expired = job.availability_status === 'Vencida';

  return (
    <article className={cx('card group flex flex-col gap-3 p-4 transition-shadow hover:shadow-md sm:p-5', isDiscarded && 'opacity-80', busy && 'pointer-events-none opacity-60')}>
      <div className="flex items-start gap-3">
        <button type="button" onClick={() => onOpen(job.id)} className="min-w-0 flex-1 text-left">
          <h3 className="line-clamp-2 text-base font-bold leading-snug transition-colors group-hover:text-primary">{job.title}</h3>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-muted">
            <span className="inline-flex items-center gap-1 font-medium text-fg/80">
              <Icon name="building" className="h-4 w-4 shrink-0" />
              {job.company || 'Empresa no informada'}
            </span>
          </p>
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => onToggleFavorite(job)}
            className={cx('rounded-lg p-2 transition-colors', fav ? 'text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40' : 'text-muted hover:bg-surface2 hover:text-rose-500')}
            aria-label={fav ? 'Quitar de favoritos' : 'Agregar a favoritos'}
            title={fav ? 'Quitar de favoritos' : 'Agregar a favoritos'}
          >
            <Icon name="heart" className="h-5 w-5" filled={fav} />
          </button>
          <button
            type="button"
            onClick={() => onOpen(job.id)}
            className={cx('flex h-12 min-w-[60px] flex-col items-center justify-center rounded-xl border px-2', styles.badge)}
            title={comp ? `${comp.classification} · ${comp.recommendation}` : 'Compatibilidad no calculada'}
            aria-label={`Abrir detalle. Compatibilidad ${score ?? 'sin calcular'}`}
          >
            <span className="flex items-baseline gap-0.5">
              <span className="text-lg font-extrabold leading-none">{score ?? '—'}</span>
              <span className="text-[10px] font-semibold opacity-70">/100</span>
            </span>
            <span className="text-[9px] font-semibold uppercase tracking-wide opacity-80">Compat.</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className={cx('badge', platformBadge(job.platform))}>{job.platform}</span>
        <span className={cx('badge', status.badge)}>{status.label}</span>
        {job.location && (
          <span className="inline-flex items-center gap-1 text-muted">
            <Icon name="mapPin" className="h-3.5 w-3.5" />{job.location}
          </span>
        )}
        {job.modality && <span className="text-muted">· {job.modality}</span>}
        {job.workday && <span className="text-muted">· {job.workday}</span>}
        <span className="text-muted">· {timeAgo(job.published_at || job.created_at)}</span>
      </div>

      {salary && (
        <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
          <Icon name="wallet" className="h-4 w-4" />{salary}
        </p>
      )}

      {(possiblyExpired || expired || showAiBadge) && (
        <div className="flex flex-wrap gap-1.5 text-xs">
          {expired && <span className="badge border-red-200 bg-red-50 text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">Oferta vencida</span>}
          {!expired && possiblyExpired && (
            <span className="badge border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300" title={job.availability_detail || 'Conviene verificar si sigue activa antes de postular.'}>
              Posiblemente vencida
            </span>
          )}
          {showAiBadge && ai && (
            <span className={cx('badge', ai.className)} title={job.ai_error || 'Estado del análisis con IA'}>
              {ai.label}{job.ai_attempts && job.ai_attempts > 1 ? ` (${job.ai_attempts} intentos)` : ''}
            </span>
          )}
        </div>
      )}

      {comp?.review?.warnings.length ? (
        <p className="rounded-lg border border-amber-400/50 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
          Revisar anuncio · {comp.review.warnings[0]}
        </p>
      ) : null}
      {comp?.review?.checks.length ? (
        <button type="button" onClick={() => onOpen(job.id)} className="text-left text-xs font-medium text-amber-800 dark:text-amber-300">
          {comp.review.conflict ? 'Experiencia mínima superior a la declarada' : 'Requisitos por confirmar'} ({comp.review.checks.length}) →
        </button>
      ) : null}
      {comp && (
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
            <span className={cx('font-semibold', styles.text)}>{comp.emoji} {comp.classification}</span>
            <span className="text-muted">{(job.summary || '').trim().length < 100 ? 'Preliminar · ficha breve' : comp.method === 'ai' ? 'Refinado con IA' : 'Análisis local'}</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-border/70">
            <div className={cx('h-full rounded-full transition-all', styles.bar)} style={{ width: `${Math.max(0, Math.min(100, comp.score))}%` }} />
          </div>
          {comp.recommendation && <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-muted">{comp.recommendation}</p>}
        </div>
      )}

      {(shownTechs.length > 0 || job.requirements_must.length > 0) && (
        <div className="flex flex-wrap gap-1.5">
          {shownTechs.map((t) => (
            <span key={t} className="rounded-md border border-border bg-surface2 px-2 py-0.5 text-[11px] font-medium text-muted">{t}</span>
          ))}
          {techs.length > shownTechs.length && (
            <span className="rounded-md px-1.5 py-0.5 text-[11px] text-muted">+{techs.length - shownTechs.length}</span>
          )}
          {shownTechs.length === 0 && job.requirements_must.slice(0, 3).map((r, i) => (
            <span key={i} className="rounded-md border border-border bg-surface2 px-2 py-0.5 text-[11px] text-muted">{r}</span>
          ))}
        </div>
      )}

      {job.preference_adjustment !== 0 && (
        <p className="text-[11px] text-muted" title={(job.preference_reasons || []).join(' · ')}>
          Ajuste por tus preferencias: <span className={job.preference_adjustment > 0 ? 'font-semibold text-emerald-600 dark:text-emerald-400' : 'font-semibold text-orange-600 dark:text-orange-400'}>{job.preference_adjustment > 0 ? '+' : ''}{job.preference_adjustment}</span>
          {job.preference_reasons?.[0] ? ` · ${job.preference_reasons[0]}` : ''}
        </p>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
        <a href={job.url} target="_blank" rel="noopener noreferrer" className="btn-secondary px-2.5 py-1.5 text-xs">
          <Icon name="external" className="h-3.5 w-3.5" />Ver oferta
        </a>
        <button type="button" onClick={() => onOpen(job.id)} className="btn-primary px-2.5 py-1.5 text-xs">
          <Icon name="sparkles" className="h-3.5 w-3.5" />Preparar postulación
        </button>
        {onCompare && <button type="button" className="btn-secondary px-2.5 py-1.5 text-xs" aria-pressed={!!selected}
          onClick={() => onCompare(job)}>{selected ? 'Quitar de comparación' : 'Comparar'}</button>}
        <span className="flex-1" />
        {isDiscarded && onRestore && (
          <button type="button" onClick={() => onRestore(job)} className="btn-secondary px-2.5 py-1.5 text-xs" title="Recuperar oferta descartada">
            <Icon name="restore" className="h-3.5 w-3.5" />Restaurar
          </button>
        )}
        {!isDiscarded && onDiscard && (
          <button type="button" onClick={() => onDiscard(job)} className="btn-ghost px-2.5 py-1.5 text-xs hover:text-red-600" title="Descartar oferta (puedes recuperarla después)">
            <Icon name="close" className="h-3.5 w-3.5" />Descartar
          </button>
        )}
      </div>
    </article>
  );
}

/** Esqueleto de carga para tarjetas de oferta. */
export function JobCardSkeleton() {
  return (
    <div className="card space-y-3 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 space-y-2"><div className="skeleton h-5 w-3/4" /><div className="skeleton h-4 w-1/3" /></div>
        <div className="skeleton h-12 w-16" />
      </div>
      <div className="skeleton h-4 w-2/3" />
      <div className="skeleton h-2 w-full" />
      <div className="skeleton h-4 w-1/2" />
    </div>
  );
}
