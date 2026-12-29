import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { StatsResponse } from '../types';
import * as api from '../services/api';
import { useAppEvents } from '../context/EventsContext';
import { MiniBars } from '../components/MiniBars';
import { Icon } from '../components/icons';
import { cx, formatClp } from '../utils/format';

const RANGES = [
  { value: 'today', label: 'Hoy' },
  { value: '7d', label: '7 días' },
  { value: '30d', label: '30 días' },
  { value: '90d', label: '90 días' },
  { value: 'all', label: 'Todo' },
];
const LS_RANGE = 'stats-range';

interface KpiProps { label: string; value: string | number; hint?: string; accent?: string }

function Kpi({ label, value, hint, accent = 'text-fg' }: KpiProps) {
  return (
    <div className="card p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</p>
      <p className={cx('mt-1 text-2xl font-extrabold leading-tight', accent)}>{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-muted">{hint}</p>}
    </div>
  );
}

function ChartCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="card-pad">
      <div className="mb-3">
        <h3 className="text-sm font-bold">{title}</h3>
        {subtitle && <p className="text-[11px] text-muted">{subtitle}</p>}
      </div>
      {children}
    </section>
  );
}

/** Estadísticas de la búsqueda con filtros temporales y gráficos propios. */
export function StatsPage() {
  const [range, setRange] = useState<string>(() => {
    try { return localStorage.getItem(LS_RANGE) || 'all'; } catch { return 'all'; }
  });
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const seqRef = useRef(0);

  const load = useCallback(async (r: string, silent = false) => {
    const id = ++seqRef.current;
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await api.getStats(r);
      if (id === seqRef.current) setStats(res);
    } catch (err) {
      if (id === seqRef.current) setError(api.getErrorText(err, 'No se pudieron cargar las estadísticas.'));
    } finally {
      if (id === seqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    try { localStorage.setItem(LS_RANGE, range); } catch { /* ignorar */ }
    load(range, false);
  }, [range, load]);

  useEffect(() => {
    const interval = window.setInterval(() => { if (document.visibilityState === 'visible') load(range, true); }, 60_000);
    return () => { window.clearInterval(interval); if (timerRef.current) window.clearTimeout(timerRef.current); };
  }, [range, load]);

  useAppEvents((event) => {
    if (!['jobs', 'bot'].includes(String(event.type)) || document.visibilityState !== 'visible') return;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => load(range, true), 2000);
  });

  const k = stats?.kpis;
  const c = stats?.charts;

  return (
    <div className="space-y-5">
      <div className="card flex flex-wrap items-center gap-3 p-3 sm:p-4">
        <div className="flex items-center gap-2 text-sm font-semibold"><Icon name="chart" className="h-4 w-4 text-primary" />Período</div>
        <div className="flex flex-wrap gap-1.5">
          {RANGES.map((r) => (
            <button
              key={r.value}
              type="button"
              onClick={() => setRange(r.value)}
              className={cx(
                'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                range === r.value ? 'border-primary bg-primary text-white shadow-sm' : 'border-border bg-surface text-muted hover:border-primary/40 hover:text-fg',
              )}
              aria-pressed={range === r.value}
            >
              {r.label}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        {stats && <span className="text-[11px] text-muted">Actualizado: {new Date(stats.generatedAt).toLocaleTimeString('es-CL')}</span>}
        <button type="button" className="btn-ghost px-2.5" onClick={() => load(range, false)} aria-label="Actualizar estadísticas" disabled={loading}>
          <Icon name="refresh" className={cx('h-4 w-4', loading && 'animate-spin')} />
        </button>
      </div>

      {error && (
        <div className="card-pad flex flex-wrap items-center justify-between gap-3 border-red-200 dark:border-red-800/60">
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          <button className="btn-secondary" onClick={() => load(range, false)}>Reintentar</button>
        </div>
      )}

      {loading && !stats && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="skeleton h-24" />)}</div>
      )}

      {stats && k && c && (
        <>
          <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="Ofertas encontradas" value={k.totalFound} hint={`${k.totalActive} activas (sin duplicados)`} />
            <Kpi label="Nuevas hoy" value={k.today} hint={`${k.last24h} en las últimas 24 h`} />
            <Kpi label="Alta compatibilidad" value={k.highCompatibility} hint={`${k.excellentCompatibility} excelentes (≥90)`} accent="text-emerald-600 dark:text-emerald-400" />
            <Kpi label="Compatibilidad promedio" value={k.averageCompatibility !== null ? `${k.averageCompatibility}%` : '—'} hint="Sobre ofertas evaluadas" accent="text-primary" />
            <Kpi label="Postulaciones" value={k.applied} hint={`${k.activeProcesses} procesos activos`} accent="text-blue-600 dark:text-blue-400" />
            <Kpi label="Entrevistas" value={k.interviews} hint="Estado entrevista o fecha registrada" accent="text-amber-600 dark:text-amber-400" />
            <Kpi label="Pendientes de revisar" value={k.pending} hint={`${k.discarded} descartadas`} accent="text-sky-600 dark:text-sky-400" />
            <Kpi label="Favoritas" value={k.favorites} hint={`${k.expired} vencidas · ${k.possiblyExpired} posiblemente vencidas`} accent="text-rose-600 dark:text-rose-400" />
          </section>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCard title="Ofertas encontradas por día" subtitle="Altas registradas en la base local">
              <MiniBars data={c.offersPerDay} />
            </ChartCard>
            <ChartCard title="Postulaciones por semana" subtitle="Últimas 8 semanas">
              <MiniBars data={c.applicationsPerWeek} color="bg-blue-500" />
            </ChartCard>

            <ChartCard title="Resultados por portal" subtitle="Ofertas únicas incorporadas durante el período">
              {c.portalResults.length ? <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead><tr>{['Portal','Ofertas','Postulaciones','Entrevistas'].map(t => <th key={t} className="py-2 pr-3 text-muted">{t}</th>)}</tr></thead>
                  <tbody>{c.portalResults.map(p => <tr key={p.platform} className="border-t border-border">
                    <th className="py-2 pr-3 font-medium">{p.platform}</th><td>{p.total}</td><td>{p.applied}</td><td>{p.interviews}</td>
                  </tr>)}</tbody>
                </table></div> : <p className="text-sm text-muted">Sin ofertas para este período.</p>}
              <p className="mt-3 text-xs text-muted">{c.peak
                ? 'Prueba revisar entre las ' + c.peak.label + ' (Santiago). Es la franja con más publicaciones registradas (' + c.peak.count + '), incluidas horas aproximadas.'
                : 'Para recomendar un horario se necesitan 15 publicaciones con hora en al menos tres días.'}</p>
            </ChartCard>
            <ChartCard title="Empresas con más ofertas" subtitle="Se excluyen duplicados y empresas sin identificar">
              <MiniBars data={c.employers} orientation="horizontal" color="bg-indigo-500" />
            </ChartCard>
            <ChartCard title="Ofertas por portal">
              <MiniBars data={c.byPlatform} orientation="horizontal" color="bg-indigo-500" />
            </ChartCard>
            <ChartCard title="Ofertas por modalidad">
              <MiniBars data={c.byModality} orientation="horizontal" color="bg-violet-500" />
            </ChartCard>

            <ChartCard title="Distribución por compatibilidad">
              <MiniBars data={c.byCompatibilityLevel} orientation="horizontal" color="bg-emerald-500" />
            </ChartCard>
            <ChartCard title="Ofertas por ubicación" subtitle="Principales ciudades o regiones">
              <MiniBars data={c.byLocation} orientation="horizontal" color="bg-sky-500" maxItems={10} />
            </ChartCard>

            <ChartCard title="Tecnologías más solicitadas" subtitle="Detectadas en las ofertas del período">
              <MiniBars data={c.topTechnologies} orientation="horizontal" color="bg-violet-500" maxItems={12} />
            </ChartCard>
            <ChartCard title="Habilidades por acreditar" subtitle="Si ya las manejas, incluye ejemplos concretos en tu CV. Si no, prioriza las más solicitadas.">
              <MiniBars data={c.topMissingSkills} orientation="horizontal" color="bg-amber-500" maxItems={10} />
            </ChartCard>

            <ChartCard title="Ofertas por estado de postulación">
              <MiniBars data={c.byStatus} orientation="horizontal" color="bg-blue-500" />
            </ChartCard>

            <ChartCard title="Sueldos publicados" subtitle={`${c.salaryPublished.count} oferta(s) con información de sueldo`}>
              <div className="mb-3 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-surface2 px-2 py-2">
                  <p className="text-[10px] font-semibold uppercase text-muted">Mínimo</p>
                  <p className="text-sm font-bold">{formatClp(c.salaryPublished.min) || '—'}</p>
                </div>
                <div className="rounded-lg bg-surface2 px-2 py-2">
                  <p className="text-[10px] font-semibold uppercase text-muted">Promedio</p>
                  <p className="text-sm font-bold text-primary">{formatClp(c.salaryPublished.average) || '—'}</p>
                </div>
                <div className="rounded-lg bg-surface2 px-2 py-2">
                  <p className="text-[10px] font-semibold uppercase text-muted">Máximo</p>
                  <p className="text-sm font-bold">{formatClp(c.salaryPublished.max) || '—'}</p>
                </div>
              </div>
              <p className="mb-2 text-xs font-semibold">Mediana de sueldos por familia de cargos</p>
              {c.salaryReferences.length ? c.salaryReferences.map(r => (
                <div key={r.role} className="mb-2 flex justify-between gap-2 text-xs"><span className="capitalize">{r.role} ({r.count})</span><strong>{formatClp(r.median)}</strong></div>
              )) : <p className="mb-2 text-xs text-muted">Aún no hay cinco sueldos publicados para una misma familia.</p>}
              <p className="mb-3 text-xs text-muted">Referencia local basada en el punto medio de los rangos publicados. Puede incluir distintas jornadas.</p>
              <MiniBars data={c.salaryPublished.buckets} orientation="horizontal" color="bg-emerald-500" emptyText="Sin sueldos publicados en el período." />
              {c.salaryPublished.recent.length > 0 && (
                <div className="mt-4 border-t border-border/70 pt-3">
                  <p className="label">Últimas ofertas con sueldo</p>
                  <ul className="divide-y divide-border/60">
                    {c.salaryPublished.recent.map((r) => (
                      <li key={r.id} className="flex items-center justify-between gap-3 py-1.5 text-xs">
                        <Link to={`/ofertas?job=${r.id}`} className="min-w-0 flex-1 truncate hover:text-primary" title={`${r.title}${r.company ? ` · ${r.company}` : ''}`}>
                          {r.title}{r.company ? <span className="text-muted"> · {r.company}</span> : null}
                        </Link>
                        <span className="shrink-0 font-semibold text-emerald-700 dark:text-emerald-400">{r.salary_text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </ChartCard>
          </div>

          <p className="text-[11px] text-muted">
            Los indicadores excluyen ofertas duplicadas donde corresponde. El rango «Hoy» muestra solo altas de hoy; «Todo» considera el historial completo.
          </p>
        </>
      )}
    </div>
  );
}
