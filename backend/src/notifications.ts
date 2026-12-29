import { getDb, getAppSetting } from './db';
import { emitEvent } from './events';
import { nowIso, safeJsonParse } from './utils/text';

export type NotificationPriority = 'alta' | 'normal' | 'baja';

export interface NotificationInput {
  type: string;
  title: string;
  message: string;
  priority?: NotificationPriority;
  link?: string | null;
  dedupeKey?: string | null;
}

/**
 * Crea una notificación local. Si la clave de deduplicación ya existe, no se duplica.
 * @returns true si se creó una notificación nueva.
 */
export async function createNotification(input: NotificationInput): Promise<boolean> {
  try {
    const db = getDb();
    const result = await db.run(
      `INSERT OR IGNORE INTO notifications (type, title, message, priority, link, dedupe_key, read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
      [
        String(input.type).slice(0, 60),
        String(input.title).slice(0, 160),
        String(input.message).slice(0, 600),
        input.priority || 'normal',
        input.link || null,
        input.dedupeKey || null,
        nowIso(),
      ]
    );
    const created = (result?.changes ?? 0) > 0;
    if (created) emitEvent('notification', { title: input.title, priority: input.priority || 'normal' });
    return created;
  } catch (err: any) {
    console.error('[Notificaciones] No se pudo crear:', err?.message || err);
    return false;
  }
}

/** Lista las notificaciones (más recientes primero). */
export async function listNotifications(options: { unreadOnly?: boolean; limit?: number } = {}) {
  const db = getDb();
  const limit = Math.min(Math.max(options.limit || 50, 1), 200);
  const where = options.unreadOnly ? 'WHERE read = 0' : '';
  const rows = await db.all(
    `SELECT id, type, title, message, priority, link, read, created_at
     FROM notifications ${where} ORDER BY created_at DESC, id DESC LIMIT ?`,
    [limit]
  );
  const unread = await getUnreadCount();
  return { notifications: rows, unread };
}

/** Cantidad de notificaciones sin leer. */
export async function getUnreadCount(): Promise<number> {
  try {
    const row = await getDb().get('SELECT COUNT(*) AS n FROM notifications WHERE read = 0');
    return row?.n || 0;
  } catch {
    return 0;
  }
}

/** Marca una notificación como leída. */
export async function markNotificationRead(id: number): Promise<void> {
  await getDb().run('UPDATE notifications SET read = 1 WHERE id = ?', [id]);
  emitEvent('notification');
}

/** Marca todas las notificaciones como leídas. */
export async function markAllNotificationsRead(): Promise<number> {
  const result = await getDb().run('UPDATE notifications SET read = 1 WHERE read = 0');
  emitEvent('notification');
  return result?.changes || 0;
}

/**
 * Genera notificaciones periódicas con datos reales:
 * entrevistas próximas, procesos sin novedades, ofertas próximas a vencer,
 * nuevas ofertas de alta compatibilidad y posibles favoritas (según preferencias).
 */
export async function generatePeriodicNotifications(): Promise<number> {
  const db = getDb();
  let created = 0;
  const now = Date.now();

  try {
    // 1. Entrevistas próximas (próximos 3 días)
    const interviews = await db.all(
      `SELECT id, title, company, interview_at FROM job_offers
       WHERE interview_at IS NOT NULL AND status != 'Descartado'`
    );
    for (const job of interviews) {
      const t = Date.parse(job.interview_at);
      if (!Number.isFinite(t)) continue;
      if (t >= now - 3600000 && t <= now + 3 * 86400000) {
        const day = new Date(t).toISOString().slice(0, 10);
        const ok = await createNotification({
          type: 'interview_upcoming',
          title: 'Entrevista próxima',
          message: `Entrevista registrada para "${job.title}"${job.company ? ` en ${job.company}` : ''}: ${new Date(t).toLocaleString('es-CL')}.`,
          priority: 'alta',
          link: `/ofertas?job=${job.id}`,
          dedupeKey: `interview:${job.id}:${day}`,
        });
        if (ok) created++;
      }
    }

    // 2. Procesos sin actualización por más de 10 días
    const staleThreshold = new Date(now - 10 * 86400000).toISOString();
    const stale = await db.all(
      `SELECT id, title, company, status, status_changed_at FROM job_offers
       WHERE status IN ('Postulado','EnProceso','Entrevista') AND COALESCE(status_changed_at, created_at) < ?`,
      [staleThreshold]
    );
    const weekKey = `${new Date().getFullYear()}-${Math.floor(now / (7 * 86400000))}`;
    for (const job of stale.slice(0, 20)) {
      const days = Math.floor((now - (Date.parse(job.status_changed_at) || now)) / 86400000);
      const ok = await createNotification({
        type: 'stale_process',
        title: 'Proceso sin novedades',
        message: `"${job.title}"${job.company ? ` (${job.company})` : ''} lleva ${days} días en estado "${job.status}". Considera hacer seguimiento.`,
        priority: 'normal',
        link: `/kanban`,
        dedupeKey: `stale:${job.id}:${weekKey}`,
      });
      if (ok) created++;
    }

    // 3. Ofertas próximas a vencer (dentro de 3 días)
    const soon = new Date(now + 3 * 86400000).toISOString();
    const expiring = await db.all(
      `SELECT id, title, company, expires_at FROM job_offers
       WHERE expires_at IS NOT NULL AND expires_at > ? AND expires_at <= ?
         AND COALESCE(availability_status, 'Activa') NOT IN ('Vencida') AND status != 'Descartado'`,
      [new Date(now).toISOString(), soon]
    );
    for (const job of expiring.slice(0, 20)) {
      const ok = await createNotification({
        type: 'expiring_soon',
        title: 'Oferta próxima a vencer',
        message: `"${job.title}"${job.company ? ` en ${job.company}` : ''} vence el ${new Date(job.expires_at).toLocaleDateString('es-CL')}.`,
        priority: 'alta',
        link: `/ofertas?job=${job.id}`,
        dedupeKey: `expiring:${job.id}:${job.expires_at}`,
      });
      if (ok) created++;
    }

    // 4. Nuevas ofertas con alta compatibilidad (últimas 24 h)
    const since24h = new Date(now - 86400000).toISOString();
    const highCompat = await db.all(
      `SELECT id, title, company, compatibility_score FROM job_offers
       WHERE created_at >= ? AND COALESCE(is_duplicate, 0) = 0 AND status = 'Pendiente'
         AND compatibility_score >= 85
         AND CASE WHEN json_valid(compatibility_details) THEN
           COALESCE(json_array_length(compatibility_details, '$.review.warnings'), 0) = 0
           AND COALESCE(json_extract(compatibility_details, '$.review.conflict'), 0) = 0
         ELSE 1 END
       ORDER BY compatibility_score DESC LIMIT 15`,
      [since24h]
    );
    for (const job of highCompat) {
      const ok = await createNotification({
        type: 'high_compatibility',
        title: 'Nueva oferta con alta compatibilidad',
        message: `"${job.title}"${job.company ? ` en ${job.company}` : ''} tiene ${Math.round(job.compatibility_score)}% de compatibilidad.`,
        priority: 'alta',
        link: `/ofertas?job=${job.id}`,
        dedupeKey: `highcompat:${job.id}`,
      });
      if (ok) created++;
    }

    // 5. Posibles favoritas: coinciden con empresas/tecnologías aprendidas
    const prefRaw = await getAppSetting('learned_preferences');
    const prefs = safeJsonParse<{ companies?: Record<string, number>; techs?: Record<string, number> }>(prefRaw, {});
    const positiveCompanies = Object.entries(prefs.companies || {}).filter(([, w]) => w > 0).map(([c]) => c);
    if (positiveCompanies.length > 0) {
      const recent = await db.all(
        `SELECT id, title, company, compatibility_score, technologies FROM job_offers
         WHERE created_at >= ? AND COALESCE(is_duplicate, 0) = 0 AND status = 'Pendiente'
           AND compatibility_score >= 70 ORDER BY compatibility_score DESC LIMIT 30`,
        [new Date(now - 7 * 86400000).toISOString()]
      );
      for (const job of recent) {
        const companyNorm = String(job.company || '').toLowerCase().trim();
        if (!companyNorm || !positiveCompanies.includes(companyNorm)) continue;
        const ok = await createNotification({
          type: 'possible_favorite',
          title: 'Posible oferta favorita',
          message: `"${job.title}" en ${job.company} coincide con empresas que guardaste o postulaste antes (${Math.round(job.compatibility_score)}% de compatibilidad).`,
          priority: 'normal',
          link: `/ofertas?job=${job.id}`,
          dedupeKey: `possible_fav:${job.id}`,
        });
        if (ok) created++;
      }
    }
  } catch (err: any) {
    console.error('[Notificaciones] Error generando notificaciones periódicas:', err?.message || err);
  }
  return created;
}
