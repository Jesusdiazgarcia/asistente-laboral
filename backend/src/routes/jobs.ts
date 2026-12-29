import { opportunity, searchGroups } from '../opportunities';
import { Router } from 'express';
import { getDb } from '../db';
import { asyncHandler, HttpError, intParam, listParam, parseId, escapeLike } from './http';
import { JOB_STATUSES, JOB_STATUS_LABELS, type CompatibilityDetails, type JobRecord } from '../types';
import { computePreferenceBoost, getPreferences, recordPreferenceEvent, type LearnedPreferences } from '../preferences';
import { jobTechnologies } from '../bot/jobParser';
import { getApplicationHistory } from '../assistant';
import { emitEvent } from '../events';
import { cleanString } from '../utils/security';
import { normalizeText, nowIso, safeJsonParse } from '../utils/text';

const router = Router();

const APPLIED_STATUSES = new Set(['Postulado', 'EnProceso', 'Entrevista', 'OfertaRecibida', 'Rechazada', 'Finalizada']);

const MODALITY_ALIASES: Record<string, string> = {
  remoto: 'Remoto', remota: 'Remoto', remote: 'Remoto',
  hibrido: 'Híbrido', híbrido: 'Híbrido', hybrid: 'Híbrido',
  presencial: 'Presencial', onsite: 'Presencial',
  'no especificada': '', 'sin especificar': '', '': '',
};

interface EnrichedJob extends Record<string, any> {
  compatibility: CompatibilityDetails | null;
  technologies: string[];
  requirements_must: string[];
  requirements_nice: string[];
  previousPosting?: { id: number; published_at: string };
  preference_adjustment: number;
  preference_reasons: string[];
}

/** Prepara una fila de oferta para el frontend (compatibilidad, tecnologías, ajuste de preferencias). */
function enrichJob(row: any, prefs: LearnedPreferences): EnrichedJob {
  const details = safeJsonParse<CompatibilityDetails | null>(row.compatibility_details, null);
  const boost = computePreferenceBoost(row, prefs);
  const out: any = { ...row };
  delete out.compatibility_details;
  return {
    ...out,
    is_favorite: Number(row.is_favorite || 0),
    is_duplicate: Number(row.is_duplicate || 0),
    summary: row.summary || '',
    compatibility: details && typeof details === 'object' && typeof details.score === 'number' ? details : null,
    technologies: jobTechnologies(row),
    requirements_must: safeJsonParse<string[]>(row.requirements_must, []),
    requirements_nice: safeJsonParse<string[]>(row.requirements_nice, []),
    opportunity: opportunity(row, details, boost.boost),
    preference_adjustment: boost.boost,
    preference_reasons: boost.reasons,
  } as EnrichedJob;
}

// El orden se resuelve antes de paginar. Solo la relevancia personalizada
// necesita comparar en memoria los atributos que usa el aprendizaje local.
async function jobPage(whereSql: string, params: any[], page: number, limit: number, sort: string, prefs: LearnedPreferences) {
  const db = getDb();
  const { total } = await db.get(`SELECT COUNT(*) AS total FROM job_offers ${whereSql}`, params);
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * limit;
  let rows: any[];
  if (sort === 'priority' || (sort === 'relevance' && prefs.events >= 3)) {
    const candidates = await db.all(
      `SELECT id, company, title, salary_min, salary_max, location, modality, technologies,
              CASE WHEN technologies IS NULL THEN summary END AS summary, compatibility_score, published_at, created_at,
              CASE WHEN ? = 'priority' THEN compatibility_details END AS compatibility_details
       FROM job_offers ${whereSql} ORDER BY julianday(created_at) DESC, id DESC`, [sort, ...params]);
    const now = Date.now();
    const ids = candidates.map((j: JobRecord) => {
      const boost = computePreferenceBoost(j, prefs).boost;
      const rank = sort === 'priority'
        ? opportunity(j, safeJsonParse<CompatibilityDetails | null>(j.compatibility_details, null), boost, now).priority
        : (j.compatibility_score ?? 0) + boost;
      return { id: j.id, rank };
    }).sort((x, y) => y.rank - x.rank).slice(offset, offset + limit).map(j => j.id);
    rows = ids.length ? await db.all(`SELECT * FROM job_offers WHERE id IN (${ids.map(() => '?').join(',')})`, ids) : [];
    rows.sort((x, y) => ids.indexOf(x.id) - ids.indexOf(y.id));
  } else {
    const order = sort === 'salary' ? 'COALESCE(salary_max, salary_min) DESC, compatibility_score DESC, '
      : sort === 'published' ? 'julianday(published_at) DESC, '
      : sort === 'date' ? '' : sort === 'compatibility' ? 'compatibility_score DESC, ' : 'COALESCE(compatibility_score, 0) DESC, ';
    rows = await db.all(`SELECT * FROM job_offers ${whereSql}
      ORDER BY ${order}julianday(created_at) DESC, id DESC LIMIT ? OFFSET ?`, [...params, limit, offset]);
  }
  return { jobs: rows.map(row => enrichJob(row, prefs)), total, page: safePage, currentPage: safePage, totalPages, pageSize: limit, sort };
}

/**
 * GET /api/jobs — búsqueda y filtrado avanzado en backend con paginación.
 * Soporta búsqueda tolerante a mayúsculas/tildes, filtros combinables y ordenamientos.
 */
router.get('/jobs', asyncHandler(async (req, res) => {
  const db = getDb();
  const q = req.query as Record<string, any>;
  const page = intParam(q.page, 1, 1, 100000);
  const limit = intParam(q.limit, 20, 1, 100);
  const sort = ['priority', 'relevance', 'compatibility', 'date', 'salary', 'published'].includes(String(q.sort)) ? String(q.sort) : 'relevance';

  const where: string[] = [];
  const params: any[] = [];

  const includeDuplicates = q.includeDuplicates === '1' || q.includeDuplicates === 'true';
  if (!includeDuplicates) where.push('COALESCE(is_duplicate, 0) = 0');

  const availability = listParam(q.availability).map((s) => s.toLowerCase());
  if (availability.length) {
    const map: Record<string, string> = {
      activa: 'Activa', 'posiblemente vencida': 'Posiblemente vencida', posiblemente_vencida: 'Posiblemente vencida',
      vencida: 'Vencida', 'no verificable': 'No verificable', no_verificable: 'No verificable',
    };
    const values = availability.map((a) => map[a.replace(/\s+/g, ' ')]).filter(Boolean);
    if (values.length) {
      where.push(`COALESCE(availability_status, 'Activa') IN (${values.map(() => '?').join(',')})`);
      params.push(...values);
    }
  } else if (!(q.includeExpired === '1' || q.includeExpired === 'true')) {
    where.push("COALESCE(availability_status, 'Activa') != 'Vencida'");
  }

  const statuses = listParam(q.status).filter((s) => JOB_STATUSES.includes(s as any));
  if (statuses.length) {
    where.push(`status IN (${statuses.map(() => '?').join(',')})`);
    params.push(...statuses);
  } else if (!(q.includeDiscarded === '1' || q.includeDiscarded === 'true')) {
    where.push("status != 'Descartado'");
  }

  // Búsqueda por palabras clave tolerante a tildes/mayúsculas (todos los términos deben aparecer)
  const search = normalizeText(cleanString(q.q, 120));
  if (search) {
    for (const alternatives of searchGroups(search)) {
      where.push('(' + alternatives.map(() => "COALESCE(search_norm, '') LIKE ? ESCAPE '\\'").join(' OR ') + ')');
      params.push(...alternatives.map(token => '%' + escapeLike(token) + '%'));
    }
  }
  const company = cleanString(q.company, 100);
  if (company) {
    where.push("LOWER(COALESCE(company, '')) LIKE ? ESCAPE '\\'");
    params.push(`%${escapeLike(company.toLowerCase())}%`);
  }
  const title = cleanString(q.title, 100);
  if (title) {
    where.push("LOWER(title) LIKE ? ESCAPE '\\'");
    params.push(`%${escapeLike(title.toLowerCase())}%`);
  }
  const platforms = listParam(q.platform);
  if (platforms.length) {
    where.push(`platform IN (${platforms.map(() => '?').join(',')})`);
    params.push(...platforms);
  }
  const region = cleanString(q.region, 80);
  if (region) {
    where.push("(LOWER(COALESCE(region, '')) LIKE ? OR COALESCE(search_norm, '') LIKE ? ESCAPE '\\')");
    params.push(`%${region.toLowerCase()}%`, `%${escapeLike(normalizeText(region))}%`);
  }
  const commune = cleanString(q.commune, 80);
  if (commune) {
    where.push("(LOWER(COALESCE(location, '')) LIKE ? OR LOWER(COALESCE(commune, '')) LIKE ? ESCAPE '\\')");
    params.push(`%${commune.toLowerCase()}%`, `%${escapeLike(commune.toLowerCase())}%`);
  }
  const modalityParam = listParam(q.modality);
  if (modalityParam.length) {
    const mapped = modalityParam.map((m) => MODALITY_ALIASES[normalizeText(m)] ?? m);
    const named = mapped.filter((m) => m !== '');
    const clauses: string[] = [];
    if (named.length) {
      clauses.push(`LOWER(COALESCE(modality, '')) IN (${named.map(() => '?').join(',')})`);
      params.push(...named.map((m) => m.toLowerCase()));
    }
    if (mapped.some((m) => m === '')) clauses.push("COALESCE(modality, '') = ''");
    if (clauses.length) where.push(`(${clauses.join(' OR ')})`);
  }
  const salaryMin = Number(q.salaryMin);
  if (Number.isFinite(salaryMin) && salaryMin > 0) {
    where.push('COALESCE(salary_max, salary_min) >= ?');
    params.push(salaryMin);
  }
  const salaryMax = Number(q.salaryMax);
  if (Number.isFinite(salaryMax) && salaryMax > 0) {
    where.push('COALESCE(salary_min, salary_max) <= ?');
    params.push(salaryMax);
  }
  const contractType = cleanString(q.contractType, 60);
  if (contractType) {
    where.push("LOWER(COALESCE(contract_type, '')) LIKE ? ESCAPE '\\'");
    params.push(`%${escapeLike(contractType.toLowerCase())}%`);
  }
  const workday = cleanString(q.workday, 60);
  if (workday) {
    where.push("LOWER(COALESCE(workday, '')) LIKE ? ESCAPE '\\'");
    params.push(`%${escapeLike(workday.toLowerCase())}%`);
  }
  const expMin = Number(q.experienceMin);
  if (Number.isFinite(expMin) && q.experienceMin !== '' && q.experienceMin !== undefined) {
    where.push('experience_years IS NOT NULL AND experience_years >= ?');
    params.push(expMin);
  }
  const expMax = Number(q.experienceMax);
  if (Number.isFinite(expMax) && q.experienceMax !== '' && q.experienceMax !== undefined) {
    where.push('(experience_years IS NULL OR experience_years <= ?)');
    params.push(expMax);
  }
  const education = cleanString(q.education, 80);
  if (education) {
    where.push("LOWER(COALESCE(education, '')) LIKE ? ESCAPE '\\'");
    params.push(`%${escapeLike(education.toLowerCase())}%`);
  }
  const dateFrom = cleanString(q.dateFrom, 40);
  if (dateFrom) {
    where.push('datetime(created_at) >= datetime(?)');
    params.push(dateFrom);
  }
  const dateTo = cleanString(q.dateTo, 40);
  if (dateTo) {
    where.push('datetime(created_at) <= datetime(?)');
    params.push(dateTo);
  }
  const publishedAfter = cleanString(q.publishedAfter, 40);
  if (publishedAfter) {
    where.push('published_at IS NOT NULL AND datetime(published_at) >= datetime(?)');
    params.push(publishedAfter);
  }
  const minCompat = Number(q.minCompatibility);
  if (Number.isFinite(minCompat) && minCompat > 0) {
    where.push('compatibility_score >= ?');
    params.push(minCompat);
  }
  if (q.favorite === '1' || q.favorite === 'true') where.push('is_favorite = 1');
  if (q.unreviewed === '1' || q.unreviewed === 'true') where.push("reviewed_at IS NULL AND status = 'Pendiente'");
  if (q.hasSalary === '1' || q.hasSalary === 'true') where.push('(salary_min IS NOT NULL OR salary_max IS NOT NULL)');
  if (q.hasSalary === '0' || q.hasSalary === 'false') where.push('(salary_min IS NULL AND salary_max IS NULL)');
  const aiStatuses = listParam(q.aiStatus);
  if (aiStatuses.length) {
    where.push(`ai_status IN (${aiStatuses.map(() => '?').join(',')})`);
    params.push(...aiStatuses);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  res.json(await jobPage(whereSql, params, page, limit, sort, await getPreferences()));
}));

/** GET /api/jobs/:id — detalle completo, grupo de duplicados e historial. */
router.get('/jobs/:id', asyncHandler(async (req, res) => {
  const db = getDb();
  const id = parseId(req.params.id);
  const row = await db.get('SELECT * FROM job_offers WHERE id = ?', [id]);
  if (!row) throw new HttpError(404, 'Oferta no encontrada.');
  // Marcar como revisada sin cambiar el estado de postulación
  if (!row.reviewed_at) {
    await db.run('UPDATE job_offers SET reviewed_at = ? WHERE id = ?', [nowIso(), id]);
    row.reviewed_at = nowIso();
  }
  const prefs = await getPreferences();
  const job = enrichJob(row, prefs);
  const canonicalId = row.canonical_job_id || row.id;
  const group = await db.all(
    `SELECT id, platform, url, title, company, created_at FROM job_offers
     WHERE id = ? OR canonical_job_id = ? ORDER BY id ASC`,
    [canonicalId, canonicalId]
  );
  const history = await db.all(
    'SELECT id, from_status, to_status, note, created_at FROM job_status_history WHERE job_id = ? ORDER BY id DESC LIMIT 50',
    [id]
  );
  // Solo sugerir republicación con dos fechas distintas y datos del mismo portal.
  if (row.company && !/oculta|confidencial|no informada|empresa en get on board/i.test(row.company) && row.published_at) {
    const previous = await db.get(
      `SELECT id, published_at FROM job_offers
       WHERE company = ? COLLATE NOCASE AND title = ? COLLATE NOCASE AND platform = ?
         AND location IS ? AND url <> ? AND julianday(?) - julianday(published_at) BETWEEN 3 AND 90
       ORDER BY julianday(published_at) DESC LIMIT 1`,
      [row.company, row.title, row.platform, row.location, row.url, row.published_at]);
    if (previous) job.previousPosting = previous;
  }
  const answersHistory = await getApplicationHistory(id);
  res.json({ job, group, history, answersHistory });
}));

interface PatchJobBody {
  status?: unknown;
  notes?: unknown;
  is_favorite?: unknown;
  interview_at?: unknown;
  applied_at?: unknown;
  availability_status?: unknown;
  reviewed?: unknown;
}

/** PATCH /api/jobs/:id — cambia estado, notas, favorito, fechas y registra historial. */
const patchJobHandler = asyncHandler(async (req, res) => {
  const db = getDb();
  const id = parseId(req.params.id);
  const current: JobRecord | undefined = await db.get('SELECT * FROM job_offers WHERE id = ?', [id]);
  if (!current) throw new HttpError(404, 'Oferta no encontrada.');

  const body = (req.body || {}) as PatchJobBody;
  const updates: Record<string, any> = {};
  const now = nowIso();
  const historyNotes: string[] = [];
  let newStatus: string | null = null;

  if (body.status !== undefined) {
    const status = String(body.status);
    if (!JOB_STATUSES.includes(status as any)) throw new HttpError(400, 'Estado de oferta inválido.');
    newStatus = status;
  }
  if (body.notes !== undefined) updates.notes = cleanString(body.notes, 4000);
  if (body.is_favorite !== undefined) updates.is_favorite = body.is_favorite ? 1 : 0;
  if (body.reviewed !== undefined) updates.reviewed_at = body.reviewed ? now : null;
  if (body.interview_at !== undefined) {
    if (body.interview_at === null || body.interview_at === '') updates.interview_at = null;
    else {
      const t = Date.parse(String(body.interview_at));
      if (!Number.isFinite(t)) throw new HttpError(400, 'Fecha de entrevista inválida.');
      updates.interview_at = new Date(t).toISOString();
    }
  }
  if (body.applied_at !== undefined) {
    if (body.applied_at === null || body.applied_at === '') updates.applied_at = null;
    else {
      const t = Date.parse(String(body.applied_at));
      if (!Number.isFinite(t)) throw new HttpError(400, 'Fecha de postulación inválida.');
      updates.applied_at = new Date(t).toISOString();
    }
  }
  if (body.availability_status !== undefined) {
    const allowed = ['Activa', 'Posiblemente vencida', 'Vencida', 'No verificable'];
    if (!allowed.includes(String(body.availability_status))) throw new HttpError(400, 'Estado de disponibilidad inválido.');
    updates.availability_status = String(body.availability_status);
    updates.availability_checked_at = now;
  }

  let statusChanged = false;
  if (newStatus && newStatus !== current.status) {
    statusChanged = true;
    updates.status = newStatus;
    updates.status_changed_at = now;
    if (newStatus === 'Descartado') updates.discarded_at = now;
    else if (current.status === 'Descartado') updates.discarded_at = null;
    if (APPLIED_STATUSES.has(newStatus) && !current.applied_at && updates.applied_at === undefined) {
      updates.applied_at = now;
    }
    if (newStatus === 'Entrevista' && !current.interview_at && updates.interview_at === undefined) {
      historyNotes.push('Marcada en entrevista');
    }
  }

  if (Object.keys(updates).length === 0) {
    res.json({ status: 'ok', job: enrichJob(current, await getPreferences()) });
    return;
  }

  await db.run(
    `UPDATE job_offers SET ${Object.keys(updates).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
    [...Object.keys(updates).map((k) => updates[k]), id]
  );

  if (statusChanged) {
    await db.run(
      'INSERT INTO job_status_history (job_id, from_status, to_status, note, created_at) VALUES (?, ?, ?, ?, ?)',
      [id, current.status, newStatus, historyNotes.join('; ') || 'Cambio manual de estado', now]
    );
    // Eventos de preferencia (no descartan ofertas automáticamente)
    if (newStatus === 'Descartado') await recordPreferenceEvent(id, 'discarded');
    else if (current.status === 'Descartado') await recordPreferenceEvent(id, 'restored');
    if (APPLIED_STATUSES.has(newStatus!) && !APPLIED_STATUSES.has(current.status)) await recordPreferenceEvent(id, 'applied');
    if (newStatus === 'Entrevista') await recordPreferenceEvent(id, 'interview');
    if (newStatus === 'OfertaRecibida') await recordPreferenceEvent(id, 'offer');
  }
  if (updates.is_favorite !== undefined) {
    await recordPreferenceEvent(id, updates.is_favorite ? 'favorite' : 'unfavorite');
  }
  if (updates.notes !== undefined && current.notes !== updates.notes) {
    await db.run(
      'INSERT INTO job_status_history (job_id, from_status, to_status, note, created_at) VALUES (?, ?, ?, ?, ?)',
      [id, current.status, newStatus || current.status, 'Nota personal actualizada', now]
    );
  }

  const updated = await db.get('SELECT * FROM job_offers WHERE id = ?', [id]);
  emitEvent('jobs', { action: 'updated', jobId: id, status: updated?.status });
  res.json({ status: 'ok', job: enrichJob(updated, await getPreferences()) });
});

router.patch('/jobs/:id', patchJobHandler);
router.put('/jobs/:id', patchJobHandler);

/** POST /api/jobs/:id/restore — recupera una oferta descartada (conserva historial). */
router.post('/jobs/:id/restore', asyncHandler(async (req, res) => {
  const db = getDb();
  const id = parseId(req.params.id);
  const current = await db.get('SELECT * FROM job_offers WHERE id = ?', [id]);
  if (!current) throw new HttpError(404, 'Oferta no encontrada.');
  const now = nowIso();
  await db.run(
    "UPDATE job_offers SET status = 'Pendiente', discarded_at = NULL, status_changed_at = ? WHERE id = ?",
    [now, id]
  );
  await db.run(
    'INSERT INTO job_status_history (job_id, from_status, to_status, note, created_at) VALUES (?, ?, ?, ?, ?)',
    [id, current.status, 'Pendiente', 'Oferta recuperada por el usuario', now]
  );
  await recordPreferenceEvent(id, 'restored');
  emitEvent('jobs', { action: 'restored', jobId: id });
  res.json({ status: 'ok' });
}));

/** GET /api/jobs/:id/history — historial de cambios de estado. */
router.get('/jobs/:id/history', asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const rows = await getDb().all(
    'SELECT id, from_status, to_status, note, created_at FROM job_status_history WHERE job_id = ? ORDER BY id DESC LIMIT 100',
    [id]
  );
  res.json({ history: rows });
}));

/** GET /api/kanban — ofertas agrupadas en las 9 columnas del tablero. */
router.get('/kanban', asyncHandler(async (req, res) => {
  const db = getDb();
  const prefs = await getPreferences();
  const columns = [];
  for (const key of ['Pendiente', 'Guardada', 'PorPostular', 'Postulado', 'EnProceso', 'Entrevista', 'OfertaRecibida', 'Rechazada', 'Finalizada']) {
    const requested = intParam(req.query[key], 1, 1, 100000);
    const { jobs, total, page, totalPages } = await jobPage(
      `WHERE COALESCE(is_duplicate, 0) = 0 AND status = ?
       AND COALESCE(availability_status, 'Activa') != 'Vencida'`, [key], requested, 40, 'relevance', prefs);
    columns.push({ key, label: JOB_STATUS_LABELS[key] || key, total, page, totalPages,
      jobs: jobs.map(({ id, title, company, platform, compatibility_score, compatibility_class,
        location, modality, salary_text, published_at, created_at, status, status_changed_at,
        is_favorite, ai_status, interview_at, applied_at, notes }) => ({
        id, title, company, platform, compatibility_score, compatibility_class, location, modality,
        salary_text, published_at, created_at, status, status_changed_at: status_changed_at || created_at,
        is_favorite, ai_status, interview_at, applied_at, notes: notes?.slice(0, 140) || null,
      })),
    });
  }
  const discardedRow = await db.get(
    "SELECT COUNT(*) AS n FROM job_offers WHERE status = 'Descartado' AND COALESCE(is_duplicate, 0) = 0"
  );
  res.json({ columns, discarded: discardedRow?.n || 0 });
}));

/** GET /api/filters/saved — filtros guardados. */
router.get('/filters/saved', asyncHandler(async (_req, res) => {
  const rows = await getDb().all('SELECT id, name, query, created_at FROM saved_filters ORDER BY id DESC LIMIT 50');
  res.json({ filters: rows.map((r: any) => ({ ...r, query: safeJsonParse(r.query, {}) })) });
}));

/** POST /api/filters/saved — guarda una combinación de filtros. */
router.post('/filters/saved', asyncHandler(async (req, res) => {
  const name = cleanString(req.body?.name, 60);
  const query = req.body?.query;
  if (!name) throw new HttpError(400, 'Indica un nombre para el filtro.');
  if (!query || typeof query !== 'object' || Array.isArray(query)) throw new HttpError(400, 'La consulta del filtro es inválida.');
  const json = JSON.stringify(query).slice(0, 4000);
  const result = await getDb().run(
    'INSERT INTO saved_filters (name, query, created_at) VALUES (?, ?, ?)',
    [name, json, nowIso()]
  );
  res.json({ status: 'ok', id: Number(result.lastID) });
}));

/** DELETE /api/filters/saved/:id */
router.delete('/filters/saved/:id', asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  await getDb().run('DELETE FROM saved_filters WHERE id = ?', [id]);
  res.json({ status: 'ok' });
}));

export { enrichJob };
export default router;
