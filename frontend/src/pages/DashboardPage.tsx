import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { ActivityResponse, Profile, StatsResponse } from '../types';
import * as api from '../services/api';
import { useHealth } from '../context/HealthContext';
import { useAppEvents } from '../context/EventsContext';
import { Icon, type IconName } from '../components/icons';
import { MiniBars } from '../components/MiniBars';
import { cx, formatClp, formatDateTime, statusMeta, timeAgo } from '../utils/format';

interface KpiCardProps {
  label: string;
  value: string | number;
  hint?: string;
  icon: IconName;
  accent?: string;
  to?: string;
}

function KpiCard({ label, value, hint, icon, accent = 'bg-primary/10 text-primary', to }: KpiCardProps) {
  const inner = (
    <div className="card flex items-start gap-3 p-4 transition-shadow hover:shadow-md">
      <div className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', accent)}>
        <Icon name={icon} className="h-5 w-5" />
      </div>
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</p>
        <p className="mt-0.5 text-2xl font-extrabold leading-tight">{value}</p>
        {hint && <p className="mt-0.5 truncate text-[11px] text-muted" title={hint}>{hint}</p>}
      </div>
    </div>
  );
  return to ? <Link to={to} className="block rounded-xl">{inner}</Link> : inner;
}

/** Dashboard con KPIs, actividad reciente y accesos rápidos. */
export function DashboardPage() {
  const { health } = useHealth();
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [activity, setActivity] = useState<ActivityResponse | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [drafts, setDrafts] = useState<api.Draft[]>([]);
  const [draftError, setDraftError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const [s, a, p] = await Promise.all([
        api.getStats('all'),
        api.getActivity(),
        api.getProfile().catch(() => null),
      ]);
      setStats(s);
      api.getDrafts().then(items => { setDrafts(items); setDraftError(false); })
        .catch(() => { setDrafts([]); setDraftError(true); });
      setActivity(a);
      if (p) setProfile(p);
    } catch (err) {
      setError(api.getErrorText(err, 'No se pudo cargar el dashboard.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(false);
    const interval = window.setInterval(() => { if (document.visibilityState === 'visible') load(true); }, 60_000);
    return () => { window.clearInterval(interval); if (timerRef.current) window.clearTimeout(timerRef.current); };
  }, [load]);

  useAppEvents((event) => {
    if (!['jobs', 'bot', 'notification', 'profile'].includes(String(event.type)) || document.visibilityState !== 'visible') return;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => load(true), 1800);
  });

  const k = stats?.kpis;
  const name = profile?.firstName?.trim();
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Buenos días' : hour < 20 ? 'Buenas tardes' : 'Buenas noches';

  return (
    <div className="space-y-6">
      {/* Hero */}
      <section className="card relative overflow-hidden p-5 sm:p-6">
        <div className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-primary/10 blur-2xl" />
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-primary">{greeting}{name ? `, ${name}` : ''}</p>
            <h2 className="mt-1 text-xl font-bold sm:text-2xl">Tu búsqueda laboral, en resumen</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted">
              Datos reales de tu base local (historial completo). {k ? `Tienes ${k.totalActive} ofertas activas y ${k.highCompatibility} con compatibilidad alta (≥75).` : 'Cargando indicadores…'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/ofertas" className="btn-primary"><Icon name="briefcase" className="h-4 w-4" />Explorar ofertas</Link>
            <Link to="/bots" className="btn-secondary"><Icon name="bot" className="h-4 w-4" />Gestionar bots</Link>
            <Link to="/perfil" className="btn-secondary"><Icon name="file" className="h-4 w-4" />Mi perfil y CV</Link>
          </div>
        </div>
      </section>

      {health && !health.ai.ready && (
        <div className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-start gap-2">
            <Icon name="warning" className="mt-0.5 h-4 w-4 shrink-0" />
            <span>La IA no está disponible ({health.ai.reason || 'sin configurar'}). Las ofertas se evalúan con el motor local; nada se descarta automáticamente por este motivo.</span>
          </p>
          <Link to="/configuracion" className="shrink-0 font-semibold underline underline-offset-2">Ver configuración</Link>
        </div>
      )}

      {error && (
        <div className="card-pad flex flex-col items-start gap-2 border-red-200 dark:border-red-800/60">
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          <button className="btn-secondary" onClick={() => load(false)}>Reintentar</button>
        </div>
      )}

      {loading && !k && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => <div key={i} className="skeleton h-24 w-full" />)}
        </div>
      )}

      {k && (
        <>
          <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <KpiCard label="Ofertas activas" value={k.totalActive} hint={`${k.last24h} nuevas en 24 h · ${k.today} hoy`} icon="briefcase" accent="bg-indigo-100 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300" to="/ofertas" />
            <KpiCard label="Compatibilidad alta" value={k.highCompatibility} hint={`${k.excellentCompatibility} excelentes (≥90)`} icon="target" accent="bg-emerald-100 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300" to="/ofertas" />
            <KpiCard label="Pendientes de revisar" value={k.pending} hint="Ofertas nuevas sin gestionar" icon="eye" accent="bg-sky-100 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300" to="/ofertas" />
            <KpiCard label="Postulaciones activas" value={k.activeProcesses} hint={`${k.applied} postulaciones registradas`} icon="send" accent="bg-blue-100 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300" to="/postulaciones" />
            <KpiCard label="Entrevistas" value={k.interviews} hint="En estado entrevista o con fecha" icon="clock" accent="bg-amber-100 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300" to="/kanban" />
            <KpiCard label="Favoritas" value={k.favorites} hint={`${k.averageCompatibility ?? '—'}% compatibilidad promedio`} icon="heart" accent="bg-rose-100 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300" to="/favoritos" />
          </section>

          <div className="flex flex-wrap gap-2 text-xs">
            <span className="badge border-border bg-surface text-muted">Vencidas: <strong className="text-fg">{k.expired}</strong></span>
            <span className="badge border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">Posiblemente vencidas: <strong>{k.possiblyExpired}</strong></span>
            <span className="badge border-border bg-surface text-muted">Duplicados agrupados: <strong className="text-fg">{k.duplicates}</strong></span>
            <span className="badge border-border bg-surface text-muted">Descartadas: <strong className="text-fg">{k.discarded}</strong></span>
            <span className="badge border-border bg-surface text-muted">Total encontradas: <strong className="text-fg">{k.totalFound}</strong></span>
          </div>

          {draftError && <p className="text-sm text-muted">No se pudieron preparar los CV. Puedes generarlos desde cada oferta.</p>}
          {drafts.length > 0 && <section className="card-pad space-y-2">
            <h3 className="text-sm font-bold">CV listos para revisar</h3>
            <p className="text-xs text-muted">Hasta tres ofertas de los últimos 30 días con compatibilidad desde 85 %, sin alertas detectadas. Los PDF se preparan localmente y no se envían.</p>
            {drafts.map(d => <div key={d.id} className="flex items-center justify-between gap-3 border-t border-border py-2 text-sm">
              <Link className="min-w-0 hover:text-primary" to={'/ofertas?job=' + d.id}>{d.title} · {d.company || 'Sin empresa'} · {d.score}%</Link>
              <a className="btn-secondary shrink-0 px-2 py-1 text-xs" href={api.API_ORIGIN + d.downloadUrl}>Descargar CV</a>
            </div>)}
          </section>}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="card-pad lg:col-span-2">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold">Ofertas ingresadas por día (historial completo)</h3>
                <Link to="/estadisticas" className="text-xs font-medium text-primary hover:underline">Ver estadísticas</Link>
              </div>
              <MiniBars data={stats!.charts.offersPerDay} />
            </div>
            <div className="card-pad">
              <h3 className="mb-3 text-sm font-bold">Distribución por compatibilidad</h3>
              <MiniBars data={stats!.charts.byCompatibilityLevel} orientation="horizontal" color="bg-emerald-500" emptyText="Aún no hay ofertas evaluadas." />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="card-pad">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold">Últimas ofertas recibidas</h3>
                <Link to="/ofertas" className="text-xs font-medium text-primary hover:underline">Ver todas</Link>
              </div>
              {activity?.recentJobs.length ? (
                <ul className="divide-y divide-border/70">
                  {activity.recentJobs.slice(0, 6).map((j) => (
                    <li key={j.id} className="flex items-center gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <Link to={`/ofertas?job=${j.id}`} className="block truncate text-sm font-medium hover:text-primary">{j.title}</Link>
                        <p className="truncate text-xs text-muted">{j.company || 'Empresa no informada'} · {j.platform}{j.location ? ` · ${j.location}` : ''} · {timeAgo(j.published_at || j.created_at)}</p>
                      </div>
                      {typeof j.compatibility_score === 'number' && (
                        <span className={cx('shrink-0 rounded-lg px-2 py-1 text-xs font-bold', j.compatibility_score >= 75 ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300' : j.compatibility_score >= 60 ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300' : 'bg-orange-50 text-orange-700 dark:bg-orange-950/50 dark:text-orange-300')}>
                          {j.compatibility_score}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : <p className="py-6 text-center text-xs text-muted">Aún no hay ofertas registradas.</p>}
            </div>

            <div className="card-pad">
              <h3 className="mb-3 text-sm font-bold">Actividad reciente</h3>
              {activity && (activity.statusChanges.length > 0 || activity.botRuns.length > 0) ? (
                <ul className="space-y-2.5">
                  {activity.statusChanges.slice(0, 5).map((s) => (
                    <li key={`s${s.id}`} className="flex items-start gap-2.5 text-xs">
                      <span className={cx('mt-1 h-2 w-2 shrink-0 rounded-full', s.to_status === 'Postulado' ? 'bg-blue-500' : s.to_status === 'Entrevista' ? 'bg-amber-500' : s.to_status === 'Descartado' ? 'bg-slate-400' : 'bg-primary')} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate"><span className="font-medium">{s.title || `Oferta #${s.job_id}`}</span> pasó a <span className="font-semibold">{statusMeta(s.to_status).label}</span></p>
                        <p className="text-[11px] text-muted">{s.company ? `${s.company} · ` : ''}{formatDateTime(s.created_at)}</p>
                      </div>
                    </li>
                  ))}
                  {activity.botRuns.slice(0, 3).map((r) => (
                    <li key={`b${r.id}`} className="flex items-start gap-2.5 text-xs">
                      <span className={cx('mt-1 h-2 w-2 shrink-0 rounded-full', r.status === 'error' ? 'bg-red-500' : 'bg-violet-500')} />
                      <div className="min-w-0 flex-1">
                        <p>Bot <span className="font-semibold">{r.platform}</span>: {r.jobs_found} encontradas, {r.jobs_new} nuevas{r.errors > 0 ? `, ${r.errors} errores` : ''}</p>
                        <p className="text-[11px] text-muted">{formatDateTime(r.started_at)}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : <p className="py-6 text-center text-xs text-muted">Sin actividad reciente. Ejecuta un bot o gestiona tus ofertas.</p>}
            </div>
          </div>

          <p className="text-[11px] text-muted">
            Rango de los indicadores: historial completo de tu base local. Monto referencial de sueldos publicados: {formatClp(stats!.charts.salaryPublished.average) || 'sin datos'}.
          </p>
        </>
      )}
    </div>
  );
}
