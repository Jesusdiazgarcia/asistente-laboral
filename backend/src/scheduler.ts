import { getDb, createBackup, getAppSetting, setAppSetting } from './db';
import { BOT_PLATFORMS } from './bot/platforms';
import { getBotConfig, isBotRunning } from './bot/botRunner';
import { computeInitialNextRun } from './routes/bots';
import { retryPendingAIJobs } from './bot/aiFilter';
import { generatePeriodicNotifications } from './notifications';
import { runExpiryCheck } from './expiry';
import { redactSensitive } from './utils/security';
import { nowIso } from './utils/text';
import { emitEvent } from './events';

const timers: NodeJS.Timeout[] = [];
let started = false;

async function safe(name: string, fn: () => Promise<any>): Promise<void> {
  try {
    const result = await fn();
    if (result !== undefined) console.log(`[Scheduler] ${name}:`, typeof result === 'object' ? JSON.stringify(result) : result);
  } catch (err) {
    console.error(`[Scheduler] Error en ${name}:`, redactSensitive(err));
  }
}

/** Revisa qué bots automáticos deben ejecutarse según su frecuencia y próxima ejecución. */
export async function checkDueBots(): Promise<void> {
  const db = getDb();
  for (const def of BOT_PLATFORMS) {
    if (isBotRunning(def.name)) continue;
    try {
      const cfg = await getBotConfig(def.name);
      const freq = Number(cfg.frequency_hours) || 0;
      if (!Number(cfg.enabled) || Number(cfg.paused) || freq <= 0) continue;
      let nextAt = cfg.next_run_at;
      if (!nextAt) {
        nextAt = computeInitialNextRun(def.name, freq);
        await db.run('UPDATE bot_config SET next_run_at = ?, updated_at = ? WHERE platform = ?', [nextAt, nowIso(), def.name]);
        emitEvent('bot', { platform: def.name, status: 'scheduled', nextRunAt: nextAt });
        continue;
      }
      const nextMs = Date.parse(nextAt);
      if (!Number.isFinite(nextMs) || Date.now() < nextMs) continue;

      // Reservar el siguiente slot antes de lanzar para evitar dobles ejecuciones entre ticks
      const reserveUntil = new Date(Date.now() + freq * 3600000 + 5 * 60000).toISOString();
      await db.run('UPDATE bot_config SET next_run_at = ? WHERE platform = ?', [reserveUntil, def.name]);
      console.log(`[Scheduler] Ejecutando bot automático: ${def.name}`);
      Promise.resolve()
        .then(() => def.runner())
        .catch((err) => console.error(`[Scheduler] ${def.name}:`, redactSensitive(err)));
    } catch (err) {
      console.error(`[Scheduler] Error programando ${def.name}:`, redactSensitive(err));
    }
  }
}

/** Respaldo automático diario local de SQLite (una vez al día, después de las 03:00). */
async function maybeDailyBackup(): Promise<void> {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const last = await getAppSetting('last_auto_backup_date');
  if (last === today) return;
  if (now.getHours() < 3 && last !== null) return;
  const backup = await createBackup('auto');
  if (backup) {
    await setAppSetting('last_auto_backup_date', today);
    console.log(`[Scheduler] Respaldo automático creado: ${backup}`);
  }
}

/**
 * Inicia las tareas programadas:
 * - Bots automáticos (cada minuto se revisa si toca ejecutar; frecuencia por bot).
 * - Reintentos IA con espera exponencial (cada 10 min).
 * - Notificaciones periódicas (cada 60 min).
 * - Detección de ofertas vencidas (cada 6 h).
 * - Respaldo automático diario.
 */
export function startSchedulers(): void {
  if (started) return;
  started = true;

  const botTimer = setInterval(() => { checkDueBots().catch(() => {}); }, 60_000);
  const aiTimer = setInterval(() => { safe('reintento IA', () => retryPendingAIJobs(5)); }, 10 * 60_000);
  const notifTimer = setInterval(() => { safe('notificaciones', () => generatePeriodicNotifications()); }, 60 * 60_000);
  const expiryTimer = setInterval(() => {
    safe('verificación de vencimientos', async () => {
      const summary = await runExpiryCheck({ limit: 30 });
      await setAppSetting('last_expiry_check', JSON.stringify({ at: nowIso(), ...summary }));
      return summary;
    });
  }, 6 * 60 * 60_000);
  const backupTimer = setInterval(() => { maybeDailyBackup().catch(() => {}); }, 30 * 60_000);
  timers.push(botTimer, aiTimer, notifTimer, expiryTimer, backupTimer);

  // Tareas iniciales diferidas (no bloquean el arranque del servidor)
  const initialAi = setTimeout(() => { safe('reintento IA inicial', () => retryPendingAIJobs(5)); }, 25_000);
  const initialNotif = setTimeout(() => { safe('notificaciones iniciales', () => generatePeriodicNotifications()); }, 45_000);
  const initialBots = setTimeout(() => { checkDueBots().catch(() => {}); }, 10_000);
  const initialBackup = setTimeout(() => { maybeDailyBackup().catch(() => {}); }, 90_000);
  timers.push(initialAi, initialNotif, initialBots, initialBackup);
  timers.forEach((t) => t.unref?.());
}

/** Detiene todas las tareas programadas (pruebas y apagado controlado). */
export function stopSchedulers(): void {
  for (const t of timers) clearInterval(t);
  timers.length = 0;
  started = false;
}
