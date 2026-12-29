import { useEffect, useState } from 'react';
import type { BotInfo, BotRun } from '../types';
import * as api from '../services/api';
import { useBots } from '../hooks/useBots';
import { useToast } from '../context/ToastContext';
import { Icon } from '../components/icons';
import { cx, formatDateTime, formatDuration, timeAgo } from '../utils/format';

const PLATFORM_DESC: Record<string, string> = {
  Computrabajo: 'Recolecta ofertas públicas de Computrabajo con navegador automatizado (Playwright).',
  Indeed: 'Recolecta ofertas públicas de Indeed con navegador automatizado (Playwright).',
  Trabajando: 'Recolecta ofertas públicas de Trabajando.com con navegador automatizado (Playwright).',
  Chiletrabajos: 'Recolecta ofertas públicas de Chiletrabajos con navegador automatizado (Playwright).',
  GetOnBoard: 'Usa la API JSON pública de GetOnBoard y enriquece cada oferta con sus datos estructurados.',
};

function statusChip(bot: BotInfo) {
  if (bot.running) return { label: bot.stopRequested ? 'Deteniendo…' : 'Ejecutándose', cls: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300', pulse: !bot.stopRequested };
  if (bot.config.paused) return { label: 'Programación en pausa', cls: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300', pulse: false };
  if (bot.status.status === 'stopped') return { label: 'Detenido', cls: 'border-border text-muted', pulse: false };
  if (bot.status.status === 'error') return { label: 'Último intento con error', cls: 'border-red-200 bg-red-50 text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300', pulse: false };
  if (bot.config.enabled && bot.config.next_run_at) return { label: 'Programado', cls: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800/60 dark:bg-sky-950/40 dark:text-sky-300', pulse: false };
  return { label: 'Inactivo', cls: 'border-border bg-surface2 text-muted', pulse: false };
}

function RunStatusBadge({ status }: { status: string }) {
  const cls = status === 'error' ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300'
    : status === 'running' ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300'
      : status === 'stopped' ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300'
        : 'border-border bg-surface2 text-muted';
  return <span className={cx('badge', cls)}>{status}</span>;
}

interface BotCardProps {
  bot: BotInfo;
  isBusy: boolean;
  onStart: () => void;
  onStop: () => void;
  onPause: () => void;
  onSave: (config: Record<string, unknown>) => Promise<void>;
}

function BotCard({ bot, isBusy, onStart, onStop, onPause, onSave }: BotCardProps) {
  const [editing, setEditing] = useState(false);
  const [keywords, setKeywords] = useState(bot.config.keywords || '');
  const [frequency, setFrequency] = useState(String(bot.config.frequency_hours ?? 4));
  const [maxPages, setMaxPages] = useState(String(bot.config.max_pages ?? 3));
  const [maxMinutes, setMaxMinutes] = useState(String(Math.round((bot.config.max_duration_ms || 1200000) / 60000)));
  const [enabled, setEnabled] = useState(bot.config.enabled);
  const [runSoon, setRunSoon] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setKeywords(bot.config.keywords || '');
    setFrequency(String(bot.config.frequency_hours ?? 4));
    setMaxPages(String(bot.config.max_pages ?? 3));
    setMaxMinutes(String(Math.round((bot.config.max_duration_ms || 1200000) / 60000)));
    setEnabled(bot.config.enabled);
  }, [bot.config]);

  const chip = statusChip(bot);
  const last = bot.lastRun;

  const handleSave = async () => {
    setSaving(true);
    try {
      const mins = Math.min(120, Math.max(1, Number(maxMinutes) || 20));
      await onSave({
        keywords,
        frequency_hours: Math.min(168, Math.max(0, Number(frequency) || 0)),
        max_pages: Math.min(10, Math.max(1, Number(maxPages) || 3)),
        max_duration_ms: mins * 60000,
        enabled,
        runSoon: enabled && runSoon,
      });
      setRunSoon(false);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <article className="card flex flex-col overflow-hidden">
      <div className="flex items-start gap-3 border-b border-border/70 p-4">
        <div className={cx('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', bot.running ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-primary/10 text-primary')}>
          <Icon name="bot" className="h-6 w-6" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-bold">{bot.name}</h3>
            <span className={cx('badge', chip.cls)}>
              {chip.pulse && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />}
              {chip.label}
            </span>
          </div>
          <p className="mt-0.5 text-xs leading-relaxed text-muted">{PLATFORM_DESC[bot.name] || bot.label}</p>
          <p className="mt-1 text-[11px] text-muted">
            {bot.needsBrowser ? 'Requiere navegador (Playwright)' : 'Usa API pública, sin navegador'}
            {bot.config.next_run_at ? ` · Próxima ejecución programada: ${formatDateTime(bot.config.next_run_at)}` : ''}
          </p>
        </div>
      </div>

      <div className="space-y-3 p-4">
        {(bot.running || !!bot.status.last_error) && (
          <div className="rounded-lg border border-border bg-surface2/60 px-3 py-2 text-xs">
            {bot.running && (
              <p className="font-medium text-emerald-700 dark:text-emerald-400">
                Ejecutándose{bot.status.keyword ? ` con «${bot.status.keyword}»` : ''} · {bot.status.jobs_found} ofertas encontradas
                {bot.status.started_at ? ` · iniciado ${timeAgo(bot.status.started_at)}` : ''}
              </p>
            )}
            {bot.status.last_error && (
              <p className="mt-1 break-words text-red-600 dark:text-red-400">Último error: {bot.status.last_error}</p>
            )}
          </div>
        )}

        {last ? (
          <div>
            <p className="label">Última ejecución</p>
            <div className="grid grid-cols-3 gap-2 text-center sm:grid-cols-6">
              {[
                ['Encontradas', last.jobs_found],
                ['Nuevas', last.jobs_new],
                ['Duplicados', last.duplicates],
                ['Descartadas', last.discarded],
                ['Errores', last.errors],
                ['Duración', formatDuration(last.duration_ms)],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-lg border border-border bg-surface2/50 px-1.5 py-1.5">
                  <p className="text-sm font-bold leading-tight">{value}</p>
                  <p className="text-[10px] text-muted">{label}</p>
                </div>
              ))}
            </div>
            <p className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-muted">
              <RunStatusBadge status={last.status} />
              <span>{formatDateTime(last.started_at)}{last.keyword ? ` · «${last.keyword}»` : ''}</span>
            </p>
            {last.error_message && <p className="mt-1 break-words text-[11px] text-red-600 dark:text-red-400">{last.error_message}</p>}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted">Este bot aún no tiene ejecuciones registradas.</p>
        )}

        <div className="flex flex-wrap gap-2">
          {bot.running ? (
            <button type="button" className="btn-danger px-3 py-1.5 text-xs" onClick={onStop} disabled={isBusy || bot.stopRequested}>
              <Icon name="stop" className="h-3.5 w-3.5" />{bot.stopRequested ? 'Deteniendo…' : 'Detener'}
            </button>
          ) : (
            <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={onStart} disabled={isBusy || bot.config.paused}>
              <Icon name="play" className="h-3.5 w-3.5" />{isBusy ? 'Iniciando…' : 'Ejecutar ahora'}
            </button>
          )}
          <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={onPause} disabled={isBusy || bot.running}>
            <Icon name={bot.config.paused ? 'play' : 'pause'} className="h-3.5 w-3.5" />
            {bot.config.paused ? 'Reanudar programación' : 'Pausar programación'}
          </button>
          <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => setEditing((e) => !e)} aria-expanded={editing}>
            <Icon name="settings" className="h-3.5 w-3.5" />{editing ? 'Cerrar configuración' : 'Configurar'}
          </button>
        </div>

        {editing && (
          <div className="space-y-3 rounded-xl border border-border bg-surface2/40 p-3 animate-fade-in">
            <div>
              <label className="label" htmlFor={`kw-${bot.key}`}>Palabras clave del bot (opcional)</label>
              <input
                id={`kw-${bot.key}`}
                className="input"
                placeholder="Vacío = usar las palabras clave de tu perfil"
                value={keywords}
                onChange={(e) => setKeywords(e.target.value)}
                maxLength={400}
              />
              <p className="mt-1 text-[11px] text-muted">Separa varias búsquedas con coma. Si lo dejas vacío, el bot usa las palabras clave de tu perfil.</p>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="label" htmlFor={`freq-${bot.key}`}>Frecuencia (h)</label>
                <input id={`freq-${bot.key}`} type="number" min={0} max={168} className="input" value={frequency} onChange={(e) => setFrequency(e.target.value)} />
                <p className="mt-0.5 text-[10px] text-muted">0 = solo manual</p>
              </div>
              <div>
                <label className="label" htmlFor={`pages-${bot.key}`}>Páginas máx.</label>
                <input id={`pages-${bot.key}`} type="number" min={1} max={10} className="input" value={maxPages} onChange={(e) => setMaxPages(e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor={`dur-${bot.key}`}>Duración máx. (min)</label>
                <input id={`dur-${bot.key}`} type="number" min={1} max={120} className="input" value={maxMinutes} onChange={(e) => setMaxMinutes(e.target.value)} />
              </div>
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--primary))]" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
              Activar ejecución automática según la frecuencia
            </label>
            {enabled && (
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--primary))]" checked={runSoon} onChange={(e) => setRunSoon(e.target.checked)} />
                Programar próxima ejecución pronto (en aproximadamente 1 minuto)
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={handleSave} disabled={saving || isBusy}>
                <Icon name="save" className="h-3.5 w-3.5" />{saving ? 'Guardando…' : 'Guardar configuración'}
              </button>
              <button type="button" className="btn-ghost px-3 py-1.5 text-xs" onClick={() => setEditing(false)}>Cancelar</button>
            </div>
          </div>
        )}

        {bot.history.length > 0 && (
          <details className="group">
            <summary className="flex cursor-pointer items-center justify-between rounded-lg px-1 py-1.5 text-xs font-semibold text-muted hover:text-fg">
              <span>Historial de ejecuciones ({bot.history.length})</span>
              <Icon name="chevronDown" className="h-4 w-4 transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-1 overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="text-muted">
                  <tr className="border-b border-border">
                    <th className="py-1.5 pr-2 font-semibold">Inicio</th>
                    <th className="py-1.5 pr-2 font-semibold">Estado</th>
                    <th className="py-1.5 pr-2 text-right font-semibold">Encontradas</th>
                    <th className="py-1.5 pr-2 text-right font-semibold">Nuevas</th>
                    <th className="py-1.5 pr-2 text-right font-semibold">Dup.</th>
                    <th className="py-1.5 pr-2 text-right font-semibold">Errores</th>
                    <th className="py-1.5 text-right font-semibold">Duración</th>
                  </tr>
                </thead>
                <tbody>
                  {bot.history.map((r) => (
                    <tr key={r.id} className="border-b border-border/50 last:border-0">
                      <td className="py-1.5 pr-2 whitespace-nowrap">{formatDateTime(r.started_at)}</td>
                      <td className="py-1.5 pr-2"><RunStatusBadge status={r.status} /></td>
                      <td className="py-1.5 pr-2 text-right">{r.jobs_found}</td>
                      <td className="py-1.5 pr-2 text-right font-semibold text-emerald-600 dark:text-emerald-400">{r.jobs_new}</td>
                      <td className="py-1.5 pr-2 text-right">{r.duplicates}</td>
                      <td className="py-1.5 pr-2 text-right">{r.errors}</td>
                      <td className="py-1.5 text-right whitespace-nowrap">{formatDuration(r.duration_ms)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </div>
    </article>
  );
}

function RunsTable({ runs }: { runs: BotRun[] }) {
  if (runs.length === 0) return <p className="py-6 text-center text-xs text-muted">Aún no hay ejecuciones registradas.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="text-[11px] uppercase tracking-wide text-muted">
          <tr className="border-b border-border">
            <th className="py-2 pr-3 font-semibold">Inicio</th>
            <th className="py-2 pr-3 font-semibold">Bot</th>
            <th className="py-2 pr-3 font-semibold">Estado</th>
            <th className="py-2 pr-3 text-right font-semibold">Encontradas</th>
            <th className="py-2 pr-3 text-right font-semibold">Nuevas</th>
            <th className="py-2 pr-3 text-right font-semibold">Duplicados</th>
            <th className="py-2 pr-3 text-right font-semibold">Errores</th>
            <th className="py-2 text-right font-semibold">Duración</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r.id} className="border-b border-border/50 last:border-0">
              <td className="py-2 pr-3 whitespace-nowrap text-muted">{formatDateTime(r.started_at)}</td>
              <td className="py-2 pr-3 font-medium">{r.platform}</td>
              <td className="py-2 pr-3"><RunStatusBadge status={r.status} /></td>
              <td className="py-2 pr-3 text-right">{r.jobs_found}</td>
              <td className="py-2 pr-3 text-right font-semibold text-emerald-600 dark:text-emerald-400">{r.jobs_new}</td>
              <td className="py-2 pr-3 text-right">{r.duplicates}</td>
              <td className="py-2 pr-3 text-right">{r.errors}</td>
              <td className="py-2 text-right whitespace-nowrap text-muted">{formatDuration(r.duration_ms)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Panel de control de bots: estado, configuración, historial y eventos en vivo. */
export function BotsPage() {
  const { toast } = useToast();
  const { bots, logs, runs, loading, error, busy, live, refresh, start, stop, pause, saveConfig, startAll, stopAll } = useBots();

  const handleStart = async (platform: string) => {
    try {
      const res = await start(platform) as { message?: string } | undefined;
      toast(res?.message || `Bot ${platform} iniciado. Las ofertas nuevas aparecerán automáticamente.`, 'success');
    } catch (err) {
      toast(api.getErrorText(err, `No se pudo iniciar el bot ${platform}.`), 'error');
    }
  };
  const handleStop = async (platform: string) => {
    try { await stop(platform); toast(`Deteniendo el bot ${platform}…`, 'info'); }
    catch (err) { toast(api.getErrorText(err, `No se pudo detener el bot ${platform}.`), 'error'); }
  };
  const handlePause = async (bot: BotInfo) => {
    try {
      await pause(bot.name, !bot.config.paused);
      toast(bot.config.paused ? `Programación de ${bot.name} reanudada.` : `Programación de ${bot.name} pausada.`, 'success');
    } catch (err) { toast(api.getErrorText(err, 'No se pudo cambiar la pausa.'), 'error'); }
  };
  const handleSave = async (platform: string, config: Record<string, unknown>) => {
    try {
      await saveConfig(platform, config);
      toast(`Configuración de ${platform} guardada.`, 'success');
    } catch (err) {
      toast(api.getErrorText(err, 'No se pudo guardar la configuración.'), 'error');
      throw err;
    }
  };
  const handleStartAll = async () => {
    try {
      const res = await startAll() as { results?: Array<{ platform: string; started: boolean; message: string }> } | undefined;
      const results = res?.results || [];
      const started = results.filter((r) => r.started).length;
      const skipped = results.filter((r) => !r.started).length;
      toast(started ? `Se iniciaron ${started} bot(s)${skipped ? `; ${skipped} no se iniciaron (en ejecución, en pausa o sin cuota)` : ''}.` : 'No se pudo iniciar ningún bot. Revisa el estado y la cuota de IA.', started ? 'success' : 'info');
    } catch (err) { toast(api.getErrorText(err, 'No se pudieron iniciar los bots.'), 'error'); }
  };
  const handleStopAll = async () => {
    try { await stopAll(); toast('Deteniendo todos los bots en ejecución…', 'info'); }
    catch (err) { toast(api.getErrorText(err, 'No se pudieron detener los bots.'), 'error'); }
  };

  const runningCount = bots.filter((b) => b.running).length;

  return (
    <div className="space-y-5">
      {/* Cabecera */}
      <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold"><Icon name="bot" className="h-4 w-4 text-primary" />Recolección automática{runningCount > 0 ? ` · ${runningCount} en ejecución` : ''}</p>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted">
            Los bots solo leen ofertas públicas y las guardan en tu base local. No inician sesión ni postulan por ti. Cada oferta nueva se evalúa con el motor local y, si la IA está disponible, se refina por lotes.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={handleStartAll} disabled={!!busy['__all__'] || loading}>
            <Icon name="play" className="h-3.5 w-3.5" />{busy['__all__'] ? 'Procesando…' : 'Ejecutar todos'}
          </button>
          <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={handleStopAll} disabled={!!busy['__all__'] || runningCount === 0}>
            <Icon name="stop" className="h-3.5 w-3.5" />Detener todos
          </button>
          <button type="button" className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => refresh(false)} aria-label="Actualizar estado de bots" disabled={loading}>
            <Icon name="refresh" className={cx('h-4 w-4', loading && 'animate-spin')} />
          </button>
        </div>
      </div>

      {error && (
        <div className="card-pad flex flex-wrap items-center justify-between gap-3 border-red-200 dark:border-red-800/60">
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          <button className="btn-secondary" onClick={() => refresh(false)}>Reintentar</button>
        </div>
      )}

      {loading && bots.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="skeleton h-72" />)}</div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {bots.map((bot) => (
            <BotCard
              key={bot.key}
              bot={bot}
              isBusy={!!busy[bot.name]}
              onStart={() => handleStart(bot.name)}
              onStop={() => handleStop(bot.name)}
              onPause={() => handlePause(bot)}
              onSave={(config) => handleSave(bot.name, config)}
            />
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        {/* Eventos en vivo */}
        <section className="card-pad">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold">Actividad en vivo</h3>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-muted"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />SSE</span>
          </div>
          {live.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted">Los eventos de los bots (inicio, avance, fin, errores) aparecerán aquí en tiempo real.</p>
          ) : (
            <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {live.map((e) => (
                <li key={e.id} className="flex items-start gap-2 text-xs">
                  <span className={cx('mt-1 h-2 w-2 shrink-0 rounded-full', e.tone === 'error' ? 'bg-red-500' : e.tone === 'success' ? 'bg-emerald-500' : 'bg-primary')} />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{e.platform} <span className="font-normal text-muted">· {e.message}</span></p>
                    <p className="text-[10px] text-muted">{new Date(e.at).toLocaleTimeString('es-CL')}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Registro de errores por oferta */}
        <section className="card-pad xl:col-span-2">
          <h3 className="mb-3 text-sm font-bold">Registro reciente por oferta</h3>
          {logs.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted">Sin registros de procesamiento todavía.</p>
          ) : (
            <div className="max-h-72 overflow-y-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="sticky top-0 bg-surface text-muted">
                  <tr className="border-b border-border">
                    <th className="py-1.5 pr-2 font-semibold">Fecha</th>
                    <th className="py-1.5 pr-2 font-semibold">Portal</th>
                    <th className="py-1.5 pr-2 font-semibold">Estado</th>
                    <th className="py-1.5 pr-2 font-semibold">Oferta</th>
                    <th className="py-1.5 font-semibold">Detalle</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((l) => (
                    <tr key={l.id} className="border-b border-border/50 last:border-0">
                      <td className="whitespace-nowrap py-1.5 pr-2 text-muted">{formatDateTime(l.created_at)}</td>
                      <td className="py-1.5 pr-2">{l.platform}</td>
                      <td className="py-1.5 pr-2">
                        <span className={cx('badge px-1.5 py-0 text-[10px]', l.status === 'error' ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300' : l.status === 'duplicate' ? 'border-border bg-surface2 text-muted' : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300')}>
                          {l.status}
                        </span>
                      </td>
                      <td className="max-w-[140px] truncate py-1.5 pr-2" title={l.job_url}>{l.job_url}</td>
                      <td className="max-w-[240px] truncate py-1.5 text-muted" title={l.error_message || ''}>{l.error_message || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Historial global */}
      <section className="card-pad">
        <h3 className="mb-3 text-sm font-bold">Historial general de ejecuciones</h3>
        <RunsTable runs={runs} />
      </section>

      <p className="text-[11px] text-muted">
        <Icon name="info" className="mr-1 inline h-3.5 w-3.5" />
        Laborum y la Bolsa Nacional de Empleo (BNE) no están disponibles porque su acceso público no es viable de forma automatizada; revisa el detalle en Configuración.
      </p>
    </div>
  );
}
