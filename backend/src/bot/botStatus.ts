import { getDb } from '../db';

/**
 * Tipo que representa los estados posibles de un bot.
 */
export type BotState = 'idle' | 'running' | 'done' | 'error';

/**
 * Tipo que representa la fila de estado de un bot en la base de datos.
 */
export interface BotStatusRow {
  platform: string;
  status: BotState;
  keyword: string | null;
  jobs_found: number;
  last_error: string | null;
  started_at: string | null;
  finished_at: string | null;
  updated_at: string;
}

/**
 * Actualiza (o inserta si no existe) el estado de un bot en la base de datos.
 *
 * @param {string} platform Nombre de la plataforma (ej. 'Indeed', 'Computrabajo').
 * @param {Partial<BotStatusRow>} data Campos a actualizar.
 */
export async function updateBotStatus(platform: string, data: Partial<BotStatusRow>): Promise<void> {
  try {
    const db = getDb();
    await db.run(`
      INSERT INTO bot_status (platform, status, keyword, jobs_found, last_error, started_at, finished_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(platform) DO UPDATE SET
        status      = excluded.status,
        keyword     = COALESCE(excluded.keyword, keyword),
        jobs_found  = COALESCE(excluded.jobs_found, jobs_found),
        last_error  = excluded.last_error,
        started_at  = COALESCE(excluded.started_at, started_at),
        finished_at = excluded.finished_at,
        updated_at  = datetime('now')
    `, [
      platform,
      data.status ?? 'idle',
      data.keyword ?? null,
      data.jobs_found ?? 0,
      data.last_error ?? null,
      data.started_at ?? null,
      data.finished_at ?? null,
    ]);
  } catch (err) {
    console.error(`[BotStatus] No se pudo actualizar el estado de ${platform}:`, err);
  }
}

/**
 * Obtiene el estado actual de todos los bots.
 * Detecta corridas 'running' atascadas (sin heartbeat en más de 40 minutos)
 * y las marca como 'error' directamente en la base de datos (autocuración),
 * para que el monitor no las muestre como activas para siempre.
 *
 * @returns {Promise<BotStatusRow[]>} Lista de estados de bots.
 */
export async function getAllBotStatuses(): Promise<BotStatusRow[]> {
  try {
    const db = getDb();

    // Autocuración: si un bot lleva más de 40 min 'running' sin heartbeat,
    // se considera atascado y se marca como error (una corrida nueva lo sobrescribirá).
    await db.run(`
      UPDATE bot_status
      SET status = 'error',
          last_error = COALESCE(last_error, 'La corrida se detuvo inesperadamente (sin actividad por más de 40 min).'),
          finished_at = COALESCE(finished_at, datetime('now'))
      WHERE status = 'running' AND updated_at < datetime('now', '-40 minutes')
    `);

    return await db.all<BotStatusRow[]>('SELECT * FROM bot_status ORDER BY updated_at DESC');
  } catch (err) {
    console.error('[BotStatus] No se pudo obtener el estado de los bots:', err);
    return [];
  }
}
