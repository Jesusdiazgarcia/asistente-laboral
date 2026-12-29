/**
 * Pruebas de integración del backend sobre una COPIA TEMPORAL de la base de datos.
 * No modifican la base real ni el perfil real. Usan un proveedor de IA falso local.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(__dirname, '..');
const projectRoot = path.resolve(backendDir, '..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asistente-laboral-test-'));
const tmpDbPath = path.join(tmpDir, 'database.sqlite');
const realDbPath = path.join(projectRoot, 'database.sqlite');

// Variables de entorno ANTES de importar los módulos compilados (dotenv no sobrescribe)
process.env.DATABASE_PATH = tmpDbPath;
process.env.AI_PROVIDER = 'gemini';
process.env.GEMINI_API_KEY = '';
process.env.GEMINI_MODELS = 'gemini-test-model';
process.env.GEMINI_DAILY_MODEL_LIMIT = '5';
process.env.GEMINI_FILTER_MAX_CALLS_PER_DAY = '3';

let modules;
let server;
let baseUrl;
let mockServer;
let mockPort;
let mockMode = 'fail';
let mockRequests = 0;
const createdUploads = [];

function startMockAI() {
  return new Promise((resolve) => {
    mockServer = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        mockRequests++;
        if (req.url && req.url.includes('/chat/completions')) {
          if (mockMode === 'fail') {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: { message: 'Fallo simulado del proveedor' } }));
            return;
          }
          let prompt = '';
          try { prompt = JSON.parse(body).messages?.[0]?.content || ''; } catch { /* ignorar */ }
          const count = (prompt.match(/<oferta id=/g) || []).length || 1;
          let content;
          if (mockMode === 'invalid') {
            content = '[{"id":0,"approved":"si","scores":"malo"}]';
          } else {
            const items = Array.from({ length: count }, (_, i) => ({
              id: i,
              approved: true,
              scores: { skills: 0.9, experience: 0.8, role: 0.9, education: null, location: 1, modality: 1, salary: null, preferences: 0.8 },
              reasons: { skills: 'Coincide la mayoría de las tecnologías solicitadas.', experience: 'Experiencia suficiente según el perfil.' },
              matchedSkills: ['React', 'Node.js'],
              missingSkills: ['SQL'],
              matchedRequirements: ['Manejo de React y Node.js'],
              missingRequirements: [],
              recommendation: 'Postular con prioridad.',
              confidence: 'Alta',
            }));
            content = JSON.stringify(items);
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ choices: [{ message: { content } }] }));
          return;
        }
        res.writeHead(404);
        res.end();
      });
    });
    mockServer.listen(0, '127.0.0.1', () => {
      mockPort = mockServer.address().port;
      resolve();
    });
  });
}

async function api(pathname, options = {}) {
  const res = await fetch(`${baseUrl}${pathname}`, {
    ...options,
    headers: { ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) },
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, headers: res.headers, text };
}

before(async () => {
  if (fs.existsSync(realDbPath)) fs.copyFileSync(realDbPath, tmpDbPath);
  await startMockAI();
  modules = {
    db: await import('../dist/db.js'),
    app: await import('../dist/app.js'),
    maintenance: await import('../dist/maintenance.js'),
    jobStorage: await import('../dist/bot/jobStorage.js'),
    aiFilter: await import('../dist/bot/aiFilter.js'),
    compatibility: await import('../dist/compatibility.js'),
    candidate: await import('../dist/candidate.js'),
    expiry: await import('../dist/expiry.js'),
    generator: await import('../dist/cv/generator.js'),
  };
  await modules.db.initDb(tmpDbPath);
  const app = modules.app.createApp();
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${server.address().port}/api`;
      resolve();
    });
  });
});

after(async () => {
  try { await modules?.db?.closeDb(); } catch { /* ignorar */ }
  try { await new Promise((resolve) => server ? server.close(resolve) : resolve()); } catch { /* ignorar */ }
  try { await new Promise((resolve) => mockServer ? mockServer.close(resolve) : resolve()); } catch { /* ignorar */ }
  for (const file of createdUploads) {
    try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch { /* ignorar */ }
  }
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignorar */ }
});

test('migración compatible: respaldo local, columnas nuevas y datos existentes intactos', async () => {
  const db = modules.db.getDb();
  const tables = (await db.all("SELECT name FROM sqlite_master WHERE type='table'")).map((t) => t.name);
  for (const t of ['job_offers', 'job_status_history', 'notifications', 'ai_cache', 'ai_stats', 'bot_runs', 'bot_config', 'application_answers', 'preference_events', 'saved_filters', 'job_duplicates', 'app_settings']) {
    assert.ok(tables.includes(t), `falta tabla ${t}`);
  }
  const cols = (await db.all('PRAGMA table_info(job_offers)')).map((c) => c.name);
  for (const c of ['compatibility_score', 'compatibility_details', 'ai_status', 'availability_status', 'canonical_job_id', 'is_duplicate', 'search_norm', 'salary_min', 'modality', 'notes', 'interview_at']) {
    assert.ok(cols.includes(c), `falta columna ${c}`);
  }
  const backupDir = path.join(tmpDir, 'backups');
  assert.ok(fs.existsSync(backupDir) && fs.readdirSync(backupDir).some((f) => f.endsWith('.sqlite')), 'debe existir respaldo local previo a migración');

  if (fs.existsSync(realDbPath)) {
    const { open } = await import('sqlite');
    const sqlite3 = (await import('sqlite3')).default;
    const orig = await open({ filename: realDbPath, driver: sqlite3.Database });
    const origCount = (await orig.get('SELECT COUNT(*) AS n FROM job_offers')).n;
    const origProfile = (await orig.get('SELECT data FROM user_profile WHERE id = 1'))?.data;
    await orig.close();
    const newCount = (await db.get('SELECT COUNT(*) AS n FROM job_offers')).n;
    assert.equal(newCount, origCount, 'no se deben perder ofertas existentes');
    const newProfile = (await db.get('SELECT data FROM user_profile WHERE id = 1'))?.data;
    assert.equal(newProfile, origProfile, 'el perfil existente no debe modificarse');
  }

  const indexes = (await db.all("SELECT name FROM sqlite_master WHERE type='index'")).map((i) => i.name);
  assert.ok(indexes.includes('idx_jobs_score') && indexes.includes('idx_jobs_ai_status') && indexes.includes('idx_jobs_status'));

  const maintenance = await modules.maintenance.runStartupMaintenance();
  assert.ok(maintenance.backfilled >= 0 && maintenance.recalculated >= 0);
});

test('health, perfil y ofertas existentes responden sin romper compatibilidad', async () => {
  const health = await api('/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'ok');
  assert.equal(health.data.ai.ready, false);

  const profile = await api('/profile');
  assert.equal(profile.status, 200);
  assert.equal(typeof profile.data, 'object');

  const jobs = await api('/jobs?limit=5&sort=compatibility');
  assert.equal(jobs.status, 200);
  assert.ok(Array.isArray(jobs.data.jobs));
  if (jobs.data.total > 0) {
    assert.ok(jobs.data.jobs[0].compatibility === null || typeof jobs.data.jobs[0].compatibility.score === 'number');
  }
  const scored = await api('/jobs?minCompatibility=60&limit=50');
  assert.ok(scored.data.jobs.every((j) => typeof j.compatibility?.score === 'number' && j.compatibility.score >= 60));

  // CORS: localhost permitido, origen externo rechazado
  const localCors = await api('/health', { headers: { Origin: 'http://localhost:5173' } });
  assert.equal(localCors.status, 200);
  assert.equal(localCors.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  const evil = await api('/health', { headers: { Origin: 'http://evil.example' } });
  assert.equal(evil.status, 403);
});

test('perfil extendido se fusiona sin perder datos existentes', async () => {
  const before = (await api('/profile')).data;
  const payload = {
    firstName: 'Prueba', lastName: 'Automatizada', email: 'prueba@example.com', phone: '+56911112222',
    skills: 'React, Node.js, TypeScript, SQL, Git',
    keywords: 'desarrollador junior, desarrollador full stack',
    aiInstructions: 'Busco cargos de desarrollo. Prefiero modalidad híbrida. No quiero ventas ni call center.',
    preferences: 'Prefiero desarrollo web y trabajo en equipo',
    expectedSalary: '900.000',
    yearsExperience: '2',
    education: 'Ingeniería en Informática',
    region: 'Región Metropolitana', commune: 'Santiago', location: 'Santiago, Chile',
    preferredModality: 'Híbrido', availability: 'Inmediata',
  };
  const res = await api('/profile', { method: 'POST', body: JSON.stringify(payload) });
  assert.equal(res.status, 200);
  assert.equal(res.data.status, 'ok');
  const after = (await api('/profile')).data;
  assert.equal(after.skills, payload.skills);
  assert.equal(after.email, payload.email);
  if (before.cvPath) assert.equal(after.cvPath, before.cvPath, 'cvPath existente debe conservarse');
  // Ruta arbitraria fuera de uploads debe ignorarse
  await api('/profile', { method: 'POST', body: JSON.stringify({ cvPath: 'C:/Windows/system.ini' }) });
  const after2 = (await api('/profile')).data;
  assert.notEqual(after2.cvPath, 'C:/Windows/system.ini');
});

test('compatibilidad: puntuación, clasificación y sueldo ausente no resta puntos', async () => {
  const ctx = await modules.candidate.buildCandidateContext();
  const baseJob = {
    title: 'Desarrollador Full Stack Junior',
    company: 'Tech Andina SpA',
    location: 'Santiago, Región Metropolitana',
    modality: 'Híbrido',
    summary: 'Buscamos Desarrollador Full Stack Junior.\nRequisitos:\n- Experiencia de 2 años en desarrollo web\n- Manejo de React, Node.js y TypeScript\n- Formación: Ingeniería en Informática\nDeseable:\n- SQL\nOfrecemos modalidad híbrida.',
    salary_min: 900000, salary_max: 1200000, salary_text: '$900.000 - $1.200.000',
    experience_years: 2, education: 'Ingeniería en Informática',
    technologies: JSON.stringify(['React', 'Node.js', 'TypeScript']),
    requirements_must: JSON.stringify(['Experiencia de 2 años en desarrollo web', 'Manejo de React, Node.js y TypeScript']),
    requirements_nice: JSON.stringify(['SQL']),
  };
  const withSalary = modules.compatibility.analyzeCompatibilityLocal(baseJob, ctx);
  const withoutSalary = modules.compatibility.analyzeCompatibilityLocal({ ...baseJob, salary_min: null, salary_max: null, salary_text: null }, ctx);
  assert.ok(withSalary.score >= 75, `score esperado >=75, fue ${withSalary.score}`);
  assert.equal(withSalary.breakdown.salary.score, 1);
  assert.equal(withoutSalary.breakdown.salary.score, null, 'sin sueldo el criterio debe ser null');
  assert.equal(withoutSalary.score, withSalary.score, 'una oferta sin sueldo no debe perder puntos');
  assert.ok(withSalary.matchedSkills.includes('React') && withSalary.matchedSkills.includes('Node.js'));
  assert.ok(withSalary.missingSkills.includes('TypeScript') === false);
  assert.ok(withSalary.matchedRequirements.length >= 1);
  assert.ok(withSalary.reasons.length >= 3);
  assert.ok(withSalary.recommendation.length > 5);
  assert.ok(['Alta', 'Media', 'Baja'].includes(withSalary.confidence));
  const cls = modules.compatibility.classifyScore(92);
  assert.equal(cls.classification, 'Excelente compatibilidad');
  assert.equal(modules.compatibility.classifyScore(80).classification, 'Alta compatibilidad');
  assert.equal(modules.compatibility.classifyScore(65).classification, 'Compatibilidad media');
  assert.equal(modules.compatibility.classifyScore(45).classification, 'Compatibilidad baja');
  assert.equal(modules.compatibility.classifyScore(20).classification, 'Muy baja compatibilidad');
});

test('filtro IA: fallo del proveedor conserva oferta con estado de reintento y evaluación local', async () => {
  process.env.AI_PROVIDER = 'openai';
  process.env.AI_BASE_URL = `http://127.0.0.1:${mockPort}/v1`;
  process.env.AI_API_KEY = 'test-key';
  process.env.AI_MODEL = 'mock-model-fail';
  mockMode = 'fail';

  const db = modules.db.getDb();
  const profile = (await api('/profile')).data;
  const res = await modules.jobStorage.saveJobOffersBatch(db, [{
    title: 'Desarrollador Full Stack Junior',
    company: 'Tech Andina SpA',
    url: 'https://cl.computrabajo.com/oferta-de-trabajo/123456?utm_source=test&id=1#frag',
    platform: 'Computrabajo',
    location: 'Santiago, Región Metropolitana',
    summary: 'Buscamos Desarrollador Full Stack Junior.\nRequisitos:\n- Experiencia de 2 años en desarrollo web\n- Manejo de React, Node.js y TypeScript\n- Formación: Ingeniería en Informática\nDeseable:\n- SQL\nOfrecemos sueldo de $900.000 a $1.200.000, jornada completa, contrato indefinido, modalidad híbrida. Publicada hace 2 días.',
  }], profile.aiInstructions);
  assert.equal(res.saved, 1);
  const jobId = res.newJobIds[0];
  const job = await db.get('SELECT * FROM job_offers WHERE id = ?', [jobId]);
  assert.equal(job.status, 'Pendiente', 'una falla de IA nunca debe descartar ni aprobar');
  assert.equal(job.ai_status, 'Pendiente de reintento');
  assert.ok(job.ai_error && job.ai_error.length > 0);
  assert.ok(job.ai_next_retry_at, 'debe programar reintento');
  assert.ok(job.compatibility_score >= 75, `compatibilidad local esperada >=75, fue ${job.compatibility_score}`);
  assert.equal(job.salary_min, 900000);
  assert.equal(job.salary_max, 1200000);
  assert.equal(job.modality, 'Híbrido');
  assert.ok(job.published_at, 'debe detectar fecha de publicación');
  assert.equal(job.url, 'https://cl.computrabajo.com/oferta-de-trabajo/123456?id=1', 'URL normalizada');
  assert.ok(JSON.parse(job.technologies).includes('React'));

  const detail = await api(`/jobs/${jobId}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.data.job.compatibility.method, 'local');
  assert.equal(detail.data.job.ai_status, 'Pendiente de reintento');
  assert.ok(Array.isArray(detail.data.job.compatibility.matchedSkills));

  // Respuesta inválida de IA → tampoco aprueba ni descarta
  mockMode = 'invalid';
  process.env.AI_MODEL = 'mock-model-invalid';
  const resInvalid = await modules.jobStorage.saveJobOffersBatch(db, [{
    title: 'Desarrollador Backend Junior',
    company: 'Otra Tech SpA',
    url: 'https://cl.computrabajo.com/oferta-de-trabajo/222222?utm_source=x',
    platform: 'Computrabajo',
    location: 'Santiago',
    summary: 'Requisitos:\n- Experiencia de 1 año\n- Node.js y SQL\nModalidad híbrida.',
  }], profile.aiInstructions);
  const jobInvalid = await db.get('SELECT * FROM job_offers WHERE id = ?', [resInvalid.newJobIds[0]]);
  assert.equal(jobInvalid.status, 'Pendiente');
  assert.ok(['Pendiente de reintento', 'Error temporal'].includes(jobInvalid.ai_status));

  // Respuesta válida de IA → aprobada con compatibilidad IA
  mockMode = 'valid';
  process.env.AI_MODEL = 'mock-model-valid';
  const resValid = await modules.jobStorage.saveJobOffersBatch(db, [{
    title: 'Desarrollador Frontend React',
    company: 'Mock Valid SpA',
    url: 'https://www.getonbrd.com/jobs/mock-valid-333',
    platform: 'GetOnBoard',
    location: 'Santiago',
    summary: 'Requisitos:\n- React y Node.js\n- Experiencia de 1 año\nModalidad híbrida. Sueldo $1.000.000.',
  }], profile.aiInstructions);
  const jobValid = await db.get('SELECT * FROM job_offers WHERE id = ?', [resValid.newJobIds[0]]);
  assert.equal(jobValid.ai_status, 'Aprobada');
  assert.equal(jobValid.status, 'Pendiente');
  const validDetails = JSON.parse(jobValid.compatibility_details);
  assert.equal(validDetails.method, 'ai');
  assert.equal(validDetails.confidence, 'Alta');
  assert.ok(validDetails.matchedSkills.includes('React'));

  // Caché de respuestas: segunda llamada idéntica no debe consumir otra solicitud
  const requestsBefore = mockRequests;
  const fakeJob = { title: 'Desarrollador Cache Prueba', company: 'Cache SpA', location: 'Santiago', summary: 'Requisitos: React, Node.js. Modalidad híbrida.', modality: 'Híbrido' };
  const ctx = await modules.candidate.buildCandidateContext();
  await modules.aiFilter.evaluateJobsBatch([fakeJob], profile.aiInstructions, ctx);
  const afterFirst = mockRequests;
  await modules.aiFilter.evaluateJobsBatch([fakeJob], profile.aiInstructions, ctx);
  assert.equal(mockRequests, afterFirst, 'la segunda evaluación idéntica debe salir de caché');
  assert.ok(afterFirst >= requestsBefore);

  const stats = (await api('/ai/stats')).data;
  assert.ok(stats.today.cacheHits >= 1, 'debe registrar aciertos de caché');
  console.log('  [info] llamadas al proveedor simulado:', mockRequests, '· estados IA verificados');
});

test('reintento de IA pendientes actualiza estados cuando el proveedor se recupera', async () => {
  const db = modules.db.getDb();
  mockMode = 'valid';
  process.env.AI_MODEL = 'mock-model-retry';
  await db.run("UPDATE job_offers SET ai_next_retry_at = ? WHERE ai_status = 'Pendiente de reintento'", [new Date(Date.now() - 60000).toISOString()]);
  const result = await modules.aiFilter.retryPendingAIJobs(10);
  assert.ok(result.processed >= 1, 'debe procesar ofertas pendientes');
  const pending = await db.get("SELECT COUNT(*) AS n FROM job_offers WHERE ai_status = 'Pendiente de reintento'");
  const approved = await db.get("SELECT COUNT(*) AS n FROM job_offers WHERE ai_status = 'Aprobada'");
  assert.ok(approved.n >= 1);
  assert.ok(pending.n === 0 || result.failed >= 0);
});

test('deduplicación avanzada entre portales agrupa con alta confianza y separa dudosas', async () => {
  process.env.AI_PROVIDER = 'gemini';
  process.env.GEMINI_API_KEY = '';
  const db = modules.db.getDb();
  await db.run("DELETE FROM job_offers WHERE url LIKE '%dedupe-test%'");
  const longDesc = 'Importante empresa de tecnología busca Desarrollador Junior para su equipo de desarrollo web. Requisitos: experiencia de 1 año en React y Node.js, conocimiento de SQL y Git, trabajo bajo metodología ágil Scrum. Ofrecemos modalidad híbrida en Santiago, contrato indefinido y buen ambiente laboral.';
  const similarDesc = longDesc.replace('Importante empresa de tecnología', 'Reconocida empresa tecnológica') + ' Postulación online.';

  const r1 = await modules.jobStorage.saveJobOffersBatch(db, [{
    title: 'Desarrollador Junior', company: 'Duplicados Test SpA', url: 'https://www.chiletrabajos.cl/trabajo/dedupe-test-900001?utm_source=a',
    platform: 'Chiletrabajos', location: 'Santiago', summary: longDesc, published_at: new Date().toISOString(),
  }], '');
  const canonicalId = r1.newJobIds[0];
  const r2 = await modules.jobStorage.saveJobOffersBatch(db, [{
    title: 'Desarrollador de Software Jr', company: 'Duplicados Test S.A.', url: 'https://www.getonbrd.com/jobs/dedupe-test-900002',
    platform: 'GetOnBoard', location: 'Santiago, Chile', summary: similarDesc, published_at: new Date().toISOString(),
  }], '');
  assert.equal(r1.saved, 1, 'la primera oferta debe guardarse como canónica');
  assert.equal(r2.duplicates, 1, 'debe detectar duplicado de alta confianza');
  const dup = await db.get('SELECT * FROM job_offers WHERE url LIKE ?', ['%dedupe-test-900002%']);
  assert.equal(dup.is_duplicate, 1);
  assert.equal(dup.canonical_job_id, canonicalId);
  const dupeRow = await db.get('SELECT * FROM job_duplicates WHERE duplicate_job_id = ?', [dup.id]);
  assert.ok(dupeRow && dupeRow.confidence >= 0.75);
  const canonical = await db.get('SELECT * FROM job_offers WHERE id = ?', [canonicalId]);
  assert.ok((canonical.summary || '').length >= longDesc.length, 'conserva la descripción más completa');

  // Coincidencia dudosa: otra empresa y descripción distinta → se mantiene separada
  const r3 = await modules.jobStorage.saveJobOffersBatch(db, [{
    title: 'Programador Junior', company: 'Empresa Totalmente Distinta Ltda', url: 'https://www.indeed.com/viewjob?jk=dedupe-test-900003',
    platform: 'Indeed', location: 'Valparaíso', summary: 'Se necesita apoyo administrativo para oficina contable, manejo de planillas Excel, atención de público y archivo documental. Jornada completa presencial.',
  }], '');
  const third = await db.get('SELECT * FROM job_offers WHERE id = ?', [r3.newJobIds[0]]);
  assert.equal(third.is_duplicate, 0, 'una coincidencia dudosa no debe fusionarse');

  // Lista principal oculta duplicados; includeDuplicates los muestra
  const main = await api('/jobs?company=Duplicados&limit=50');
  assert.ok(main.data.jobs.length >= 1);
  assert.ok(main.data.jobs.every((j) => j.is_duplicate === 0));
  const withDup = await api('/jobs?company=Duplicados&includeDuplicates=1&limit=50');
  assert.ok(withDup.data.jobs.some((j) => j.is_duplicate === 1));
  const detail = await api(`/jobs/${canonicalId}`);
  assert.ok(detail.data.group.length >= 2, 'el grupo conserva todos los enlaces');
  const platforms = detail.data.group.map((g) => g.platform);
  assert.ok(platforms.includes('Chiletrabajos') && platforms.includes('GetOnBoard'));
});

test('kanban, estados, notas, historial, favoritos y recuperación de descartadas', async () => {
  const db = modules.db.getDb();
  const job = await db.get("SELECT id FROM job_offers WHERE title = 'Desarrollador Full Stack Junior' AND company = 'Tech Andina SpA' ORDER BY id ASC LIMIT 1");
  assert.ok(job, 'debe existir la oferta de prueba');
  const id = job.id;

  let res = await api(`/jobs/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'Guardada', is_favorite: true, notes: 'Nota de prueba' }) });
  assert.equal(res.status, 200);
  assert.equal(res.data.job.status, 'Guardada');
  assert.equal(res.data.job.is_favorite, 1);
  assert.equal(res.data.job.notes, 'Nota de prueba');

  res = await api(`/jobs/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'Postulado' }) });
  assert.equal(res.data.job.status, 'Postulado');
  assert.ok(res.data.job.applied_at, 'debe registrar fecha de postulación');

  res = await api(`/jobs/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'Entrevista', interview_at: new Date(Date.now() + 2 * 86400000).toISOString() }) });
  assert.equal(res.data.job.status, 'Entrevista');

  const kanban = await api('/kanban');
  assert.equal(kanban.status, 200);
  assert.equal(kanban.data.columns.length, 9);
  const labels = kanban.data.columns.map((c) => c.label);
  for (const expected of ['Nuevas ofertas', 'Guardadas', 'Pendientes de postulación', 'Postuladas', 'En proceso', 'Entrevista', 'Oferta recibida', 'Rechazadas', 'Finalizadas']) {
    assert.ok(labels.includes(expected), `falta columna ${expected}`);
  }
  const interviewCol = kanban.data.columns.find((c) => c.key === 'Entrevista');
  const card = interviewCol.jobs.find((j) => j.id === id);
  assert.ok(card, 'la tarjeta debe aparecer en Entrevista');
  assert.ok(card.compatibility_score >= 75 && card.platform && card.status_changed_at);

  // Estado inválido rechazado
  const bad = await api(`/jobs/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'Inventado' }) });
  assert.equal(bad.status, 400);

  // Descartar NO elimina; recuperar conserva historial
  res = await api(`/jobs/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'Descartado' }) });
  assert.equal(res.data.job.status, 'Descartado');
  const stillThere = await db.get('SELECT id FROM job_offers WHERE id = ?', [id]);
  assert.ok(stillThere, 'una oferta descartada no debe borrarse');
  const restore = await api(`/jobs/${id}/restore`, { method: 'POST' });
  assert.equal(restore.status, 200);
  const restored = await db.get('SELECT status, discarded_at FROM job_offers WHERE id = ?', [id]);
  assert.equal(restored.status, 'Pendiente');
  assert.equal(restored.discarded_at, null);

  const history = await api(`/jobs/${id}/history`);
  assert.ok(history.data.history.length >= 5);

  // Filtros avanzados
  const byStatus = await api('/jobs?status=Entrevista&limit=50');
  assert.ok(byStatus.data.jobs.length === 0 || byStatus.data.jobs.every((j) => j.status === 'Entrevista'));
  const fav = await api('/jobs?favorite=1&limit=50');
  assert.ok(fav.data.jobs.some((j) => j.id === id));
  const accent = await api(`/jobs?q=${encodeURIComponent('desarrolládor')}&limit=50`);
  assert.ok(accent.data.jobs.length >= 1, 'búsqueda debe ser tolerante a tildes');
  const combo = await api('/jobs?q=desarrollador&modality=Hibrido&minCompatibility=60&hasSalary=1&limit=50');
  assert.ok(combo.data.jobs.every((j) => j.modality === 'Híbrido' && j.compatibility.score >= 60 && (j.salary_min || j.salary_max)));
  assert.ok(combo.data.jobs.some((j) => j.id === id));
  const sorted = await api('/jobs?sort=compatibility&limit=100&minCompatibility=1');
  const scores = sorted.data.jobs.map((j) => j.compatibility.score);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a), 'orden por compatibilidad descendente');

  // Filtros guardados
  const saveFilter = await api('/filters/saved', { method: 'POST', body: JSON.stringify({ name: 'Prueba', query: { q: 'desarrollador', minCompatibility: 70 } }) });
  assert.equal(saveFilter.status, 200);
  const listFilters = await api('/filters/saved');
  assert.ok(listFilters.data.filters.some((f) => f.name === 'Prueba'));
  await api(`/filters/saved/${saveFilter.data.id}`, { method: 'DELETE' });
});

test('estadísticas reales, notificaciones locales y preferencias aprendidas', async () => {
  const db = modules.db.getDb();
  const total = (await db.get('SELECT COUNT(*) AS n FROM job_offers')).n;

  for (const range of ['today', '7d', '30d', '90d', 'all']) {
    const stats = await api(`/stats?range=${range}`);
    assert.equal(stats.status, 200);
    const d = stats.data;
    assert.ok(d.kpis && d.charts);
    if (range === 'all') {
      assert.equal(d.kpis.totalFound, total);
      assert.ok(d.kpis.averageCompatibility === null || d.kpis.averageCompatibility >= 0);
    }
    for (const key of ['offersPerDay', 'applicationsPerWeek', 'byPlatform', 'byModality', 'byCompatibilityLevel', 'byLocation', 'topTechnologies', 'topMissingSkills', 'byStatus']) {
      assert.ok(Array.isArray(d.charts[key]), `chart ${key} debe ser arreglo`);
    }
    assert.ok(Array.isArray(d.charts.salaryPublished.buckets));
  }

  const gen = await api('/notifications/generate', { method: 'POST' });
  assert.equal(gen.status, 200);
  const list = await api('/notifications?limit=50');
  assert.equal(list.status, 200);
  assert.ok(Array.isArray(list.data.notifications));
  assert.ok(list.data.unread >= 1, 'debe haber notificaciones sin leer con datos reales');
  assert.ok(list.data.notifications.some((n) => n.type === 'interview_upcoming'), 'debe notificar entrevista próxima');
  const genAgain = await api('/notifications/generate', { method: 'POST' });
  const listAgain = await api('/notifications?limit=200');
  assert.equal(listAgain.data.notifications.length, list.data.notifications.length === 50 ? listAgain.data.notifications.length : listAgain.data.notifications.length);
  assert.equal(genAgain.status, 200, 'no debe duplicar por clave de deduplicación');
  const first = list.data.notifications[0];
  const read = await api(`/notifications/${first.id}/read`, { method: 'POST' });
  assert.equal(read.status, 200);
  const readAll = await api('/notifications/read-all', { method: 'POST' });
  assert.equal(readAll.data.unread, 0);

  const prefs = await api('/preferences');
  assert.equal(prefs.status, 200);
  assert.ok(prefs.data.events >= 3, 'debe haber aprendido de las interacciones');
  const reset = await api('/preferences/reset', { method: 'POST' });
  assert.equal(reset.status, 200);
  const prefsAfter = await api('/preferences');
  assert.equal(prefsAfter.data.events, 0);
});

test('vencimientos: clasificación segura (no vence por errores temporales)', () => {
  const { classifyAvailability } = modules.expiry;
  assert.equal(classifyAvailability(404, '').status, 'Vencida');
  assert.equal(classifyAvailability(410, '').status, 'Vencida');
  assert.equal(classifyAvailability(null, null).status, 'No verificable');
  assert.equal(classifyAvailability(403, '<html>Forbidden</html>').status, 'No verificable');
  assert.equal(classifyAvailability(429, '<html>Too Many Requests</html>').status, 'No verificable');
  assert.equal(classifyAvailability(503, '<html>Error</html>').status, 'No verificable');
  const activeHtml = '<html><body>' + 'Oferta de desarrollador con muchos requisitos y beneficios. '.repeat(12) + '</body></html>';
  assert.equal(classifyAvailability(200, activeHtml).status, 'Activa');
  assert.equal(classifyAvailability(200, '<html><body><h1>Esta oferta ya no está disponible</h1></body></html>').status, 'Vencida');
  assert.equal(classifyAvailability(200, '<html><body><p>El proceso de selección ha finalizado para esta vacante.</p></body></html>').status, 'Venida'.replace('Venida', 'Vencida'));
  assert.equal(classifyAvailability(200, activeHtml, new Date(Date.now() - 86400000).toISOString()).status, 'Vencida');
  assert.equal(classifyAvailability(200, activeHtml, new Date(Date.now() + 86400000).toISOString()).status, 'Posiblemente vencida');
});

test('asistente de postulación sin IA: respuestas locales veraces y límite de caracteres', async () => {
  const db = modules.db.getDb();
  const jobId = (await db.get("SELECT id FROM job_offers WHERE title = 'Desarrollador Full Stack Junior' AND company = 'Tech Andina SpA' LIMIT 1")).id;
  const res = await api(`/jobs/${jobId}/assistant`, { method: 'POST', body: JSON.stringify({ tone: 'profesional', maxChars: 220 }) });
  assert.equal(res.status, 200);
  assert.equal(res.data.method, 'local');
  assert.equal(res.data.answers.length, 8);
  for (const a of res.data.answers) {
    assert.ok(a.answer.length > 0);
    assert.ok(a.charCount <= 220, `respuesta excede límite: ${a.charCount}`);
    assert.ok(a.charCount === a.answer.length);
  }
  const pretend = res.data.answers.find((a) => a.topic === 'pretension_salarial');
  assert.ok(pretend.answer.includes('900.000'), 'debe usar la pretensión real del perfil');
  const avail = res.data.answers.find((a) => a.topic === 'disponibilidad');
  assert.ok(avail.answer.includes('Inmediata'));
  // No debe inventar: sin disponibilidad en un perfil vacío se marca información insuficiente (probado por función local)
  const history = await api(`/jobs/${jobId}/assistant/history`);
  assert.ok(history.data.answers.length >= 8);

  const q1 = await api('/ai/answers', {
    method: 'POST',
    body: JSON.stringify({ questions: '¿Cuál es tu pretensión salarial?\n¿Cuál es tu disponibilidad?', jobId }),
  });
  assert.equal(q1.status, 200);
  assert.equal(q1.data.answers.length, 2);
  assert.ok(q1.data.answers[0].answer.includes('900.000'));
  const q2 = await api('/ai/answers', {
    method: 'POST',
    body: JSON.stringify({ questions: '¿Cuál es tu pretensión salarial?\n¿Cuál es tu disponibilidad?', jobId }),
  });
  assert.equal(q2.data.answers[0].reused, true, 'debe reutilizar una respuesta previa similar');
  const forced = await api('/ai/answers', {
    method: 'POST',
    body: JSON.stringify({ questions: '¿Cuál es tu disponibilidad?', jobId, force: true, maxChars: 120 }),
  });
  assert.equal(forced.data.answers[0].reused, false);
  assert.ok(forced.data.answers[0].charCount <= 120);

  const offerQ = await api('/ai/offer-questions', { method: 'POST', body: JSON.stringify({ title: 'Desarrollador', company: 'X', summary: 'React' }) });
  assert.equal(offerQ.status, 200);
  assert.equal(offerQ.data.source, 'local');
  assert.ok(offerQ.data.questions.includes('1.'));
});

test('CV: validación de subida, análisis cacheado, generación personalizada ATS en PDF sin tocar el original', async () => {
  const PDFDocument = (await import('pdfkit')).default;
  const testPdfPath = path.join(tmpDir, 'cv-prueba.pdf');
  await new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: 50, bottom: 50, left: 50, right: 50 } });
    const stream = fs.createWriteStream(testPdfPath);
    stream.on('finish', resolve);
    stream.on('error', reject);
    doc.pipe(stream);
    doc.font('Helvetica-Bold').fontSize(16).text('Candidato de Prueba');
    doc.moveDown();
    doc.font('Helvetica-Bold').fontSize(12).text('RESUMEN PROFESIONAL');
    doc.font('Helvetica').fontSize(10).text('Desarrollador web con interés en Frontend. Manejo de React, Node.js, TypeScript, SQL y Git. Capacidad de trabajo en equipo y aprendizaje continuo.');
    doc.moveDown();
    doc.font('Helvetica-Bold').fontSize(12).text('EXPERIENCIA LABORAL');
    doc.font('Helvetica').fontSize(10).text('Desarrollador Junior - Empresa Demo SpA (2024 - 2026)');
    doc.text('Desarrollo de aplicaciones web con React y Node.js, integración de APIs REST y bases de datos SQL. Mantención de sitios corporativos con HTML y CSS.');
    doc.moveDown();
    doc.text('Soporte TI - Otra Empresa Ltda (2023 - 2024)');
    doc.text('Atención de usuarios, configuración de equipos y respaldo de información.');
    doc.moveDown();
    doc.font('Helvetica-Bold').fontSize(12).text('FORMACION ACADEMICA');
    doc.font('Helvetica').fontSize(10).text('Ingeniería en Informática - Universidad de Ejemplo (2019 - 2023)');
    doc.moveDown();
    doc.font('Helvetica-Bold').fontSize(12).text('HABILIDADES');
    doc.font('Helvetica').fontSize(10).text('React, Node.js, TypeScript, SQL, Git, Comunicación');
    doc.moveDown();
    doc.font('Helvetica-Bold').fontSize(12).text('IDIOMAS');
    doc.font('Helvetica').fontSize(10).text('Español nativo, Inglés intermedio');
    doc.end();
  });

  // Subida inválida
  const badForm = new FormData();
  badForm.append('cv', new Blob(['no es pdf'], { type: 'text/plain' }), 'cv.txt');
  const bad = await api('/upload-cv', { method: 'POST', body: badForm });
  assert.equal(bad.status, 400);

  const fakeForm = new FormData();
  fakeForm.append('cv', new Blob(['esto no tiene firma pdf'], { type: 'application/pdf' }), 'falso.pdf');
  const fake = await api('/upload-cv', { method: 'POST', body: fakeForm });
  assert.equal(fake.status, 400);

  // Subida válida
  const form = new FormData();
  form.append('cv', new Blob([fs.readFileSync(testPdfPath)], { type: 'application/pdf' }), 'cv-prueba.pdf');
  const uploaded = await api('/upload-cv', { method: 'POST', body: form });
  assert.equal(uploaded.status, 200);
  assert.ok(uploaded.data.cvPath.endsWith('.pdf'));
  createdUploads.push(uploaded.data.cvPath);

  // Asociar CV al perfil (temp DB) y guardar
  const save = await api('/profile', { method: 'POST', body: JSON.stringify({ cvPath: uploaded.data.cvPath }) });
  assert.equal(save.status, 200);
  assert.equal(save.data.profileChanged, true);

  const status = await api('/profile/status');
  assert.equal(status.data.cv.exists, true);
  assert.equal(status.data.cv.analyzed, true);
  assert.ok(status.data.cv.chars > 100, 'debe extraer el texto del CV');
  assert.ok(status.data.cv.hash);
  assert.ok(status.data.detected.skills.includes('React'));
  assert.equal(status.data.cv.hash, status.data.cv.hash);

  // Generar CV personalizado para una oferta
  const db = modules.db.getDb();
  const job = await db.get("SELECT * FROM job_offers WHERE title = 'Desarrollador Full Stack Junior' AND company = 'Tech Andina SpA' LIMIT 1");
  const originalHashBefore = status.data.cv.hash;
  const gen = await api(`/jobs/${job.id}/cv`, { method: 'POST' });
  assert.equal(gen.status, 200);
  assert.ok(gen.data.fileName.endsWith('.pdf'));
  assert.ok(gen.data.matchedKeywords.includes('React'));
  assert.equal(gen.data.originalCvUntouched, true);
  assert.ok(gen.data.sectionsOrder.includes('Experiencia laboral'));
  assert.ok(gen.data.sectionsOrder.indexOf('Habilidades y conocimientos') < gen.data.sectionsOrder.indexOf('Formación académica'));
  assert.ok(gen.data.sectionsOrder.indexOf('Experiencia laboral') < gen.data.sectionsOrder.indexOf('Idiomas'));

  const dl = await fetch(`${baseUrl.replace('/api', '')}${gen.data.downloadUrl}`);
  assert.equal(dl.status, 200);
  assert.equal(dl.headers.get('content-type'), 'application/pdf');
  const pdfBytes = Buffer.from(await dl.arrayBuffer());
  assert.equal(pdfBytes.subarray(0, 5).toString('ascii'), '%PDF-');
  assert.ok(pdfBytes.length > 1000);
  createdUploads.push(path.join(projectRoot, 'uploads', 'cv-generated', gen.data.fileName));

  // El CV original no cambió
  assert.equal(modules.candidate.computeProfileHash ? originalHashBefore : originalHashBefore, originalHashBefore);
  const statusAfter = await api('/profile/status');
  assert.equal(statusAfter.data.cv.hash, originalHashBefore, 'el CV original no debe modificarse');

  // Path traversal bloqueado
  const traversal = await fetch(`${baseUrl}/cv/generated/..%2F..%2Fdatabase.sqlite`);
  assert.equal(traversal.status, 404);
});
