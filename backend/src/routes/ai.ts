import { prepareShortlist } from '../cv/shortlist';
import { Router } from 'express';
import { getDb } from '../db';
import { asyncHandler, HttpError, parseId } from './http';
import { generateApplicationPack, generateAnswersForQuestions, defaultOfferQuestions, getApplicationHistory, type Tone } from '../assistant';
import { generateTailoredCv, resolveGeneratedCv } from '../cv/generator';
import { getAiStats } from '../ai/aiStats';
import { canUseAIFor } from '../ai/aiRuntime';
import { generateOfferQuestions } from '../ai/jobAssistant';
import { getPreferences, resetPreferences } from '../preferences';
import { retryPendingAIJobs } from '../bot/aiFilter';
import { getCvStatus } from '../cvService';
import { cleanString, redactSensitive } from '../utils/security';
import { loadProfile } from '../candidate';
import type { JobRecord, UserProfile } from '../types';

const router = Router();
router.post('/cv/shortlist', asyncHandler(async (_req, res) => {
  res.json(await prepareShortlist());
}));

/** POST /api/ai/answers — respuestas a preguntas libres (reutiliza respuestas previas similares). */
router.post('/ai/answers', asyncHandler(async (req, res) => {
  const body = req.body || {};
  const questions = typeof body.questions === 'string' ? body.questions.slice(0, 6000) : '';
  if (!questions.trim()) throw new HttpError(400, 'No se proporcionaron preguntas válidas.');
  let profile: UserProfile = body.profile && typeof body.profile === 'object' && Object.keys(body.profile).length > 0 ? body.profile : await loadProfile();
  const result = await generateAnswersForQuestions({
    questions,
    jobContext: cleanString(body.jobContext, 6000),
    extraInstructions: cleanString(body.extraInstructions, 1500),
    profile,
    jobId: body.jobId ? Number(body.jobId) : null,
    tone: body.tone as Tone | undefined,
    maxChars: body.maxChars ?? null,
    force: !!body.force,
  });
  res.json(result);
}));

/** POST /api/ai/offer-questions — preguntas típicas de la oferta (IA o lista local de respaldo). */
router.post('/ai/offer-questions', asyncHandler(async (req, res) => {
  const { title, company, summary, location } = req.body || {};
  const cleanTitle = cleanString(title, 200);
  const cleanSummary = cleanString(summary, 6000);
  if (!cleanTitle && !cleanSummary) throw new HttpError(400, 'Falta información de la oferta para generar preguntas.');
  const availability = canUseAIFor('questions');
  if (!availability.allowed) {
    res.json({ questions: defaultOfferQuestions(), source: 'local', warning: `IA no disponible (${availability.reason || 'sin configurar'}); se usaron preguntas típicas.` });
    return;
  }
  try {
    const questions = await generateOfferQuestions({ title: cleanTitle, company: cleanString(company, 200), summary: cleanSummary, location: cleanString(location, 200) });
    res.json({ questions, source: 'ai' });
  } catch (err: any) {
    res.json({ questions: defaultOfferQuestions(), source: 'local', warning: `No se pudo usar la IA (${redactSensitive(err)}); se usaron preguntas típicas.` });
  }
}));

/** POST /api/jobs/:id/assistant — genera el paquete completo de postulación para una oferta. */
router.post('/jobs/:id/assistant', asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const job: JobRecord | undefined = await getDb().get('SELECT * FROM job_offers WHERE id = ?', [id]);
  if (!job) throw new HttpError(404, 'Oferta no encontrada.');
  const body = req.body || {};
  const topics = Array.isArray(body.topics) ? body.topics.filter((t: any) => typeof t === 'string') : undefined;
  const profile: UserProfile | undefined = body.profile && typeof body.profile === 'object' && Object.keys(body.profile).length > 0 ? body.profile : undefined;
  const pack = await generateApplicationPack(job, {
    profile,
    tone: body.tone as Tone | undefined,
    maxChars: body.maxChars ?? null,
    topics,
    extraInstructions: cleanString(body.extraInstructions, 1000),
  });
  res.json(pack);
}));

/** GET /api/jobs/:id/assistant/history — historial de respuestas de la oferta. */
router.get('/jobs/:id/assistant/history', asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const answers = await getApplicationHistory(id);
  res.json({ answers });
}));

/** POST /api/jobs/:id/cv — genera una versión del CV adaptada a la oferta (local, PDF). */
router.post('/jobs/:id/cv', asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const job: JobRecord | undefined = await getDb().get('SELECT * FROM job_offers WHERE id = ?', [id]);
  if (!job) throw new HttpError(404, 'Oferta no encontrada.');
  try {
    const result = await generateTailoredCv(job, await loadProfile());
    res.json(result);
  } catch (err: any) {
    throw new HttpError(400, redactSensitive(err?.message || 'No se pudo generar el CV personalizado.'));
  }
}));

/** GET /api/cv/generated/:file — descarga segura de un CV generado. */
router.get('/cv/generated/:file', asyncHandler(async (req, res) => {
  const file = String(req.params.file || '');
  const fullPath = resolveGeneratedCv(file);
  if (!fullPath) throw new HttpError(404, 'CV generado no encontrado.');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${file}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(fullPath);
}));

/** GET /api/ai/stats — estadísticas de consumo, caché y errores por proveedor. */
router.get('/ai/stats', asyncHandler(async (_req, res) => {
  res.json(await getAiStats(7));
}));

/** POST /api/ai/retry-pending — reintenta ofertas pendientes de análisis IA. */
router.post('/ai/retry-pending', asyncHandler(async (req, res) => {
  const limit = Math.min(20, Math.max(1, Number(req.body?.limit || req.query.limit) || 5));
  const result = await retryPendingAIJobs(limit);
  res.json({ status: 'ok', ...result });
}));

/** GET /api/preferences — perfil de preferencias aprendido localmente. */
router.get('/preferences', asyncHandler(async (_req, res) => {
  res.json(await getPreferences());
}));

/** POST /api/preferences/reset — reinicia el aprendizaje de preferencias. */
router.post('/preferences/reset', asyncHandler(async (_req, res) => {
  await resetPreferences();
  res.json({ status: 'ok' });
}));

/** GET /api/profile/cv-status — estado del CV (cacheado por hash). */
router.get('/profile/cv-status', asyncHandler(async (req, res) => {
  const profile = await loadProfile();
  const cvPath = req.query.path ? cleanString(req.query.path, 500) : profile.cvPath;
  res.json(await getCvStatus(cvPath));
}));

export default router;
