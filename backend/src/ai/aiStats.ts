import { getDb } from '../db';
import { redactSensitive } from '../utils/security';
import { getAIInfo } from './provider';

export type AIOutcome = 'success' | 'error' | 'cache_hit' | 'skipped';

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Registra el resultado de una operación de IA (consumo, errores, caché). */
export async function recordAiOutcome(
  provider: string,
  purpose: string,
  outcome: AIOutcome,
  error?: unknown
): Promise<void> {
  try {
    const db = getDb();
    const date = todayKey();
    const col = outcome === 'success' ? 'success' : outcome === 'error' ? 'errors' : outcome === 'cache_hit' ? 'cache_hits' : 'skipped';
    await db.run(
      `INSERT INTO ai_stats (provider, date, purpose, ${col}) VALUES (?, ?, ?, 1)
       ON CONFLICT(provider, date, purpose) DO UPDATE SET ${col} = ${col} + 1`,
      [provider, date, String(purpose).slice(0, 40)]
    );
    if (outcome === 'error') {
      const message = redactSensitive(error);
      await db.run(
        'INSERT INTO ai_errors (provider, purpose, message, created_at) VALUES (?, ?, ?, ?)',
        [provider, String(purpose).slice(0, 40), message, new Date().toISOString()]
      );
      // Limpieza: conservar los últimos 200 errores
      await db.run('DELETE FROM ai_errors WHERE id NOT IN (SELECT id FROM ai_errors ORDER BY id DESC LIMIT 200)');
    }
  } catch (err: any) {
    console.error('[AI Stats] No se pudo registrar el consumo:', redactSensitive(err));
  }
}

/** Estadísticas de consumo de IA para el panel de configuración. */
export async function getAiStats(days = 7): Promise<{
  today: { success: number; errors: number; cacheHits: number; skipped: number };
  period: { days: number; success: number; errors: number; cacheHits: number; skipped: number };
  byProvider: Array<{ provider: string; success: number; errors: number; cacheHits: number; skipped: number }>;
  byPurpose: Array<{ purpose: string; success: number; errors: number; cacheHits: number; skipped: number }>;
  daily: Array<{ date: string; success: number; errors: number; cacheHits: number }>;
  recentErrors: Array<{ id: number; provider: string; purpose: string | null; message: string; created_at: string }>;
  provider: string;
  model: string;
}> {
  const db = getDb();
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const date = todayKey();
  const info = getAIInfo();
  const empty = { success: 0, errors: 0, cacheHits: 0, skipped: 0 };
  try {
    const todayRow = await db.get(
      `SELECT COALESCE(SUM(success),0) AS success, COALESCE(SUM(errors),0) AS errors,
              COALESCE(SUM(cache_hits),0) AS cacheHits, COALESCE(SUM(skipped),0) AS skipped
       FROM ai_stats WHERE date = ?`,
      [date]
    );
    const periodRow = await db.get(
      `SELECT COALESCE(SUM(success),0) AS success, COALESCE(SUM(errors),0) AS errors,
              COALESCE(SUM(cache_hits),0) AS cacheHits, COALESCE(SUM(skipped),0) AS skipped
       FROM ai_stats WHERE date >= ?`,
      [since]
    );
    const byProvider = await db.all(
      `SELECT provider, SUM(success) AS success, SUM(errors) AS errors,
              SUM(cache_hits) AS cacheHits, SUM(skipped) AS skipped
       FROM ai_stats WHERE date >= ? GROUP BY provider ORDER BY provider`,
      [since]
    );
    const byPurpose = await db.all(
      `SELECT purpose, SUM(success) AS success, SUM(errors) AS errors,
              SUM(cache_hits) AS cacheHits, SUM(skipped) AS skipped
       FROM ai_stats WHERE date >= ? GROUP BY purpose ORDER BY success DESC`,
      [since]
    );
    const daily = await db.all(
      `SELECT date, SUM(success) AS success, SUM(errors) AS errors, SUM(cache_hits) AS cacheHits
       FROM ai_stats WHERE date >= ? GROUP BY date ORDER BY date ASC`,
      [since]
    );
    const recentErrors = await db.all(
      'SELECT id, provider, purpose, message, created_at FROM ai_errors ORDER BY id DESC LIMIT 15'
    );
    return {
      today: todayRow ? { success: todayRow.success, errors: todayRow.errors, cacheHits: todayRow.cacheHits, skipped: todayRow.skipped } : empty,
      period: { days, ...(periodRow || empty) },
      byProvider: byProvider || [],
      byPurpose: byPurpose || [],
      daily: daily || [],
      recentErrors: recentErrors || [],
      provider: info.provider,
      model: info.model,
    };
  } catch (err: any) {
    console.error('[AI Stats] Error obteniendo estadísticas:', redactSensitive(err));
    return {
      today: empty,
      period: { days, ...empty },
      byProvider: [],
      byPurpose: [],
      daily: [],
      recentErrors: [],
      provider: info.provider,
      model: info.model,
    };
  }
}
