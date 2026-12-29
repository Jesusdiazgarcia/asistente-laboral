import { Router } from 'express';
import { getDb, logApplicationEvent, getDb as _getDb } from '../db';
import { asyncHandler, HttpError } from './http';
import { BOT_PLATFORMS, getPlatformDef } from '../bot/platforms';
import { getAllBotStatuses, updateBotStatus } from '../bot/botStatus';
import { getBotConfig, isBotRunning, isStopRequested, requestStopBot } from '../bot/botRunner';
import { emitEvent } from '../events';
import { cleanString, redactSensitive } from '../utils/security';
import { nowIso, toMs } from '../utils/text';

const router = Router();

const PLATFORM_OFFSETS: Record<string, number> = {
  Computrabajo: 0, Indeed: 1, Trabajando: 2, Chiletrabajos: 3, GetOnBoard: 4,
};

/** Calcula la próxima ejecución alineada a la frecuencia configurada. */
export function computeInitialNextRun(platform: string, frequencyHours: number, from = new Date()): string {
  const next = new Date(from);
  next.setMinutes(0, 0, 0);
  next.setHours(next.getHours() + 1);
  const freq = Math.max(1, Math.round(frequencyHours));
  if (freq >= 24) {
    next.setHours(3, 0, 0, 0);
    if (next.getTime() <= from.getTime()) next.setDate(next.getDate() + 1);
    return next.toISOString();
  }
  const offset = (PLATFORM_OFFSETS[platform] ?? 0) % freq;
  let guard = 0;
  while (next.getHours() % freq !== offset && guard < 200) {
    next.setHours(next.getHours() + 1);
    guard++;
  }
  return next.toISOString();
}

/** GET /api/bots — estado, configuración, próxima ejecución e historial de cada bot. */
router.get('/bots', asyncHandler(async (_req, res) => {
  const db = getDb();
  const statuses = await getAllBotStatuses();
  const configs: any[] = await db.all('SELECT * FROM bot_config');
  const runs: any[] = await db.all('SELECT * FROM bot_runs ORDER BY id DESC LIMIT 150');
  const bots = [];
  for (const def of BOT_PLATFORMS) {
    const config = configs.find((c) => c.platform === def.name) || await getBotConfig(def.name);
    const status = statuses.find((s) => s.platform === def.name) || {
      platform: def.name, status: 'idle', keyword: null, jobs_found: 0, last_error: null,
      started_at: null, finished_at: null, updated_at: new Date().toISOString(),
    };
    const history = runs.filter((r) => r.platform === def.name).slice(0, 12);
    const lastRun = history.find((r) => r.status !== 'running') || null;
    bots.push({
      key: def.key,
      name: def.name,
      label: def.label,
      needsBrowser: def.needsBrowser,
      running: isBotRunning(def.name),
      stopRequested: isStopRequested(def.name),
      status,
      config: {
        enabled: Number(config.enabled) === 1,
        paused: Number(config.paused) === 1,
        frequency_hours: Number(config.frequency_hours) || 0,
        max_pages: Number(config.max_pages) || 3,
        max_duration_ms: Number(config.max_duration_ms) || 1200000,
        keywords: config.keywords || '',
        next_run_at: Number(config.enabled) === 1 && Number(config.paused) !== 1 && Number(config.frequency_hours) > 0 ? config.next_run_at || null : null,
      },
      lastRun,
      history,
    });
  }
  res.json({ bots });
}));

/** GET /api/bot-status — compatibilidad con la versión anterior. */
router.get('/bot-status', asyncHandler(async (_req, res) => {
  res.json(await getAllBotStatuses());
}));

/** Inicia un bot individual (en segundo plano) si no está ya en ejecución. */
async function startPlatform(keyOrName: string): Promise<{ platform: string; started: boolean; message: string }> {
  const def = getPlatformDef(keyOrName);
  if (!def) throw new HttpError(404, `Portal no reconocido: ${keyOrName}`);
  if (isBotRunning(def.name)) {
    throw new HttpError(409, `El bot de ${def.label} ya está en ejecución.`);
  }
  Promise.resolve()
    .then(() => def.runner())
    .catch((err) => {
      console.error(`[${def.name}] Error no controlado:`, redactSensitive(err));
      updateBotStatus(def.name, { status: 'error', last_error: redactSensitive(err), finished_at: nowIso() }).catch(() => {});
    });
  return { platform: def.name, started: true, message: `Bot de ${def.label} iniciado.` };
}

/** POST /api/bot/:platform — inicia un bot (mantiene rutas antiguas /api/bot/computrabajo, etc.). */
router.post('/bot/:platform', asyncHandler(async (req, res) => {
  const result = await startPlatform(String(req.params.platform));
  res.json({ status: 'started', ...result });
}));

/** POST /api/bots/start-all — inicia todos los bots que no estén ejecutándose. */
router.post('/bots/start-all', asyncHandler(async (_req, res) => {
  const results = [];
  for (const def of BOT_PLATFORMS) {
    try {
      if (isBotRunning(def.name)) {
        results.push({ platform: def.name, started: false, message: `El bot de ${def.label} ya está en ejecución.` });
        continue;
      }
      results.push(await startPlatform(def.key));
    } catch (err: any) {
      results.push({ platform: def.name, started: false, message: redactSensitive(err) });
    }
  }
  res.json({ results });
}));

/** POST /api/bots/stop-all — detiene de forma segura todos los bots en ejecución. */
router.post('/bots/stop-all', asyncHandler(async (_req, res) => {
  const stopped: string[] = [];
  for (const def of BOT_PLATFORMS) {
    if (requestStopBot(def.name)) stopped.push(def.name);
  }
  res.json({ status: 'ok', stopped });
}));

/** POST /api/bots/:platform/stop — detención segura de un bot. */
router.post('/bots/:platform/stop', asyncHandler(async (req, res) => {
  const def = getPlatformDef(String(req.params.platform));
  if (!def) throw new HttpError(404, 'Portal no reconocido.');
  const stopped = requestStopBot(def.name);
  res.json({ status: stopped ? 'stopping' : 'not_running', platform: def.name });
}));

/** POST /api/bots/:platform/pause — pausa o reanuda las búsquedas automáticas. */
router.post('/bots/:platform/pause', asyncHandler(async (req, res) => {
  const def = getPlatformDef(String(req.params.platform));
  if (!def) throw new HttpError(404, 'Portal no reconocido.');
  const db = getDb();
  const paused = req.body?.paused ? 1 : 0;
  await getBotConfig(def.name);
  const cfg = await getBotConfig(def.name);
  const freq = Number(cfg.frequency_hours) || 0;
  const nextRun = paused || !cfg.enabled || freq <= 0 ? null : new Date(Date.now() + 60000).toISOString();
  await db.run('UPDATE bot_config SET paused = ?, next_run_at = ?, updated_at = ? WHERE platform = ?', [paused, nextRun, nowIso(), def.name]);
  if (paused) requestStopBot(def.name);
  emitEvent('bot', { platform: def.name, status: paused ? 'paused' : 'resumed' });
  res.json({ status: 'ok', platform: def.name, paused: !!paused });
}));

/** PUT /api/bots/:platform/config — actualiza frecuencia, límites, palabras clave y activación. */
const updateConfigHandler = asyncHandler(async (req, res) => {
  const def = getPlatformDef(String(req.params.platform));
  if (!def) throw new HttpError(404, 'Portal no reconocido.');
  const db = getDb();
  const current = await getBotConfig(def.name);
  const body = req.body || {};

  let enabled = Number(current.enabled);
  let paused = Number(current.paused);
  let frequency = Number(current.frequency_hours);
  let maxPages = Number(current.max_pages);
  let maxDuration = Number(current.max_duration_ms);
  let keywords = current.keywords;

  if (body.enabled !== undefined) enabled = body.enabled ? 1 : 0;
  if (body.frequency_hours !== undefined) {
    const f = Number(body.frequency_hours);
    if (!Number.isFinite(f) || f < 0 || f > 168) throw new HttpError(400, 'Frecuencia inválida (0 a 168 horas).');
    frequency = Math.round(f);
  }
  if (body.max_pages !== undefined) {
    const p = Number(body.max_pages);
    if (!Number.isFinite(p) || p < 1 || p > 10) throw new HttpError(400, 'Páginas máximas inválidas (1 a 10).');
    maxPages = Math.round(p);
  }
  if (body.max_duration_ms !== undefined) {
    const d = Number(body.max_duration_ms);
    if (!Number.isFinite(d) || d < 60000 || d > 7200000) throw new HttpError(400, 'Duración máxima inválida (1 a 120 minutos).');
    maxDuration = Math.round(d);
  }
  if (body.keywords !== undefined) {
    keywords = cleanString(body.keywords, 500) || null;
  }

  let nextRunAt: string | null = current.next_run_at;
  const schedulingChanged = enabled !== Number(current.enabled) || frequency !== Number(current.frequency_hours) || (body.paused !== undefined);
  if (body.paused !== undefined) paused = body.paused ? 1 : 0;
  if (enabled === 0 || paused === 1 || frequency === 0) {
    nextRunAt = null;
  } else if (schedulingChanged || !nextRunAt) {
    nextRunAt = body.runSoon ? new Date(Date.now() + 60000).toISOString() : computeInitialNextRun(def.name, frequency);
  }

  await db.run(
    `UPDATE bot_config SET enabled = ?, paused = ?, frequency_hours = ?, max_pages = ?,
       max_duration_ms = ?, keywords = ?, next_run_at = ?, updated_at = ? WHERE platform = ?`,
    [enabled, paused, frequency, maxPages, maxDuration, keywords, nextRunAt, nowIso(), def.name]
  );
  if (paused === 1) requestStopBot(def.name);
  const updated = await getBotConfig(def.name);
  emitEvent('bot', { platform: def.name, status: 'config', config: updated });
  res.json({ status: 'ok', config: updated });
});

router.put('/bots/:platform/config', updateConfigHandler);
router.put('/bots/:platform', updateConfigHandler);

/** GET /api/bots/logs — actividad reciente de bots y eventos. */
router.get('/bots/logs', asyncHandler(async (req, res) => {
  const db = getDb();
  const limit = Math.min(100, Math.max(5, Number(req.query.limit) || 40));
  const logs = await db.all(
    'SELECT id, job_url, platform, status, error_message, created_at FROM application_logs ORDER BY id DESC LIMIT ?',
    [limit]
  );
  const runs = await db.all('SELECT * FROM bot_runs ORDER BY id DESC LIMIT 15');
  res.json({ logs, runs });
}));

/** POST /api/logs — registra un evento informativo del frontend (sin datos sensibles). */
router.post('/logs', asyncHandler(async (req, res) => {
  const message = cleanString(req.body?.message, 200);
  if (message) await logApplicationEvent('Frontend', 'UI', 'Info', message);
  res.json({ status: 'ok' });
}));

void toMs;
void _getDb;
export default router;
