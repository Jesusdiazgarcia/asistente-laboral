import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { getDb, createBackup, listBackups, getDbPath, getAppSetting, setAppSetting } from '../db';
import { asyncHandler, HttpError, parseId, intParam } from './http';
import { BOT_PLATFORMS } from '../bot/platforms';
import { getAIStatusSummary } from '../ai/aiRuntime';
import { getAIInfo, isGeminiConfigured } from '../ai/provider';
import { getGeminiUsageInfo } from '../ai/geminiUsage';
import { getDashboardStats, parseStatsRange } from '../stats';
import {
  listNotifications, getUnreadCount, markNotificationRead, markAllNotificationsRead, generatePeriodicNotifications,
} from '../notifications';
import { runExpiryCheck } from '../expiry';
import { buildCandidateContext, loadProfile, computeProfileHash } from '../candidate';
import { getCvStatus, resolveCvPath } from '../cvService';
import { recalculateCompatibility } from '../maintenance';
import { appEvents, emitEvent } from '../events';
import { cleanString, redactSensitive } from '../utils/security';
import { nowIso, safeJsonParse } from '../utils/text';
import type { UserProfile } from '../types';

const router = Router();
let pendingRecalculation: Promise<unknown> = Promise.resolve();
export function waitForProfileUpdates() { return pendingRecalculation; }

const uploadDir = process.env.UPLOAD_DIR || path.resolve(__dirname, '../../../uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const PROFILE_FIELDS: Array<{ key: keyof UserProfile; max: number }> = [
  { key: 'firstName', max: 80 }, { key: 'lastName', max: 80 }, { key: 'email', max: 120 },
  { key: 'phone', max: 40 }, { key: 'cvPath', max: 500 }, { key: 'expectedSalary', max: 120 },
  { key: 'keywords', max: 800 }, { key: 'aiInstructions', max: 4000 }, { key: 'skills', max: 2000 },
  { key: 'yearsExperience', max: 60 }, { key: 'education', max: 300 }, { key: 'region', max: 100 },
  { key: 'commune', max: 100 }, { key: 'location', max: 150 }, { key: 'preferredModality', max: 40 },
  { key: 'preferences', max: 2000 }, { key: 'availability', max: 300 },
];

/** GET /api/health — estado de la API, proveedor de IA, cuota y disponibilidad. */
router.get('/health', (_req, res) => {
  const summary = getAIStatusSummary();
  res.json({
    status: 'ok',
    geminiConfigured: isGeminiConfigured(),
    ai: summary,
    aiQuota: getGeminiUsageInfo(),
  });
});

/** GET /api/profile — perfil guardado (sin modificar datos existentes). */
router.get('/profile', asyncHandler(async (_req, res) => {
  res.json(await loadProfile());
}));

/** GET /api/profile/status — CV analizado y datos derivados del perfil. */
router.get('/profile/status', asyncHandler(async (_req, res) => {
  const profile = await loadProfile();
  const cv = await getCvStatus(profile.cvPath);
  const ctx = await buildCandidateContext(profile);
  res.json({
    cv,
    detected: {
      skills: ctx.skills.slice(0, 30),
      yearsExperience: ctx.yearsExperience,
      educationLabel: ctx.educationLabel || null,
      location: ctx.locationText || null,
      profileHash: ctx.profileHash,
      cvHash: ctx.cvHash,
    },
  });
}));

/** POST /api/profile — guarda/actualiza el perfil fusionando con el existente. */
router.post('/profile', asyncHandler(async (req, res) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    throw new HttpError(400, 'Datos de perfil inválidos.');
  }
  const db = getDb();
  const existing = await loadProfile();
  const beforeHash = computeProfileHash(existing, (await getCvStatus(existing.cvPath)).hash);

  // Se conservan las claves existentes; solo se actualizan campos conocidos enviados
  const merged: UserProfile = { ...existing };
  for (const field of PROFILE_FIELDS) {
    if (!(field.key in req.body)) continue;
    const value = cleanString(req.body[field.key], field.max);
    if (field.key === 'cvPath') {
      if (value) {
        const resolved = resolveCvPath(value);
        const insideUploads = resolved ? resolved.startsWith(uploadDir + path.sep) : false;
        if (!value.endsWith('.pdf') || (!insideUploads && value !== existing.cvPath)) {
          // No permitir rutas arbitrarias fuera de uploads (protección de rutas locales)
          continue;
        }
      }
      merged.cvPath = value || merged.cvPath || '';
    } else {
      merged[field.key] = value;
    }
  }

  const data = JSON.stringify(merged);
  const row = await db.get('SELECT id FROM user_profile WHERE id = 1');
  if (row) await db.run('UPDATE user_profile SET data = ? WHERE id = 1', [data]);
  else await db.run('INSERT INTO user_profile (id, data) VALUES (1, ?)', [data]);

  const afterHash = computeProfileHash(merged, (await getCvStatus(merged.cvPath)).hash);
  const profileChanged = beforeHash !== afterHash;
  if (profileChanged) {
    // Serializar los cambios de perfil para que el último cálculo prevalezca.
    pendingRecalculation = pendingRecalculation.then(() => recalculateCompatibility())
      .catch(err => { console.error('[Perfil] Error recalculando compatibilidad:', redactSensitive(err)); });
  }
  emitEvent('profile', { changed: profileChanged });
  res.json({ status: 'ok', profileChanged });
}));

/** Configuración de Multer con validación y límite de tamaño para el CV. */
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, _file, cb) => cb(null, `cv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.pdf`),
});
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (ext !== '.pdf' || file.mimetype !== 'application/pdf') {
      cb(new Error('Solo se permiten archivos PDF.'));
      return;
    }
    cb(null, true);
  },
});

/** POST /api/upload-cv — sube el CV validando tipo, tamaño y firma PDF (%PDF-). */
router.post('/upload-cv', (req, res, next) => {
  upload.single('cv')(req, res, (err: any) => {
    if (err) {
      const message = err?.code === 'LIMIT_FILE_SIZE'
        ? 'El archivo supera el límite de 10 MB.'
        : cleanString(err?.message || 'Archivo inválido.', 160);
      res.status(400).json({ error: message || 'Archivo inválido.' });
      return;
    }
    next();
  });
}, asyncHandler(async (req, res) => {
  const file = req.file;
  if (!file) throw new HttpError(400, 'No se subió ningún archivo.');
  try {
    const fd = fs.openSync(file.path, 'r');
    const header = Buffer.alloc(5);
    fs.readSync(fd, header, 0, 5, 0);
    fs.closeSync(fd);
    if (header.toString('ascii') !== '%PDF-') {
      fs.unlinkSync(file.path);
      throw new HttpError(400, 'El archivo no es un PDF válido.');
    }
  } catch (err) {
    try { if (fs.existsSync(file.path)) fs.unlinkSync(file.path); } catch { /* ignorar */ }
    throw err instanceof HttpError ? err : new HttpError(400, 'No se pudo validar el archivo PDF.');
  }
  res.json({ cvPath: path.resolve(file.path), fileName: path.basename(file.path) });
}));

/** Notificaciones locales */
router.get('/notifications', asyncHandler(async (req, res) => {
  const unreadOnly = req.query.unread === '1' || req.query.unread === 'true';
  const limit = intParam(req.query.limit, 50, 1, 200);
  res.json(await listNotifications({ unreadOnly, limit }));
}));

router.get('/notifications/unread-count', asyncHandler(async (_req, res) => {
  res.json({ unread: await getUnreadCount() });
}));

router.post('/notifications/:id/read', asyncHandler(async (req, res) => {
  await markNotificationRead(parseId(req.params.id));
  res.json({ status: 'ok', unread: await getUnreadCount() });
}));

router.post('/notifications/read-all', asyncHandler(async (_req, res) => {
  const updated = await markAllNotificationsRead();
  res.json({ status: 'ok', updated, unread: 0 });
}));

/** POST /api/notifications/generate — fuerza la generación de notificaciones periódicas. */
router.post('/notifications/generate', asyncHandler(async (_req, res) => {
  const created = await generatePeriodicNotifications();
  res.json({ status: 'ok', created });
}));

/** GET /api/stats?range=today|7d|30d|90d|all — estadísticas reales del dashboard. */
router.get('/stats', asyncHandler(async (req, res) => {
  const range = parseStatsRange(req.query.range);
  res.json(await getDashboardStats(range));
}));

/** POST /api/jobs/check-expiry — verifica disponibilidad de ofertas (vencimientos). */
router.post('/jobs/check-expiry', asyncHandler(async (req, res) => {
  const limit = Math.min(60, Math.max(1, Number(req.body?.limit || req.query.limit) || 25));
  const force = req.body?.force === true || req.query.force === '1';
  const summary = await runExpiryCheck({ limit, force });
  res.json({ status: 'ok', ...summary });
}));

/** GET /api/activity — actividad reciente real para el dashboard. */
router.get('/activity', asyncHandler(async (_req, res) => {
  const db = getDb();
  const [statusChanges, botRuns, recentJobs, notifications] = await Promise.all([
    db.all(
      `SELECT h.id, h.job_id, h.from_status, h.to_status, h.note, h.created_at, j.title, j.company
       FROM job_status_history h LEFT JOIN job_offers j ON j.id = h.job_id
       ORDER BY h.id DESC LIMIT 10`
    ),
    db.all('SELECT id, platform, started_at, finished_at, duration_ms, status, jobs_found, jobs_new, duplicates, discarded, errors, error_message FROM bot_runs ORDER BY id DESC LIMIT 8'),
    db.all(
      `SELECT id, title, company, platform, location, compatibility_score, published_at, created_at
       FROM job_offers WHERE COALESCE(is_duplicate, 0) = 0
       ORDER BY datetime(created_at) DESC LIMIT 8`
    ),
    db.all('SELECT id, type, title, message, priority, read, link, created_at FROM notifications ORDER BY id DESC LIMIT 8'),
  ]);
  res.json({ statusChanges, botRuns, recentJobs, notifications });
}));

/** GET /api/settings — respaldo local, portales disponibles y límites. */
router.get('/settings', asyncHandler(async (_req, res) => {
  const lastExpiry = await getAppSetting('last_expiry_check');
  res.json({
    backups: listBackups(),
    databaseFile: path.basename(getDbPath()),
    platforms: BOT_PLATFORMS.map((p) => ({ key: p.key, name: p.name, label: p.label, needsBrowser: p.needsBrowser })),
    omittedPortals: [
      { name: 'Laborum', reason: 'Su sitio bloquea el acceso automatizado (HTTP 403) y requiere navegación con controles anti-bot; se omitió para respetar sus condiciones de uso.' },
      { name: 'Bolsa Nacional de Empleo (BNE)', reason: 'Su búsqueda funciona como aplicación dinámica sin API pública documentada accesible de forma directa; se omitió para no publicar un bot incompleto.' },
    ],
    limits: { maxCvMb: 10, maxPagesPerBot: 10, maxBatchAi: 5 },
    expiry: { intervalHours: 6, lastCheck: safeJsonParse(lastExpiry, null) },
    aiProvider: getAIInfo().provider,
  });
}));

/** POST /api/backup — crea un respaldo local manual de SQLite. */
router.post('/backup', asyncHandler(async (_req, res) => {
  const backup = await createBackup('manual');
  if (!backup) throw new HttpError(500, 'No se pudo crear el respaldo.');
  res.json({ status: 'ok', fileName: path.basename(backup) });
}));

/** GET /api/events — Server-Sent Events para actividad en tiempo real (bots, ofertas, notificaciones). */
router.get('/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  res.write(`event: connected\ndata: ${JSON.stringify({ at: nowIso() })}\n\n`);

  const listener = (payload: any) => {
    try {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    } catch {
      // Conexión cerrada
    }
  };
  appEvents.on('event', listener);
  const heartbeat = setInterval(() => {
    try { res.write(`: ping ${Date.now()}\n\n`); } catch { /* ignorar */ }
  }, 25000);
  heartbeat.unref?.();

  req.on('close', () => {
    clearInterval(heartbeat);
    appEvents.off('event', listener);
  });
});

export default router;
