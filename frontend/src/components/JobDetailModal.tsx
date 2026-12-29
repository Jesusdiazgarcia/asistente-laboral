import { PracticePanel } from './PracticePanel';
import { useCallback, useEffect, useState } from 'react';
import type { JobDetailResponse } from '../types';
import * as api from '../services/api';
import { useToast } from '../context/ToastContext';
import { AssistantPanel } from './AssistantPanel';
import { TailoredCvPanel } from './TailoredCvPanel';
import { Icon } from './icons';
import {
  aiStatusBadge, colorFromScore, compatStyles, cx, formatDateTime, platformBadge, salaryLabel, statusMeta, timeAgo, STATUS_OPTIONS,
} from '../utils/format';

interface JobDetailModalProps {
  jobId: number | null;
  onClose: () => void;
  onChanged?: () => void;
}

type Tab = 'detalle' | 'asistente' | 'cv' | 'entrevista';

const CRITERIA_LABELS: Record<string, string> = {
  skills: 'Habilidades',
  experience: 'Experiencia',
  role: 'Cargo',
  education: 'Formación',
  location: 'Ubicación',
  modality: 'Modalidad',
  salary: 'Sueldo',
  preferences: 'Preferencias',
};

function pad(n: number): string { return String(n).padStart(2, '0'); }

/** Convierte ISO a valor para <input type="datetime-local">. */
function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(iso) ? iso.replace(' ', 'T') + 'Z' : iso;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Panel lateral de detalle de oferta: información, compatibilidad, seguimiento, asistente y CV. */
export function JobDetailModal({ jobId, onClose, onChanged }: JobDetailModalProps) {
  const { toast } = useToast();
  const [detail, setDetail] = useState<JobDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('detalle');
  const [saving, setSaving] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [appliedInput, setAppliedInput] = useState('');
  const [interviewInput, setInterviewInput] = useState('');
  const [cvAvailable, setCvAvailable] = useState<boolean | null>(null);

  const applyDetail = useCallback((d: JobDetailResponse) => {
    setDetail(d);
    setNotes(d.job.notes || '');
    setAppliedInput(toLocalInput(d.job.applied_at));
    setInterviewInput(toLocalInput(d.job.interview_at));
  }, []);

  const load = useCallback(async (id: number, silent = false) => {
    if (!silent) { setLoading(true); setError(null); }
    try {
      const d = await api.getJob(id);
      applyDetail(d);
    } catch (err) {
      if (!silent) setError(api.getErrorText(err, 'No se pudo cargar la oferta.'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [applyDetail]);

  useEffect(() => {
    if (jobId === null) return;
    setTab('detalle');
    setDetail(null);
    setError(null);
    setCvAvailable(null);
    load(jobId);
    api.getProfileStatus().then((s) => setCvAvailable(s.cv.exists)).catch(() => {});
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [jobId, load, onClose]);

  const patch = async (data: Record<string, unknown>, message: string, field = 'general') => {
    if (jobId === null) return;
    setSaving(field);
    try {
      await api.patchJob(jobId, data);
      await load(jobId, true);
      toast(message, 'success');
      onChanged?.();
    } catch (err) {
      toast(api.getErrorText(err, 'No se pudo actualizar la oferta.'), 'error');
    } finally {
      setSaving(null);
    }
  };

  const restore = async () => {
    if (jobId === null) return;
    setSaving('restore');
    try {
      await api.restoreJob(jobId);
      await load(jobId, true);
      toast('Oferta restaurada. Puedes continuar con su seguimiento.', 'success');
      onChanged?.();
    } catch (err) {
      toast(api.getErrorText(err, 'No se pudo restaurar la oferta.'), 'error');
    } finally {
      setSaving(null);
    }
  };

  if (jobId === null) return null;

  const job = detail?.job;
  const comp = job?.compatibility || null;
  const score = comp?.score ?? job?.compatibility_score ?? null;
  const styles = compatStyles(comp?.color ?? colorFromScore(score));
  const fav = job ? Number(job.is_favorite) === 1 : false;
  const ai = job?.ai_status ? aiStatusBadge(job.ai_status) : null;
  const salary = job ? salaryLabel(job) : null;

  return (
    <div className="fixed inset-0 z-[70] flex justify-end" role="dialog" aria-modal="true" aria-label={job ? `Detalle de ${job.title}` : 'Detalle de oferta'}>
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm animate-fade-in" onClick={onClose} />
      <section className="relative flex h-full w-full max-w-3xl flex-col bg-app shadow-2xl animate-slide-up">
        {/* Cabecera */}
        <header className="shrink-0 border-b border-border bg-surface px-4 pt-4 sm:px-6">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              {job ? (
                <>
                  <h2 className="text-lg font-bold leading-snug sm:text-xl">{job.title}</h2>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                    <span className="inline-flex items-center gap-1 font-medium text-fg/80"><Icon name="building" className="h-4 w-4" />{job.company || 'Empresa no informada'}</span>
                    <span className={cx('badge', platformBadge(job.platform))}>{job.platform}</span>
                    <span className={cx('badge', statusMeta(job.status).badge)}>{statusMeta(job.status).label}</span>
                    {fav && <span className="badge border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-300"><Icon name="heart" className="h-3 w-3" filled />Favorita</span>}
                  </p>
                </>
              ) : (
                <div className="space-y-2 py-1"><div className="skeleton h-6 w-3/4" /><div className="skeleton h-4 w-1/2" /></div>
              )}
            </div>
            <button onClick={onClose} className="rounded-lg p-2 text-muted transition-colors hover:bg-surface2 hover:text-fg" aria-label="Cerrar detalle">
              <Icon name="close" className="h-5 w-5" />
            </button>
          </div>

          <div className="mt-4 flex gap-1 overflow-x-auto" role="tablist">
            {([
              ['detalle', 'Detalle', 'eye'],
              ['asistente', 'Asistente', 'sparkles'],
              ['cv', 'CV personalizado', 'file'],
              ['entrevista', 'Entrevista', 'sparkles'],
            ] as Array<[Tab, string, 'eye' | 'sparkles' | 'file']>).map(([key, label, icon]) => (
              <button
                key={key}
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={cx(
                  'inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors',
                  tab === key ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-fg',
                )}
              >
                <Icon name={icon} className="h-4 w-4" />{label}
              </button>
            ))}
          </div>
        </header>

        {/* Contenido */}
        <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          {loading && !job && (
            <div className="space-y-3">
              <div className="skeleton h-24 w-full" /><div className="skeleton h-32 w-full" /><div className="skeleton h-40 w-full" />
            </div>
          )}
          {error && !job && (
            <div className="card-pad text-center">
              <Icon name="warning" className="mx-auto mb-2 h-8 w-8 text-red-500" />
              <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
              <button className="btn-secondary mt-3" onClick={() => load(jobId)}>Reintentar</button>
            </div>
          )}

          {job && tab === 'detalle' && (
            <div className="space-y-5">
              {comp?.review && (comp.review.warnings.length > 0 || comp.review.checks.length > 0) && (
                <section className="space-y-2 rounded-xl border border-amber-400/60 bg-amber-500/5 p-4 text-sm">
                  <h3 className="font-semibold">Antes de postular</h3>
                  {comp.review.warnings.map(w => <p key={w} className="font-semibold text-amber-800 dark:text-amber-300">{w}</p>)}
                  {comp.review.checks.length > 0 && <p>Requisitos obligatorios por confirmar</p>}
                  <ul className="list-disc space-y-1 pl-5">{comp.review.checks.map(c => <li key={c}>{c}</li>)}</ul>
                  <p className="text-xs text-muted">Son indicios del texto. Verifica la publicación original. Esta revisión no descarta la oferta.</p>
                </section>
              )}
              {(job.summary || '').trim().length < 100 && <p className="rounded-lg bg-surface2 p-3 text-xs">
                Evaluación preliminar. La descripción es demasiado breve para comprobar todos los requisitos. Revisa el anuncio original.
              </p>}
              {job.previousPosting && <p className="text-sm text-muted">Posible republicación. El mismo portal publicó un cargo con igual título, empresa y ubicación el {formatDateTime(job.previousPosting.published_at)}.</p>}
              {job.opportunity && <div className="rounded-xl bg-surface2 p-3 text-xs leading-relaxed">
                <p className="font-semibold">Prioridad de postulación · {job.opportunity.priority} puntos</p>
                Compatibilidad {comp?.score ?? 'sin evaluar'} · Recencia +{job.opportunity.fresh} · Sueldo {job.opportunity.pay} · Preferencias {job.preference_adjustment} · Alertas −{job.opportunity.caution}
              </div>}
              {(job.availability_status === 'Vencida' || job.availability_status === 'Posiblemente vencida') && (
                <div className={cx(
                  'flex items-start gap-2 rounded-xl border px-4 py-3 text-sm',
                  job.availability_status === 'Vencida'
                    ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300'
                    : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300',
                )}>
                  <Icon name="warning" className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <p className="font-semibold">{job.availability_status === 'Vencida' ? 'Esta oferta parece estar vencida.' : 'Esta oferta podría estar vencida.'}</p>
                    <p className="text-xs opacity-90">{job.availability_detail || 'Conviene abrir el enlace original y confirmar que la publicación sigue activa antes de postular.'}</p>
                  </div>
                </div>
              )}

              {/* Datos rápidos */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-lg border border-border bg-surface2/60 px-3 py-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Publicada</p>
                  <p className="text-xs font-medium">{job.published_at ? timeAgo(job.published_at) : timeAgo(job.created_at)}</p>
                </div>
                <div className="rounded-lg border border-border bg-surface2/60 px-3 py-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Ubicación</p>
                  <p className="truncate text-xs font-medium" title={job.location || ''}>{job.location || 'Sin especificar'}</p>
                </div>
                <div className="rounded-lg border border-border bg-surface2/60 px-3 py-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Modalidad / jornada</p>
                  <p className="truncate text-xs font-medium">{[job.modality, job.workday].filter(Boolean).join(' · ') || 'Sin especificar'}</p>
                </div>
                <div className="rounded-lg border border-border bg-surface2/60 px-3 py-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Contrato</p>
                  <p className="truncate text-xs font-medium">{job.contract_type || 'Sin especificar'}</p>
                </div>
              </div>

              {(salary || job.experience_text || job.education) && (
                <div className="flex flex-wrap gap-2 text-xs">
                  {salary && <span className="badge border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300"><Icon name="wallet" className="h-3.5 w-3.5" />{salary}</span>}
                  {job.experience_text && <span className="badge border-border bg-surface2 text-muted">Experiencia: {job.experience_text}</span>}
                  {job.education && <span className="badge border-border bg-surface2 text-muted">Formación: {job.education}</span>}
                  {job.availability_status && <span className="badge border-border bg-surface2 text-muted">Disponibilidad: {job.availability_status}</span>}
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <a href={job.url} target="_blank" rel="noopener noreferrer" className="btn-primary">
                  <Icon name="external" className="h-4 w-4" />Abrir oferta original
                </a>
                <button
                  type="button"
                  className={cx('btn-secondary', fav && 'border-rose-200 text-rose-600 hover:bg-rose-50 dark:border-rose-800/60 dark:hover:bg-rose-950/40')}
                  onClick={() => patch({ is_favorite: !fav }, fav ? 'Quitada de favoritos.' : 'Agregada a favoritos.', 'fav')}
                  disabled={saving === 'fav'}
                >
                  <Icon name="heart" className="h-4 w-4" filled={fav} />{fav ? 'Quitar de favoritos' : 'Guardar en favoritos'}
                </button>
                {job.status === 'Descartado' && (
                  <button type="button" className="btn-secondary" onClick={restore} disabled={saving === 'restore'}>
                    <Icon name="restore" className="h-4 w-4" />Restaurar oferta
                  </button>
                )}
              </div>

              {/* Compatibilidad */}
              <section className="card-pad">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold">Compatibilidad con tu perfil</h3>
                    <p className="mt-0.5 text-xs text-muted">
                      {comp ? `${comp.method === 'ai' ? 'Refinada con IA' : 'Calculada localmente'} · Confianza ${comp.confidence}` : 'Aún no calculada'}
                    </p>
                  </div>
                  <div className={cx('flex items-center gap-3 rounded-xl border px-4 py-2.5', styles.badge)}>
                    {comp?.emoji && <span className="text-2xl">{comp.emoji}</span>}
                    <div>
                      <p className="flex items-baseline gap-1"><span className="text-2xl font-extrabold leading-none">{score ?? '—'}</span><span className="text-xs font-semibold opacity-70">/100</span></p>
                      <p className="text-xs font-semibold">{comp?.classification || 'Sin evaluar'}</p>
                    </div>
                  </div>
                </div>

                {comp ? (
                  <>
                    <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-border/70">
                      <div className={cx('h-full rounded-full', styles.bar)} style={{ width: `${Math.max(0, Math.min(100, comp.score))}%` }} />
                    </div>
                    {comp.recommendation && <p className="mt-3 text-sm leading-relaxed">{comp.recommendation}</p>}

                    {comp.reasons.length > 0 && (
                      <ul className="mt-3 space-y-1 text-xs leading-relaxed text-muted">
                        {comp.reasons.map((r, i) => <li key={i} className="flex gap-1.5"><span className="text-primary">•</span><span>{r}</span></li>)}
                      </ul>
                    )}

                    <div className="mt-4 space-y-2.5">
                      <p className="label mb-0">Desglose por criterio</p>
                      {Object.entries(comp.breakdown).map(([key, entry]) => {
                        const pct = entry.score === null ? null : Math.round(Math.max(0, Math.min(1, entry.score)) * 100);
                        const weightPct = entry.weight <= 1 ? Math.round(entry.weight * 100) : Math.round(entry.weight);
                        return (
                          <div key={key}>
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-medium">{CRITERIA_LABELS[key] || key} <span className="font-normal text-muted">· peso {weightPct}%</span></span>
                              <span className="shrink-0 font-semibold">{pct === null ? 'Sin datos' : `${pct}%`}</span>
                            </div>
                            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-border/60">
                              <div className={cx('h-full rounded-full', pct === null ? 'bg-slate-400/50' : pct >= 75 ? 'bg-emerald-500' : pct >= 50 ? 'bg-amber-500' : 'bg-orange-500')} style={{ width: `${pct ?? 0}%` }} />
                            </div>
                            <p className="mt-0.5 text-[11px] leading-snug text-muted">{entry.reason}</p>
                          </div>
                        );
                      })}
                    </div>

                    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <p className="label">Requisitos que cumples ({comp.matchedRequirements.length})</p>
                        {comp.matchedRequirements.length ? (
                          <ul className="space-y-1 text-xs">{comp.matchedRequirements.map((r, i) => <li key={i} className="flex gap-1.5"><Icon name="check" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" /><span>{r}</span></li>)}</ul>
                        ) : <p className="text-xs text-muted">Sin requisitos coincidentes detectados.</p>}
                      </div>
                      <div>
                        <p className="label">Requisitos por cubrir ({comp.missingRequirements.length})</p>
                        {comp.missingRequirements.length ? (
                          <ul className="space-y-1 text-xs">{comp.missingRequirements.map((r, i) => <li key={i} className="flex gap-1.5"><Icon name="close" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" /><span>{r}</span></li>)}</ul>
                        ) : <p className="text-xs text-muted">No se detectan requisitos faltantes.</p>}
                      </div>
                    </div>

                    {(comp.matchedSkills.length > 0 || comp.missingSkills.length > 0) && (
                      <div className="mt-4 space-y-2">
                        {comp.matchedSkills.length > 0 && (
                          <div>
                            <p className="label">Habilidades en común</p>
                            <div className="flex flex-wrap gap-1.5">
                              {comp.matchedSkills.map((s) => <span key={s} className="badge border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300">{s}</span>)}
                            </div>
                          </div>
                        )}
                        {comp.missingSkills.length > 0 && (
                          <div>
                            <p className="label">Habilidades que no aparecen en tu perfil/CV</p>
                            <div className="flex flex-wrap gap-1.5">
                              {comp.missingSkills.map((s) => <span key={s} className="badge border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">{s}</span>)}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    <p className="mt-4 rounded-lg bg-surface2 px-3 py-2 text-[11px] leading-relaxed text-muted">
                      <Icon name="info" className="mr-1 inline h-3.5 w-3.5" />{comp.disclaimer}
                    </p>
                    {job.preference_adjustment !== 0 && (
                      <p className="mt-2 text-[11px] text-muted">
                        Ajuste de orden por preferencias aprendidas: <span className="font-semibold">{job.preference_adjustment > 0 ? '+' : ''}{job.preference_adjustment}</span>
                        {job.preference_reasons.length > 0 ? ` (${job.preference_reasons.join(' · ')})` : ''}. No modifica la compatibilidad.
                      </p>
                    )}
                  </>
                ) : (
                  <p className="mt-3 text-xs text-muted">Esta oferta todavía no tiene evaluación de compatibilidad. Ejecuta el recálculo desde Configuración o espera al análisis automático.</p>
                )}
              </section>

              {/* Descripción */}
              {job.summary && (
                <section>
                  <h3 className="mb-2 text-sm font-bold">Descripción de la oferta</h3>
                  <div className="card whitespace-pre-wrap break-words p-4 text-sm leading-relaxed text-fg/90">{job.summary}</div>
                </section>
              )}
              {job.benefits && (
                <section>
                  <h3 className="mb-2 text-sm font-bold">Beneficios</h3>
                  <p className="card whitespace-pre-wrap p-4 text-sm leading-relaxed text-fg/90">{job.benefits}</p>
                </section>
              )}
              {(job.requirements_must.length > 0 || job.requirements_nice.length > 0) && (
                <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {job.requirements_must.length > 0 && (
                    <div className="card-pad">
                      <p className="label">Requisitos excluyentes detectados</p>
                      <ul className="space-y-1 text-xs">{job.requirements_must.map((r, i) => <li key={i}>• {r}</li>)}</ul>
                    </div>
                  )}
                  {job.requirements_nice.length > 0 && (
                    <div className="card-pad">
                      <p className="label">Requisitos deseables detectados</p>
                      <ul className="space-y-1 text-xs">{job.requirements_nice.map((r, i) => <li key={i}>• {r}</li>)}</ul>
                    </div>
                  )}
                </section>
              )}

              {/* Seguimiento */}
              <section className="card-pad space-y-4">
                <h3 className="text-sm font-bold">Seguimiento de la postulación</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label" htmlFor="d-status">Estado</label>
                    <div className="flex gap-2">
                      <select
                        id="d-status"
                        className="input"
                        value={job.status}
                        disabled={saving === 'status'}
                        onChange={(e) => {
                          const value = e.target.value;
                          const extra = value === 'Postulado' && !appliedInput ? { applied_at: new Date().toISOString() } : {};
                          patch({ status: value, ...extra }, `Estado actualizado a «${statusMeta(value).label}».`, 'status');
                        }}
                      >
                        {STATUS_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                      </select>
                    </div>
                    {job.status_changed_at && <p className="mt-1 text-[11px] text-muted">Último cambio: {formatDateTime(job.status_changed_at)}</p>}
                  </div>
                  <div>
                    <label className="label">Registro</label>
                    <p className="text-xs text-muted">Ingresada el {formatDateTime(job.created_at)}</p>
                    {job.status === 'Postulado' && !job.applied_at && <p className="mt-1 text-[11px] text-muted">Sugerencia: registra la fecha de postulación abajo.</p>}
                  </div>
                  <div>
                    <label className="label" htmlFor="d-applied">Fecha de postulación</label>
                    <input id="d-applied" type="datetime-local" className="input" value={appliedInput} onChange={(e) => setAppliedInput(e.target.value)} />
                  </div>
                  <div>
                    <label className="label" htmlFor="d-interview">Fecha de entrevista</label>
                    <input id="d-interview" type="datetime-local" className="input" value={interviewInput} onChange={(e) => setInterviewInput(e.target.value)} />
                  </div>
                </div>
                <div>
                  <button
                    type="button"
                    className="btn-secondary px-3 py-1.5 text-xs"
                    disabled={saving === 'dates'}
                    onClick={() => patch({ applied_at: fromLocalInput(appliedInput), interview_at: fromLocalInput(interviewInput) }, 'Fechas guardadas.', 'dates')}
                  >
                    <Icon name="save" className="h-3.5 w-3.5" />{saving === 'dates' ? 'Guardando…' : 'Guardar fechas'}
                  </button>
                </div>
                <div>
                  <label className="label" htmlFor="d-notes">Notas personales</label>
                  <textarea id="d-notes" className="input min-h-[90px] resize-y" placeholder="Contacto, condiciones conversadas, recordatorios…" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={4000} />
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="btn-secondary px-3 py-1.5 text-xs"
                      disabled={saving === 'notes' || notes === (job.notes || '')}
                      onClick={() => patch({ notes }, 'Notas guardadas.', 'notes')}
                    >
                      <Icon name="save" className="h-3.5 w-3.5" />{saving === 'notes' ? 'Guardando…' : 'Guardar notas'}
                    </button>
                    <span className="text-[11px] text-muted">{notes.length} / 4000</span>
                  </div>
                </div>

                {job.ai_status && ai && (
                  <div className="rounded-lg border border-border bg-surface2/60 px-3 py-2 text-xs">
                    <span className="font-semibold">Análisis IA: </span>
                    <span className={cx('badge ml-1', ai.className)}>{ai.label}</span>
                    {job.ai_error && <p className="mt-1 break-words text-[11px] text-muted">Último error: {job.ai_error}</p>}
                    {job.ai_next_retry_at && <p className="mt-0.5 text-[11px] text-muted">Próximo reintento: {formatDateTime(job.ai_next_retry_at)}</p>}
                    <p className="mt-1 text-[11px] text-muted">La evaluación local sigue disponible aunque la IA falle; nunca se descarta una oferta por un error de IA.</p>
                  </div>
                )}

                {detail && detail.history.length > 0 && (
                  <div>
                    <p className="label">Historial de estados</p>
                    <ol className="space-y-2">
                      {detail.history.map((h) => (
                        <li key={h.id} className="flex gap-2.5 text-xs">
                          <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-primary/60" />
                          <div>
                            <p className="font-medium">{h.from_status ? `${statusMeta(h.from_status).label} → ` : ''}{statusMeta(h.to_status).label}</p>
                            <p className="text-[11px] text-muted">{formatDateTime(h.created_at)}{h.note ? ` · ${h.note}` : ''}</p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </section>

              {/* Duplicados */}
              {detail && detail.group.length > 1 && (
                <section className="card-pad">
                  <h3 className="text-sm font-bold">También publicada en</h3>
                  <p className="mt-0.5 text-xs text-muted">Detectamos esta misma oferta en otros portales. Se conservan ambos registros y enlaces.</p>
                  <ul className="mt-2 space-y-1.5">
                    {detail.group.filter((g) => g.id !== job.id).map((g) => (
                      <li key={g.id}>
                        <a href={g.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline">
                          <Icon name="external" className="h-3.5 w-3.5" />{g.platform} · {g.title}
                        </a>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}

          {job && tab === 'asistente' && (
            <AssistantPanel key={job.id} jobId={job.id} initialHistory={detail?.answersHistory || []} />
          )}

          {job && tab === 'entrevista' && <PracticePanel key={job.id} job={job} />}
          {job && tab === 'cv' && (
            <TailoredCvPanel jobId={job.id} cvAvailable={cvAvailable} />
          )}
        </div>
      </section>
    </div>
  );
}
