import { portalLink } from './portalLinks';
import type {
  AIStatus,
  CandidateContext,
  CompatibilityDetails,
  JobOfferPayload,
  JobRecord,
} from '../types';
import { analyzeCompatibilityLocal } from '../compatibility';
import { buildCandidateContext } from '../candidate';
import { findBestDuplicate } from '../dedupe';
import { emitEvent } from '../events';
import {
  buildSearchText,
  nowIso,
  safeJsonParse,
  truncate,
} from '../utils/text';
import { parseJobDetails, jobTechnologies, parseModality } from './jobParser';
import { applyJobAIOutcome, evaluateJobsBatch } from './aiFilter';

/** Divide un arreglo en lotes (evita superar el límite de variables de SQLite). */
function chunkArray<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) chunks.push(arr.slice(i, i + size));
  return chunks;
}

/**
 * Normaliza una URL de oferta: elimina parámetros de seguimiento (utm_*, ref, etc.),
 * anclas y barras finales, conservando solo identificadores de la vacante.
 */
export function normalizeJobUrl(url: string): string {
  const trimmedUrl = url?.trim() || '';
  if (!trimmedUrl) return '';
  const portal = portalLink(trimmedUrl);
  if (portal) return portal.url;
  try {
    const parsed = new URL(trimmedUrl);
    parsed.hash = '';
    const allowedParams = ['jk', 'id', 'currentJobId', 'vjk', 'offerId', 'idOferta', 'jobId', 'vacancyId'];
    const currentParams = Array.from(parsed.searchParams.keys());
    for (const param of currentParams) {
      if (!allowedParams.includes(param)) parsed.searchParams.delete(param);
    }
    // Parámetros conservados en orden estable
    const kept = allowedParams
      .map((name) => [name, parsed.searchParams.get(name)] as const)
      .filter(([, value]) => value !== null);
    parsed.search = '';
    for (const [name, value] of kept) parsed.searchParams.set(name, value as string);

    let pathname = parsed.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
    parsed.pathname = pathname || '/';
    const result = parsed.toString();
    return (result.endsWith('/') && parsed.pathname !== '/' ? result.slice(0, -1) : result) || parsed.origin;
  } catch {
    return trimmedUrl.replace(/\/+$/, '');
  }
}

function toTextOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return truncate(value, 2000);
  if (Array.isArray(value)) {
    const clean = value.map((v) => truncate(String(v), 300)).filter(Boolean).slice(0, 20);
    return clean.length ? JSON.stringify(clean) : null;
  }
  return null;
}

/** Inserta una oferta nueva o duplicada y devuelve el id (o null si se ignoró). */
async function insertRow(db: any, columns: Record<string, any>): Promise<number | null> {
  const keys = Object.keys(columns);
  const placeholders = keys.map(() => '?').join(', ');
  const result = await db.run(
    `INSERT OR IGNORE INTO job_offers (${keys.join(', ')}) VALUES (${placeholders})`,
    keys.map((k) => columns[k])
  );
  if ((result?.changes ?? 0) <= 0) return null;
  return Number(result.lastID);
}

interface SaveStats {
  saved: number;
  duplicates: number;
  discarded: number;
  total: number;
  newJobIds: number[];
}

/**
 * Guarda un lote de ofertas:
 * 1. Normaliza URLs y descarta duplicados exactos.
 * 2. Detecta duplicados entre portales (agrupa sin borrar registros ni enlaces).
 * 3. Analiza campos de la oferta (sueldo, modalidad, fecha, tecnologías, requisitos...).
 * 4. Calcula compatibilidad local y evalúa con IA (si hay instrucciones y proveedor).
 * 5. Aplica estados IA independientes; si la IA falla, conserva la oferta y programa reintento.
 */
export async function saveJobOffersBatch(
  db: any,
  jobs: JobOfferPayload[],
  aiInstructions: string,
  options: { ctx?: CandidateContext } = {}
): Promise<SaveStats> {
  const stats: SaveStats = { saved: 0, duplicates: 0, discarded: 0, total: jobs?.length || 0, newJobIds: [] };
  if (!jobs || jobs.length === 0) return stats;

  // 1. Normalizar URLs y deduplicar dentro del mismo lote
  const byIdentity = new Map<string, JobOfferPayload>();
  for (let job of jobs) {
    if (!job || !job.title || !job.url) continue;
    const link = portalLink(job.url);
    if (link && link.platform === job.platform) job = { ...job, source_job_id: link.id };
    const normalizedUrl = normalizeJobUrl(job.url);
    if (!normalizedUrl) continue;
    const cleanJob: JobOfferPayload = { ...job, title: truncate(String(job.title), 300), url: normalizedUrl };
    const identity = link ? link.platform + ':' + link.id : normalizedUrl;
    if (!byIdentity.has(identity)) {
      byIdentity.set(identity, cleanJob);
    } else {
      // Mismo aviso en el lote: conservar la descripción más completa
      const prev = byIdentity.get(identity)!;
      if ((cleanJob.summary || '').length > (prev.summary || '').length) {
        byIdentity.set(identity, { ...prev, ...cleanJob, summary: cleanJob.summary });
      }
    }
  }
  const batchUnique = Array.from(byIdentity.values());
  if (batchUnique.length === 0) return stats;

  // 2. Duplicados exactos por URL ya guardados
  const known = new Map<string, JobRecord>();
  for (const chunk of chunkArray(batchUnique, 150)) {
    const placeholders = chunk.map(() => '?').join(',');
    const rows = await db.all(`SELECT * FROM job_offers WHERE url IN (${placeholders})`, chunk.map((j) => j.url));
    for (const row of rows) known.set(normalizeJobUrl(row.url), row);
  }
  // Las importaciones anteriores guardaron enlaces /rc/clk de Indeed y otros slugs de Computrabajo.
  const keyById = new Map<string, string>();
  for (const job of batchUnique) {
    const link = portalLink(job.url);
    if (link && !known.has(job.url)) keyById.set(link.platform + ':' + link.id, job.url);
  }
  if (keyById.size) {
    const previous = await db.all("SELECT id, url FROM job_offers WHERE platform IN ('Indeed','Computrabajo') ORDER BY is_duplicate, id");
    for (const prev of previous) {
      const link = portalLink(prev.url);
      if (!link) continue;
      const wanted = keyById.get(link.platform + ':' + link.id);
      if (wanted && !known.has(wanted)) known.set(wanted, await db.get('SELECT * FROM job_offers WHERE id = ?', prev.id));
    }
  }
  const ctx = options.ctx || (await buildCandidateContext());
  const candidates: JobOfferPayload[] = [];
  let refreshed = 0;
  for (const payload of batchUnique) {
    let existing = known.get(payload.url);
    if (!existing && payload.platform === 'Trabajando' && /^\d+$/.test(payload.source_job_id || '')) {
      const legacy = 'https://www.trabajando.cl/empleos/ofertas/' + payload.source_job_id;
      existing = await db.get('SELECT * FROM job_offers WHERE platform = ? AND (source_job_id = ? OR url = ?) ORDER BY is_duplicate LIMIT 1',
        [payload.platform, payload.source_job_id, legacy]);
      if (existing?.url === legacy) {
        await db.run('UPDATE job_offers SET url = ?, source_job_id = ?, availability_checked_at = NULL, availability_detail = NULL WHERE id = ?', payload.url, payload.source_job_id, existing.id);
      }
    }
    if (!existing) {
      candidates.push(payload);
      continue;
    }
    stats.duplicates++;
    if ((payload.summary?.length ?? 0) <= (existing.summary?.length ?? 0) + 40) continue;
    const target = existing.canonical_job_id
      ? await db.get('SELECT * FROM job_offers WHERE id = ?', existing.canonical_job_id)
      : existing;
    if (!target) continue;
    await mergeIntoCanonical(db, target, {
      ...parseJobDetails(payload), location: payload.location, company: payload.company, expires_at: payload.expires_at, benefits: toTextOrNull(payload.benefits),
    }, ctx);
    refreshed++;
  }
  if (refreshed) emitEvent('jobs', { action: 'refreshed', count: refreshed });
  if (!candidates.length) return stats;

  const instructions = (aiInstructions ?? ctx.profile.aiInstructions ?? '').trim();
  const now = nowIso();

  const newlyInserted: JobRecord[] = [];

  for (const payload of candidates) {
    const parsed = parseJobDetails(payload);
    const location = truncate(payload.location || 'Sin especificar', 200) || 'Sin especificar';
    const company = truncate(payload.company || 'Empresa Oculta', 200) || 'Empresa Oculta';
    const searchNorm = buildSearchText(payload.title, company, location, parsed.summary);
    const benefits = toTextOrNull(payload.benefits);

    // 3. Duplicado lógico entre portales
    const duplicate = await findBestDuplicate(db, {
      title: payload.title,
      company,
      summary: parsed.summary,
      location,
      modality: parsed.modality || parseModality(parsed.summary),
      published_at: parsed.published_at,
      platform: payload.platform,
      source_job_id: payload.source_job_id || null,
    });

    if (duplicate) {
      const canonical = duplicate.canonical;
      const inheritedStatus = canonical.status || 'Pendiente';
      const copyDetails = canonical.compatibility_details || null;
      const dupId = await insertRow(db, {
        title: payload.title,
        company,
        url: payload.url,
        platform: payload.platform,
        location,
        summary: parsed.summary,
        status: inheritedStatus,
        discarded_at: inheritedStatus === 'Descartado' ? (canonical.discarded_at || now) : null,
        salary_min: parsed.salary_min,
        salary_max: parsed.salary_max,
        salary_text: parsed.salary_text,
        modality: parsed.modality,
        contract_type: parsed.contract_type,
        workday: parsed.workday,
        experience_text: parsed.experience_text,
        experience_years: parsed.experience_years,
        education: parsed.education,
        published_at: parsed.published_at,
        expires_at: payload.expires_at || null,
        technologies: parsed.technologies.length ? JSON.stringify(parsed.technologies) : null,
        benefits,
        requirements_must: parsed.requirements_must.length ? JSON.stringify(parsed.requirements_must) : null,
        requirements_nice: parsed.requirements_nice.length ? JSON.stringify(parsed.requirements_nice) : null,
        source_job_id: payload.source_job_id || null,
        compatibility_score: canonical.compatibility_score ?? null,
        compatibility_class: canonical.compatibility_class ?? null,
        compatibility_details: copyDetails,
        compatibility_updated_at: canonical.compatibility_updated_at || null,
        compatibility_profile_hash: canonical.compatibility_profile_hash || null,
        compatibility_cv_hash: canonical.compatibility_cv_hash || null,
        ai_status: 'Evaluada localmente',
        ai_error: null,
        ai_attempts: 0,
        is_favorite: 0,
        status_changed_at: canonical.status_changed_at || now,
        availability_status: 'No verificable',
        duplicate_group_id: canonical.duplicate_group_id || canonical.id,
        canonical_job_id: canonical.id,
        is_duplicate: 1,
        search_norm: searchNorm,
        region: parsed.region,
        commune: parsed.commune,
        raw_extra: payload.raw_extra ? JSON.stringify(payload.raw_extra).slice(0, 4000) : null,
      });
      if (dupId === null) continue;

      stats.duplicates++;
      await db.run(
        'INSERT OR IGNORE INTO job_duplicates (canonical_job_id, duplicate_job_id, confidence, reasons, created_at) VALUES (?, ?, ?, ?, ?)',
        [canonical.id, dupId, duplicate.confidence, JSON.stringify(duplicate.reasons), now]
      );
      // Conservar la descripción más completa y los datos que falten en la oferta canónica
      await mergeIntoCanonical(db, canonical, {
        summary: parsed.summary,
        salary_min: parsed.salary_min,
        salary_max: parsed.salary_max,
        salary_text: parsed.salary_text,
        modality: parsed.modality,
        contract_type: parsed.contract_type,
        workday: parsed.workday,
        experience_text: parsed.experience_text,
        experience_years: parsed.experience_years,
        education: parsed.education,
        published_at: parsed.published_at,
        expires_at: payload.expires_at || null,
        technologies: parsed.technologies,
        benefits,
        requirements_must: parsed.requirements_must,
        requirements_nice: parsed.requirements_nice,
        location,
        region: parsed.region,
        commune: parsed.commune,
      }, ctx);
      continue;
    }

    // 4. Oferta nueva: análisis local + inserción previa (así nunca se pierde si falla la IA)
    const jobForAnalysis: Partial<JobRecord> = {
      title: payload.title,
      company,
      summary: parsed.summary,
      location,
      modality: parsed.modality,
      salary_min: parsed.salary_min,
      salary_max: parsed.salary_max,
      salary_text: parsed.salary_text,
      technologies: parsed.technologies.length ? JSON.stringify(parsed.technologies) : null,
      requirements_must: parsed.requirements_must.length ? JSON.stringify(parsed.requirements_must) : null,
      requirements_nice: parsed.requirements_nice.length ? JSON.stringify(parsed.requirements_nice) : null,
      experience_text: parsed.experience_text,
      experience_years: parsed.experience_years,
      education: parsed.education,
      published_at: parsed.published_at,
      platform: payload.platform,
    };
    const localDetails: CompatibilityDetails = analyzeCompatibilityLocal(jobForAnalysis, ctx);
    const initialAiStatus: AIStatus = instructions ? 'En análisis' : 'Evaluada localmente';

    const newId = await insertRow(db, {
      title: payload.title,
      company,
      url: payload.url,
      platform: payload.platform,
      location,
      summary: parsed.summary,
      status: 'Pendiente',
      salary_min: parsed.salary_min,
      salary_max: parsed.salary_max,
      salary_text: parsed.salary_text,
      modality: parsed.modality,
      contract_type: parsed.contract_type,
      workday: parsed.workday,
      experience_text: parsed.experience_text,
      experience_years: parsed.experience_years,
      education: parsed.education,
      published_at: parsed.published_at,
      expires_at: payload.expires_at || null,
      technologies: parsed.technologies.length ? JSON.stringify(parsed.technologies) : null,
      benefits,
      requirements_must: parsed.requirements_must.length ? JSON.stringify(parsed.requirements_must) : null,
      requirements_nice: parsed.requirements_nice.length ? JSON.stringify(parsed.requirements_nice) : null,
      source_job_id: payload.source_job_id || null,
      compatibility_score: localDetails.score,
      compatibility_class: localDetails.classification,
      compatibility_details: JSON.stringify(localDetails),
      compatibility_updated_at: now,
      compatibility_profile_hash: ctx.profileHash,
      compatibility_cv_hash: ctx.cvHash,
      ai_status: initialAiStatus,
      ai_last_attempt_at: instructions ? now : null,
      ai_attempts: 0,
      is_favorite: 0,
      status_changed_at: now,
      availability_status: 'No verificable',
      duplicate_group_id: null,
      canonical_job_id: null,
      is_duplicate: 0,
      search_norm: searchNorm,
      region: parsed.region,
      commune: parsed.commune,
      raw_extra: payload.raw_extra ? JSON.stringify(payload.raw_extra).slice(0, 4000) : null,
    });
    if (newId === null) continue;

    stats.saved++;
    stats.newJobIds.push(newId);
    newlyInserted.push({
      id: newId,
      title: payload.title,
      company,
      url: payload.url,
      platform: payload.platform,
      location,
      status: 'Pendiente',
      summary: parsed.summary,
      modality: parsed.modality,
      salary_min: parsed.salary_min,
      salary_max: parsed.salary_max,
      salary_text: parsed.salary_text,
      technologies: parsed.technologies.length ? JSON.stringify(parsed.technologies) : null,
      requirements_must: parsed.requirements_must.length ? JSON.stringify(parsed.requirements_must) : null,
      requirements_nice: parsed.requirements_nice.length ? JSON.stringify(parsed.requirements_nice) : null,
      experience_text: parsed.experience_text,
      experience_years: parsed.experience_years,
      education: parsed.education,
      published_at: parsed.published_at,
      is_duplicate: 0,
      ai_status: initialAiStatus,
      ai_attempts: 0,
      ai_last_attempt_at: null,
      discarded_at: null,
      status_changed_at: now,
      compatibility_profile_hash: ctx.profileHash,
      compatibility_cv_hash: ctx.cvHash,
      compatibility_score: localDetails.score,
    } as JobRecord);
  }

  // 5. Evaluar con IA (o evaluación local) las ofertas nuevas y aplicar estados independientes
  if (newlyInserted.length > 0) {
    try {
      const outcomes = await evaluateJobsBatch(newlyInserted, instructions, ctx);
      for (let i = 0; i < newlyInserted.length; i++) {
        if (await applyJobAIOutcome(db, newlyInserted[i], outcomes[i])) stats.discarded++;
      }
    } finally {
      if (instructions) await db.run(
        `UPDATE job_offers SET ai_status = 'Pendiente de reintento'
         WHERE ai_status = 'En análisis' AND id IN (${newlyInserted.map(() => '?').join(',')})`,
        newlyInserted.map(j => j.id)
      );
    }
    emitEvent('jobs', { action: 'added', count: newlyInserted.length });
  }
  if (stats.duplicates > 0) emitEvent('jobs', { action: 'duplicates', count: stats.duplicates });
  return stats;
}

/** Actualiza la oferta canónica con la mejor descripción y los datos faltantes de un duplicado. */
async function mergeIntoCanonical(db: any, canonical: JobRecord, incoming: Record<string, any>, ctx: CandidateContext): Promise<void> {
  const updates: Record<string, any> = {};
  const incomingSummary = typeof incoming.summary === 'string' ? incoming.summary : '';
  if ((!canonical.location || canonical.location === 'Sin especificar') && incoming.location && incoming.location !== 'Sin especificar')
    updates.location = incoming.location;
  if ((!canonical.company || canonical.company === 'Empresa Oculta') && incoming.company && incoming.company !== 'Empresa Oculta')
    updates.company = incoming.company;
  const currentSummary = canonical.summary || '';
  if (incomingSummary.length > currentSummary.length + 40) {
    updates.summary = incomingSummary;
  }
  const fillIfEmpty: Array<[string, any]> = [
    ['salary_min', incoming.salary_min], ['salary_max', incoming.salary_max], ['salary_text', incoming.salary_text],
    ['modality', incoming.modality], ['contract_type', incoming.contract_type], ['workday', incoming.workday],
    ['experience_text', incoming.experience_text], ['experience_years', incoming.experience_years],
    ['education', incoming.education], ['published_at', incoming.published_at], ['expires_at', incoming.expires_at],
    ['benefits', incoming.benefits], ['region', incoming.region], ['commune', incoming.commune],
  ];
  for (const [key, value] of fillIfEmpty) {
    if (value !== null && value !== undefined && (canonical[key] === null || canonical[key] === undefined || canonical[key] === '')) {
      updates[key] = value;
    }
  }
  // Unión de tecnologías y requisitos
  const mergeJsonList = (field: string, next: unknown) => {
    const current = safeJsonParse<string[]>(canonical[field], []);
    const add = Array.isArray(next) ? next : [];
    const merged = Array.from(new Set([...(Array.isArray(current) ? current : []), ...add]));
    if (merged.length > (current?.length || 0)) updates[field] = JSON.stringify(merged);
  };
  mergeJsonList('technologies', incoming.technologies);
  mergeJsonList('requirements_must', incoming.requirements_must);
  mergeJsonList('requirements_nice', incoming.requirements_nice);

  const mergedSummary = updates.summary ?? currentSummary;
  const fieldsChanged = Object.keys(updates).length > 0;
  if (!fieldsChanged) return;

  if (updates.summary || updates.location || updates.modality || updates.salary_min || updates.region) {
    const merged: Partial<JobRecord> = {
      ...canonical,
      ...updates,
      summary: mergedSummary,
      technologies: updates.technologies ?? canonical.technologies,
      requirements_must: updates.requirements_must ?? canonical.requirements_must,
      requirements_nice: updates.requirements_nice ?? canonical.requirements_nice,
      salary_min: updates.salary_min ?? canonical.salary_min,
      salary_max: updates.salary_max ?? canonical.salary_max,
      modality: updates.modality ?? canonical.modality,
    };
    const details = analyzeCompatibilityLocal(merged, ctx);
    updates.compatibility_score = details.score;
    updates.compatibility_class = details.classification;
    updates.compatibility_details = JSON.stringify(details);
    updates.compatibility_updated_at = nowIso();
    updates.compatibility_profile_hash = ctx.profileHash;
    updates.compatibility_cv_hash = ctx.cvHash;
  }
  updates.search_norm = buildSearchText(
    updates.title ?? canonical.title,
    updates.company ?? canonical.company,
    updates.location ?? canonical.location,
    mergedSummary
  );
  const keys = Object.keys(updates);
  await db.run(
    `UPDATE job_offers SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
    [...keys.map((k) => updates[k]), canonical.id]
  );
}

/** Guarda una sola oferta (compatibilidad con llamadas antiguas). */
export async function saveJobOffer(db: any, job: JobOfferPayload): Promise<boolean> {
  const stats = await saveJobOffersBatch(db, [job], job.aiInstructions || '');
  return stats.saved > 0 || stats.duplicates > 0;
}

/** Ayuda de diagnóstico: tecnologías detectadas en un texto de oferta. */
export function detectTechnologies(title: string, summary: string): string[] {
  return jobTechnologies({ technologies: JSON.stringify([]), title, summary });
}
