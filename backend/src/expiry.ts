import { getDb } from './db';
import { fetchHtml } from './bot/botFetch';
import { createNotification } from './notifications';
import { emitEvent } from './events';
import { stripHtml, normalizeText, nowIso, toMs } from './utils/text';
import { redactSensitive } from './utils/security';
import type { AvailabilityStatus, JobRecord } from './types';

const CLOSED_PATTERNS: RegExp[] = [
  /(oferta|vacante|empleo|aviso|publicacion|proceso)[^.]{0,70}(cerrad|finalizad|expirad|vencid|eliminad|no disponible|ya no esta disponible|no vigente)/,
  /(esta|la) (oferta|vacante|publicacion) (ya )?no (esta|se encuentra) disponible/,
  /esta oferta ha (sido )?(eliminada|cerrada|finalizada|retirada)/,
  /no longer available|job (is )?expired|job (posting )?not found|position (has been )?filled|applications? (are )?closed|no longer accepting applications/,
  /inscripcion(es)? (cerrada|finalizada|no disponible)/,
  /ya no (acepta|recibe|esta recibiendo) postulaciones/,
  /pagina no encontrada|error 404|404 not found/,
];

/**
 * Clasifica la disponibilidad de una oferta a partir de la respuesta HTTP y su contenido.
 * Un error temporal (red, timeout, 403, 429, 5xx) NUNCA se clasifica como vencida.
 */
export function classifyAvailability(
  httpStatus: number | null,
  html: string | null,
  expiresAt?: string | null,
  now: number = Date.now()
): { status: AvailabilityStatus; detail: string } {
  // 1. Fecha de expiración explícita de la fuente
  const expMs = toMs(expiresAt || null);
  if (expMs !== null && expMs < now) {
    return { status: 'Vencida', detail: 'Fecha de expiración publicada ya pasó.' };
  }

  // 2. Error de conexión / tiempo de espera
  if (httpStatus === null || httpStatus === 0) {
    return { status: 'No verificable', detail: 'Error de conexión o tiempo de espera agotado.' };
  }

  // 3. Enlaces inexistentes o eliminados
  if (httpStatus === 404 || httpStatus === 410) {
    return { status: 'Vencida', detail: `Enlace inexistente o eliminado (HTTP ${httpStatus}).` };
  }

  // 4. Acceso limitado / errores del servidor: no verificable
  if (httpStatus === 401 || httpStatus === 403 || httpStatus === 429 || httpStatus >= 500) {
    return { status: 'No verificable', detail: `Acceso limitado o error temporal del portal (HTTP ${httpStatus}).` };
  }

  if (httpStatus < 200 || httpStatus >= 300) {
    return { status: 'No verificable', detail: `Respuesta HTTP ${httpStatus} no concluyente.` };
  }

  // 5. HTTP 200: revisar mensajes de cierre en el contenido
  const plain = stripHtml(html || '');
  const norm = normalizeText(plain);
  if (norm.length > 0) {
    for (const pattern of CLOSED_PATTERNS) {
      const m = norm.match(pattern);
      if (m) {
        return { status: 'Vencida', detail: `El portal indica cierre: "${m[0].slice(0, 120)}".` };
      }
    }
  } else if ((html || '').trim().length < 300) {
    return { status: 'No verificable', detail: 'La página respondió sin contenido verificable.' };
  }

  // 6. Próxima a vencer
  if (expMs !== null && expMs - now <= 3 * 86400000) {
    return { status: 'Posiblemente vencida', detail: 'La fecha de expiración es en menos de 3 días.' };
  }

  return { status: 'Activa', detail: 'El enlace responde y no muestra señales de cierre.' };
}

/** Verifica una oferta concreta y guarda el resultado en la base de datos. */
export async function checkJobAvailability(job: JobRecord): Promise<{ status: AvailabilityStatus; detail: string }> {
  const db = getDb();
  // Las versiones anteriores componían enlaces sin slug. Un 404 ahí no demuestra que el aviso venció.
  if (/^https:\/\/www\.trabajando\.cl\/empleos\/ofertas\/\d+\/?$/.test(job.url)) {
    const detail = 'Enlace antiguo sin verificar. Se actualizará si la búsqueda encuentra de nuevo este aviso.';
    await db.run("UPDATE job_offers SET availability_status = 'No verificable', availability_checked_at = ?, availability_detail = ? WHERE id = ?",
      [nowIso(), detail, job.id]);
    return { status: 'No verificable', detail };
  }
  const res = await fetchHtml(job.url, 15000);
  const expiresAt = job.expires_at || null;
  // Puede venir de la fuente o de un plazo razonable según publicación (no se inventa vencimiento)
  const result = classifyAvailability(res ? res.status : null, res ? res.html : null, expiresAt);
  const checkedAt = nowIso();

  await db.run(
    'UPDATE job_offers SET availability_status = ?, availability_checked_at = ?, availability_detail = ? WHERE id = ?',
    [result.status, checkedAt, result.detail, job.id]
  );

  if (result.status === 'Vencida') {
    const relevant = ['Postulado', 'EnProceso', 'Entrevista', 'OfertaRecibida'].includes(job.status)
      || (Number(job.compatibility_score || 0) >= 85 && job.status === 'Pendiente');
    if (relevant) {
      await createNotification({
        type: 'job_expired',
        title: 'Oferta marcada como vencida',
        message: `"${job.title}"${job.company ? ` en ${job.company}` : ''} ya no parece disponible: ${result.detail}`,
        priority: job.applied_at ? 'alta' : 'normal',
        link: `/ofertas?job=${job.id}`,
        dedupeKey: `expired:${job.id}`,
      });
    }
  }
  return result;
}

/**
 * Revisión periódica de ofertas activas. Limita la cantidad por corrida y evita
 * repetir la verificación dentro de las últimas 24 horas (salvo force=true).
 */
export async function runExpiryCheck(options: { limit?: number; force?: boolean } = {}): Promise<{
  checked: number;
  active: number;
  possiblyExpired: number;
  expired: number;
  unverifiable: number;
}> {
  const db = getDb();
  const limit = Math.min(Math.max(options.limit || 30, 1), 100);
  const since = new Date(Date.now() - 24 * 3600000).toISOString();
  const rows: JobRecord[] = await db.all(
    `SELECT * FROM job_offers
     WHERE COALESCE(is_duplicate, 0) = 0
       AND status NOT IN ('Descartado', 'Finalizada', 'Rechazada')
       AND (availability_status IS NULL OR availability_status != 'Vencida' OR ? = 1)
       AND (? = 1 OR availability_checked_at IS NULL OR availability_checked_at < ?)
     ORDER BY COALESCE(availability_checked_at, '1970-01-01') ASC, compatibility_score DESC
     LIMIT ?`,
    [options.force ? 1 : 0, options.force ? 1 : 0, since, limit]
  );

  const summary = { checked: 0, active: 0, possiblyExpired: 0, expired: 0, unverifiable: 0 };
  const concurrency = 3;
  for (let i = 0; i < rows.length; i += concurrency) {
    const batch = rows.slice(i, i + concurrency);
    const results = await Promise.all(batch.map(async (job) => {
      try {
        return await checkJobAvailability(job);
      } catch (err: any) {
        console.error(`[Vencimientos] Error verificando oferta ${job.id}:`, redactSensitive(err));
        return { status: 'No verificable' as AvailabilityStatus, detail: 'Error interno durante la verificación.' };
      }
    }));
    for (const r of results) {
      summary.checked++;
      if (r.status === 'Activa') summary.active++;
      else if (r.status === 'Posiblemente vencida') summary.possiblyExpired++;
      else if (r.status === 'Vencida') summary.expired++;
      else summary.unverifiable++;
    }
    if (i + concurrency < rows.length) {
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  if (summary.checked > 0) emitEvent('jobs', { action: 'expiry-checked', ...summary });
  return summary;
}
