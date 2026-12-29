import { getDb } from './db';
import { buildCandidateContext } from './candidate';
import { analyzeCompatibilityLocal } from './compatibility';
import { parseJobDetails, extractTechnologies } from './bot/jobParser';
import { buildSearchText, nowIso, safeJsonParse } from './utils/text';
import { emitEvent } from './events';
import type { CompatibilityDetails, JobRecord } from './types';

async function ensureColumnExists(table: string, column: string, definition: string): Promise<void> {
  const info = await getDb().all(`PRAGMA table_info(${table})`);
  if (!info.some((c: any) => c.name === column)) {
    await getDb().exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

/**
 * Rellena campos estructurados faltantes de ofertas existentes (migración de datos)
 * sin sobrescribir información ya guardada: sueldo, modalidad, fecha, tecnologías,
 * requisitos, región/comuna, expiración y texto de búsqueda.
 */
export async function backfillJobFields(): Promise<number> {
  const db = getDb();
  const rows: JobRecord[] = await db.all(
    `SELECT * FROM job_offers
     WHERE summary IS NOT NULL AND summary != ''
       AND (search_norm IS NULL OR search_norm = '' OR modality IS NULL OR technologies IS NULL
            OR requirements_must IS NULL OR published_at IS NULL OR region IS NULL)`
  );
  let updated = 0;
  for (const row of rows) {
    const parsed = parseJobDetails({
      title: row.title,
      summary: row.summary || '',
      location: row.location || '',
      modality: row.modality,
      salary_min: row.salary_min,
      salary_max: row.salary_max,
      salary_text: row.salary_text,
      published_at: row.published_at,
      technologies: undefined,
    });
    const techs = row.technologies
      ? row.technologies
      : (parsed.technologies.length ? JSON.stringify(parsed.technologies) : null);
    const updates: Record<string, any> = {};
    if (!row.search_norm) updates.search_norm = buildSearchText(row.title, row.company || '', row.location || '', row.summary || '');
    if (!row.modality && parsed.modality) updates.modality = parsed.modality;
    if (!row.contract_type && parsed.contract_type) updates.contract_type = parsed.contract_type;
    if (!row.workday && parsed.workday) updates.workday = parsed.workday;
    if (!row.experience_text && parsed.experience_text) updates.experience_text = parsed.experience_text;
    if (row.experience_years === null && parsed.experience_years !== null) updates.experience_years = parsed.experience_years;
    if (!row.education && parsed.education) updates.education = parsed.education;
    if (!row.published_at && parsed.published_at) updates.published_at = parsed.published_at;
    if (row.salary_min === null && parsed.salary_min !== null) updates.salary_min = parsed.salary_min;
    if (row.salary_max === null && parsed.salary_max !== null) updates.salary_max = parsed.salary_max;
    if (!row.salary_text && parsed.salary_text) updates.salary_text = parsed.salary_text;
    if (!row.technologies && techs) updates.technologies = techs;
    if (!row.requirements_must && parsed.requirements_must.length) updates.requirements_must = JSON.stringify(parsed.requirements_must);
    if (!row.requirements_nice && parsed.requirements_nice.length) updates.requirements_nice = JSON.stringify(parsed.requirements_nice);
    if (!row.region && parsed.region) updates.region = parsed.region;
    if (!row.commune && parsed.commune) updates.commune = parsed.commune;
    const keys = Object.keys(updates);
    if (!keys.length) continue;
    await db.run(
      `UPDATE job_offers SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
      [...keys.map((k) => updates[k]), row.id]
    );
    updated++;
  }
  return updated;
}

/**
 * Recalcula la compatibilidad (análisis local) de las ofertas cuyo perfil/CV cambió.
 * Conserva el estado IA y el historial del usuario. Devuelve cuántas actualizó.
 */
export async function recalculateCompatibility(options: { forceAll?: boolean; limit?: number } = {}): Promise<number> {
  const db = getDb();
  const ctx = await buildCandidateContext();
  const limit = options.limit ?? -1;
  const rows: JobRecord[] = options.forceAll
    ? await db.all('SELECT * FROM job_offers ORDER BY created_at DESC LIMIT ?', [limit])
    : await db.all(
        `SELECT * FROM job_offers
         WHERE compatibility_profile_hash IS NULL OR compatibility_profile_hash != ?
            OR compatibility_cv_hash IS NOT ? OR compatibility_score IS NULL
            OR compatibility_details IS NULL
         ORDER BY created_at DESC LIMIT ?`,
        [ctx.profileHash, ctx.cvHash, limit]
      );
  if (!rows.length) return 0;

  let updated = 0;
  const now = nowIso();
  for (const row of rows) {
    try {
      const prev = safeJsonParse<Partial<CompatibilityDetails>>(row.compatibility_details, {});
      const shouldReuseAI = prev && prev.method === 'ai' && row.compatibility_profile_hash === ctx.profileHash && row.compatibility_cv_hash === ctx.cvHash;
      if (shouldReuseAI) continue;
      const details = analyzeCompatibilityLocal(row, ctx);
      // Conservar el método anterior solo si el perfil no cambió; aquí cambió o faltaba
      await db.run(
        `UPDATE job_offers SET compatibility_score = ?, compatibility_class = ?, compatibility_details = ?,
           compatibility_updated_at = ?, compatibility_profile_hash = ?, compatibility_cv_hash = ?
         WHERE id = ?`,
        [details.score, details.classification, JSON.stringify(details), now, ctx.profileHash, ctx.cvHash, row.id]
      );
      updated++;
    } catch (err: any) {
      console.error(`[Compatibilidad] No se pudo recalcular la oferta ${row.id}:`, err?.message || err);
    }
  }
  if (updated > 0) emitEvent('jobs', { action: 'recalculated', updated });
  return updated;
}

/** Migraciones ligeras de columnas nuevas que pudieran faltar en tablas existentes. */
export async function runSchemaTouchups(): Promise<void> {
  await ensureColumnExists('job_status_history', 'note', 'TEXT');
  await ensureColumnExists('application_logs', 'error_message', 'TEXT');
}

/** Mantenimiento de arranque: rellena campos faltantes y recalcula compatibilidad obsoleta. */
export async function runStartupMaintenance(): Promise<{ backfilled: number; recalculated: number }> {
  try {
    await runSchemaTouchups();
    const backfilled = await backfillJobFields();
    const recalculated = await recalculateCompatibility();
    if (backfilled || recalculated) {
      console.log(`[Mantenimiento] Campos completados: ${backfilled} · Compatibilidades recalculadas: ${recalculated}`);
    }
    return { backfilled, recalculated };
  } catch (err: any) {
    console.error('[Mantenimiento] Error en el arranque:', err?.message || err);
    return { backfilled: 0, recalculated: 0 };
  }
}

void extractTechnologies;
