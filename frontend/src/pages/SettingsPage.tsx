import { useCallback, useEffect, useState } from 'react';
import type { AIStatsResponse, PreferencesResponse, SettingsResponse } from '../types';
import * as api from '../services/api';
import { useHealth } from '../context/HealthContext';
import { useToast } from '../context/ToastContext';
import { Icon } from '../components/icons';
import { MiniBars } from '../components/MiniBars';
import { cx, formatBytes, formatClp, formatDateTime, timeAgo } from '../utils/format';

function StatBox({ label, value, accent = '' }: { label: string; value: string | number; accent?: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface2/50 px-3 py-2 text-center">
      <p className={cx('text-lg font-extrabold leading-tight', accent)}>{value}</p>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">{label}</p>
    </div>
  );
}

function topEntries(map: Record<string, number>, limit = 8): Array<[string, number]> {
  return Object.entries(map || {}).sort((a, b) => b[1] - a[1]).slice(0, limit);
}

/** Configuración: estado de IA, consumo, preferencias aprendidas, respaldos y mantenimiento. */
export function SettingsPage() {
  const { toast } = useToast();
  const { health, refresh: refreshHealth } = useHealth();
  const [settings, setSettings] = useState<SettingsResponse | null>(null);
  const [aiStats, setAiStats] = useState<AIStatsResponse | null>(null);
  const [prefs, setPrefs] = useState<PreferencesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [notifPerm, setNotifPerm] = useState<string>(() => (typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'));

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const [s, a, p] = await Promise.all([api.getSettings(), api.getAiStats(), api.getPreferences()]);
      setSettings(s);
      setAiStats(a);
      setPrefs(p);
      await refreshHealth();
    } catch (err) {
      setError(api.getErrorText(err, 'No se pudo cargar la configuración.'));
    } finally {
      setLoading(false);
    }
  }, [refreshHealth]);

  useEffect(() => { load(false); }, [load]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try { await fn(); }
    catch (err) { toast(api.getErrorText(err, 'La operación falló.'), 'error'); }
    finally { setBusy(null); }
  };

  const handleBackup = () => run('backup', async () => {
    const res = await api.createBackup();
    toast(`Respaldo creado: ${res.fileName}`, 'success');
    await load(true);
  });

  const handleRetryAi = () => run('retry', async () => {
    const res = await api.retryPendingAi(5);
    toast(`Ofertas revisadas: ${res.processed} · evaluadas: ${res.succeeded} · con error: ${res.failed}.`, 'success');
    await load(true);
  });

  const handleExpiry = () => run('expiry', async () => {
    const res = await api.checkExpiry(20);
    toast(`Revisión de vencimientos: ${res.checked} revisadas · ${res.active} activas · ${res.possiblyExpired} posiblemente vencidas · ${res.expired} vencidas · ${res.unverifiable} no verificables.`, 'success');
    await load(true);
  });

  const handleGenerateNotifications = () => run('notif', async () => {
    const res = await api.generateNotifications();
    toast(res.created > 0 ? `Se generaron ${res.created} notificación(es).` : 'No hay novedades nuevas para notificar.', 'success');
    await load(true);
  });

  const handleResetPrefs = () => run('reset', async () => {
    await api.resetPreferences();
    setConfirmReset(false);
    toast('El aprendizaje de preferencias se reinició.', 'success');
    await load(true);
  });

  const requestBrowserNotifications = async () => {
    if (typeof Notification === 'undefined') {
      toast('Este navegador no admite notificaciones de escritorio.', 'info');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      setNotifPerm(perm);
      toast(perm === 'granted' ? 'Notificaciones del navegador activadas para alertas de prioridad alta.' : 'No se concedió permiso para notificaciones del navegador.', perm === 'granted' ? 'success' : 'info');
    } catch {
      toast('No se pudo solicitar el permiso de notificaciones.', 'error');
    }
  };

  if (loading && !settings) {
    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {Array.from({ length: 4 }).map((_, i) => <div key={i} className="skeleton h-56" />)}
      </div>
    );
  }

  const ai = health?.ai;
  const quota = health?.aiQuota;

  return (
    <div className="space-y-5">
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <p className="text-sm text-muted">Ajustes del sistema, consumo de IA, respaldos y mantenimiento. Las claves de API viven solo en el archivo <code className="rounded bg-surface2 px-1 text-xs">backend/.env</code>.</p>
        <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => load(false)} disabled={loading}>
          <Icon name="refresh" className={cx('h-4 w-4', loading && 'animate-spin')} />Actualizar
        </button>
      </div>

      {error && (
        <div className="card-pad flex flex-wrap items-center justify-between gap-3 border-red-200 dark:border-red-800/60">
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          <button className="btn-secondary" onClick={() => load(false)}>Reintentar</button>
        </div>
      )}

      {/* IA y cuota */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <section className="card-pad">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-bold"><Icon name="sparkles" className="h-4 w-4 text-primary" />Proveedor de IA</h2>
            <span className={cx('badge', ai?.ready ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300' : 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300')}>
              {ai?.ready ? 'Disponible' : 'No disponible'}
            </span>
          </div>
          {ai ? (
            <dl className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
              <div className="rounded-lg bg-surface2 px-3 py-2"><dt className="text-[10px] font-semibold uppercase text-muted">Proveedor</dt><dd className="font-medium">{ai.provider === 'gemini' ? 'Google Gemini' : 'Compatible con OpenAI'}</dd></div>
              <div className="rounded-lg bg-surface2 px-3 py-2"><dt className="text-[10px] font-semibold uppercase text-muted">Modelo</dt><dd className="break-all font-medium">{ai.model || '—'}</dd></div>
              <div className="rounded-lg bg-surface2 px-3 py-2 sm:col-span-2"><dt className="text-[10px] font-semibold uppercase text-muted">URL base</dt><dd className="break-all font-medium">{ai.baseUrl || '—'}</dd></div>
              {!ai.ready && ai.reason && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300 sm:col-span-2">
                  <p className="font-semibold">Motivo: {ai.reason}</p>
                  {ai.retryAt && <p className="mt-0.5 text-[11px]">Reintento automático estimado: {formatDateTime(new Date(ai.retryAt).toISOString())}</p>}
                  <p className="mt-1 text-[11px]">Mientras la IA no esté disponible, las ofertas se evalúan con el motor local y el asistente responde con tus datos reales. Nada se descarta por un fallo de IA.</p>
                </div>
              )}
            </dl>
          ) : <p className="text-xs text-muted">No se pudo consultar el estado del backend.</p>}
          <p className="mt-3 text-[11px] leading-relaxed text-muted">
            Para configurar o cambiar de proveedor, edita <code className="rounded bg-surface2 px-1">backend/.env</code> (por ejemplo <code className="rounded bg-surface2 px-1">GEMINI_API_KEY</code> o <code className="rounded bg-surface2 px-1">AI_PROVIDER</code>, <code className="rounded bg-surface2 px-1">AI_BASE_URL</code>, <code className="rounded bg-surface2 px-1">AI_MODEL</code>) y reinicia el backend. La interfaz nunca muestra ni solicita claves.
          </p>
        </section>

        <section className="card-pad">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-bold"><Icon name="shield" className="h-4 w-4 text-primary" />Cuota y consumo de IA</h2>
          {quota ? (
            <div className="space-y-3">
              <div>
                <div className="mb-1 flex justify-between text-xs"><span className="font-medium">Uso diario total</span><span className="text-muted">{quota.totalUsed} / {quota.totalLimit} llamadas</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-border/60"><div className={cx('h-full rounded-full', quota.exhausted ? 'bg-red-500' : 'bg-primary')} style={{ width: `${Math.min(100, (quota.totalUsed / Math.max(1, quota.totalLimit)) * 100)}%` }} /></div>
              </div>
              <div>
                <div className="mb-1 flex justify-between text-xs"><span className="font-medium">Filtro IA de ofertas</span><span className="text-muted">{quota.filterCalls} / {quota.filterLimit} llamadas</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-border/60"><div className={cx('h-full rounded-full', quota.filterExhausted ? 'bg-red-500' : 'bg-emerald-500')} style={{ width: `${Math.min(100, (quota.filterCalls / Math.max(1, quota.filterLimit)) * 100)}%` }} /></div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(quota.byModel || {}).map(([model, used]) => (
                  <span key={model} className="badge border-border bg-surface2 text-muted">{model}: <strong className="text-fg">{used}</strong>/{quota.dailyLimitPerModel}</span>
                ))}
              </div>
              <p className="text-[11px] text-muted">La cuota se reinicia el {formatDateTime(new Date(quota.resetAt).toISOString())}. Las respuestas repetidas usan caché y no consumen cuota.</p>
            </div>
          ) : <p className="text-xs text-muted">Sin datos de cuota.</p>}

          <div className="mt-4 border-t border-border/70 pt-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold">Consumo últimos 7 días</p>
              <button type="button" className="btn-secondary px-2.5 py-1.5 text-xs" onClick={handleRetryAi} disabled={busy === 'retry'}>
                <Icon name="refresh" className={cx('h-3.5 w-3.5', busy === 'retry' && 'animate-spin')} />{busy === 'retry' ? 'Reintentando…' : 'Reintentar pendientes IA'}
              </button>
            </div>
            {aiStats ? (
              <>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <StatBox label="Hoy exitosas" value={aiStats.today.success} accent="text-emerald-600 dark:text-emerald-400" />
                  <StatBox label="Hoy caché" value={aiStats.today.cacheHits} accent="text-primary" />
                  <StatBox label="Hoy errores" value={aiStats.today.errors} accent={aiStats.today.errors ? 'text-red-600 dark:text-red-400' : ''} />
                  <StatBox label="Hoy omitidas" value={aiStats.today.skipped} />
                </div>
                <div className="mt-3 space-y-2">
                  <MiniBars
                    data={aiStats.daily.map((d) => ({ label: d.date.slice(5).replace('-', '/'), count: d.success + d.cacheHits }))}
                    color="bg-violet-500"
                    emptyText="Sin actividad de IA en los últimos 7 días."
                  />
                  {aiStats.byPurpose.length > 0 && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[11px]">
                        <thead className="text-muted"><tr className="border-b border-border"><th className="py-1 pr-2 font-semibold">Propósito</th><th className="py-1 pr-2 text-right font-semibold">Éxito</th><th className="py-1 pr-2 text-right font-semibold">Caché</th><th className="py-1 text-right font-semibold">Errores</th></tr></thead>
                        <tbody>
                          {aiStats.byPurpose.map((p) => (
                            <tr key={p.purpose} className="border-b border-border/50 last:border-0">
                              <td className="py-1 pr-2">{p.purpose}</td><td className="py-1 pr-2 text-right">{p.success}</td><td className="py-1 pr-2 text-right">{p.cacheHits}</td><td className="py-1 text-right">{p.errors}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {aiStats.recentErrors.length > 0 && (
                    <details>
                      <summary className="cursor-pointer text-[11px] font-semibold text-muted hover:text-fg">Errores recientes ({aiStats.recentErrors.length})</summary>
                      <ul className="mt-1 space-y-1 text-[11px] text-red-600 dark:text-red-400">
                        {aiStats.recentErrors.slice(0, 8).map((e) => (
                          <li key={e.id} className="break-words">{formatDateTime(e.created_at)} · {e.provider}{e.purpose ? ` · ${e.purpose}` : ''}: {e.message}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>
              </>
            ) : <p className="text-xs text-muted">Sin estadísticas de IA.</p>}
          </div>
        </section>
      </div>

      {/* Preferencias y respaldos */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <section className="card-pad">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-bold"><Icon name="target" className="h-4 w-4 text-primary" />Preferencias aprendidas</h2>
            {!confirmReset ? (
              <button type="button" className="btn-ghost px-2.5 py-1.5 text-xs text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/40" onClick={() => setConfirmReset(true)} disabled={!prefs || prefs.events === 0}>
                <Icon name="trash" className="h-3.5 w-3.5" />Reiniciar aprendizaje
              </button>
            ) : (
              <span className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-medium">¿Borrar todo el aprendizaje?</span>
                <button type="button" className="btn-danger px-2 py-1 text-xs" onClick={handleResetPrefs} disabled={busy === 'reset'}>{busy === 'reset' ? 'Borrando…' : 'Sí, reiniciar'}</button>
                <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={() => setConfirmReset(false)}>Cancelar</button>
              </span>
            )}
          </div>
          {prefs ? (
            prefs.events === 0 ? (
              <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-muted">
                Aún no hay suficiente actividad para aprender preferencias. Se alimenta cuando guardas, descartas o postulas ofertas. El ajuste es pequeño (−4 a +4 puntos de orden) y nunca modifica tu compatibilidad.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <StatBox label="Eventos" value={prefs.events} />
                  <StatBox label="Positivos" value={prefs.positiveCount} accent="text-emerald-600 dark:text-emerald-400" />
                  <StatBox label="Negativos" value={prefs.negativeCount} accent="text-red-600 dark:text-red-400" />
                  <StatBox label="Sueldo medio" value={formatClp(prefs.avgSalaryMid) || '—'} />
                </div>
                {([
                  ['Empresas', prefs.companies],
                  ['Palabras clave', prefs.tokens],
                  ['Modalidades', prefs.modalities],
                  ['Tecnologías', prefs.techs],
                  ['Ubicaciones', prefs.locations],
                ] as Array<[string, Record<string, number>]>).map(([label, map]) => {
                  const entries = topEntries(map);
                  if (!entries.length) return null;
                  return (
                    <div key={label}>
                      <p className="label">{label}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {entries.map(([name, count]) => (
                          <span key={name} className="rounded-full border border-border bg-surface2 px-2.5 py-0.5 text-[11px] text-muted">{name} <strong className="text-fg">×{count}</strong></span>
                        ))}
                      </div>
                    </div>
                  );
                })}
                {prefs.updatedAt && <p className="text-[11px] text-muted">Actualizado: {formatDateTime(prefs.updatedAt)}</p>}
              </div>
            )
          ) : <p className="text-xs text-muted">Sin datos de preferencias.</p>}
        </section>

        <section className="card-pad">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-bold"><Icon name="shield" className="h-4 w-4 text-primary" />Respaldos de la base de datos</h2>
            <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={handleBackup} disabled={busy === 'backup'}>
              <Icon name="download" className="h-3.5 w-3.5" />{busy === 'backup' ? 'Creando…' : 'Crear respaldo ahora'}
            </button>
          </div>
          <p className="mb-3 text-[11px] leading-relaxed text-muted">
            Los respaldos se guardan en la carpeta local <code className="rounded bg-surface2 px-1">backups/</code> (fuera de Git) con retención de los últimos 12 por tipo (migración, automático y manual). Antes de cada migración se crea uno automáticamente. Base actual: <strong>{settings?.databaseFile || 'database.sqlite'}</strong>.
          </p>
          {settings && settings.backups.length > 0 ? (
            <div className="max-h-64 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-surface text-[11px] uppercase tracking-wide text-muted"><tr className="border-b border-border"><th className="py-1.5 pr-2 font-semibold">Archivo</th><th className="py-1.5 pr-2 text-right font-semibold">Tamaño</th><th className="py-1.5 text-right font-semibold">Fecha</th></tr></thead>
                <tbody>
                  {settings.backups.map((b) => (
                    <tr key={b.name} className="border-b border-border/50 last:border-0">
                      <td className="max-w-[220px] truncate py-1.5 pr-2 font-medium" title={b.name}>{b.name}</td>
                      <td className="py-1.5 pr-2 text-right text-muted">{formatBytes(b.size)}</td>
                      <td className="py-1.5 text-right whitespace-nowrap text-muted" title={formatDateTime(b.createdAt)}>{timeAgo(b.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-muted">Aún no hay respaldos registrados en esta carpeta. Crea el primero con el botón superior.</p>}
        </section>
      </div>

      {/* Mantenimiento y notificaciones */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <section className="card-pad">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-bold"><Icon name="clock" className="h-4 w-4 text-primary" />Vencimientos y notificaciones</h2>
          <p className="text-xs leading-relaxed text-muted">
            La revisión de vencimientos comprueba hasta 20 ofertas activas (por defecto cada 6 horas) y clasifica cada una como activa, posiblemente vencida, vencida o no verificable. Nunca elimina ofertas: solo informa.
          </p>
          {settings?.expiry?.lastCheck && (
            <p className="mt-2 rounded-lg bg-surface2 px-3 py-2 text-[11px] text-muted">
              Última revisión: {formatDateTime(String((settings.expiry.lastCheck as Record<string, unknown>).finished_at || (settings.expiry.lastCheck as Record<string, unknown>).started_at || ''))}
              {' · '}revisadas: {String((settings.expiry.lastCheck as Record<string, unknown>).checked ?? '—')}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={handleExpiry} disabled={busy === 'expiry'}>
              <Icon name="eye" className="h-3.5 w-3.5" />{busy === 'expiry' ? 'Revisando…' : 'Revisar vencimientos ahora'}
            </button>
            <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={handleGenerateNotifications} disabled={busy === 'notif'}>
              <Icon name="bell" className="h-3.5 w-3.5" />{busy === 'notif' ? 'Generando…' : 'Revisar novedades y notificar'}
            </button>
            {notifPerm !== 'granted' && notifPerm !== 'denied' && notifPerm !== 'unsupported' && (
              <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={requestBrowserNotifications}>
                <Icon name="bell" className="h-3.5 w-3.5" />Activar avisos del navegador
              </button>
            )}
          </div>
          <p className="mt-2 text-[11px] text-muted">
            Avisos del navegador: {notifPerm === 'granted' ? 'activados (solo alertas de prioridad alta)' : notifPerm === 'denied' ? 'bloqueados en este navegador' : notifPerm === 'unsupported' ? 'no disponibles en este navegador' : 'desactivados (opcional)'}. Las notificaciones siempre quedan en la campana de la cabecera.
          </p>
        </section>

        <section className="card-pad">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-bold"><Icon name="bot" className="h-4 w-4 text-primary" />Portales y límites</h2>
          <p className="label">Portales activos</p>
          <div className="flex flex-wrap gap-1.5">
            {(settings?.platforms || []).map((p) => (
              <span key={p.key} className="badge border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300">{p.name}{p.needsBrowser ? ' · navegador' : ' · API pública'}</span>
            ))}
          </div>
          <p className="label mt-4">Portales omitidos (no disponibles)</p>
          <div className="space-y-2">
            {(settings?.omittedPortals || []).map((p) => (
              <div key={p.name} className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] leading-relaxed text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
                <p className="font-semibold">{p.name}</p>
                <p>{p.reason}</p>
              </div>
            ))}
          </div>
          {settings && (
            <p className="mt-3 text-[11px] text-muted">
              Límites: CV hasta {settings.limits.maxCvMb} MB · máximo {settings.limits.maxPagesPerBot} páginas por bot · lotes de IA de hasta {settings.limits.maxBatchAi} ofertas.
            </p>
          )}
        </section>
      </div>

      {/* Seguridad */}
      <section className="card-pad">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-bold"><Icon name="shield" className="h-4 w-4 text-primary" />Seguridad y privacidad</h2>
        <ul className="grid grid-cols-1 gap-2 text-xs leading-relaxed text-muted md:grid-cols-2">
          <li className="flex gap-2"><Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /><span>Las claves de IA se leen solo en el backend desde <code className="rounded bg-surface2 px-1">.env</code>; nunca se envían al navegador ni se muestran en pantalla o registros.</span></li>
          <li className="flex gap-2"><Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /><span>La base SQLite, los CV y los respaldos quedan en tu equipo y están excluidos de Git mediante <code className="rounded bg-surface2 px-1">.gitignore</code>.</span></li>
          <li className="flex gap-2"><Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /><span>El backend escucha solo en <code className="rounded bg-surface2 px-1">127.0.0.1</code>, valida los datos de entrada y limita la tasa de solicitudes.</span></li>
          <li className="flex gap-2"><Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /><span>El contenido de las ofertas se trata como datos no confiables: se neutralizan intentos de instrucciones maliciosas antes de enviarlo a la IA.</span></li>
          <li className="flex gap-2"><Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /><span>La aplicación no postula ni envía mensajes por ti: solo prepara respuestas y CV para que tú los revises y envíes.</span></li>
          <li className="flex gap-2"><Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /><span>Los errores de IA se registran redactados para evitar filtrar claves u otros secretos.</span></li>
        </ul>
      </section>

    </div>
  );
}
