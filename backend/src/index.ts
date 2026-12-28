import express from 'express';
import cors from 'cors';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { initDb, getDb } from './db';
import { runComputrabajoBot } from './bot/computrabajo';
import { runIndeedBot } from './bot/indeed';
import { runTrabajandoBot } from './bot/trabajando';
import { getAllBotStatuses } from './bot/botStatus';
import { isBotRunning } from './bot/botRunner';
import { isGeminiConfigured, generateApplicationAnswers, generateOfferQuestions } from './ai/jobAssistant';
import { getGeminiUsageInfo, isGeminiQuotaExhausted } from './ai/geminiUsage';
import { getActiveProvider, getAIInfo } from './ai/provider';
import cron from 'node-cron';

const app = express();
const port = 3000;
const ONE_HOUR_MS = 60 * 60 * 1000;

// Configuración de middlewares
app.use(cors()); // Permite peticiones desde otros dominios (el frontend en Vite)
app.use(express.json()); // Parsea los cuerpos de las peticiones en formato JSON
// Sirve de manera estática los archivos subidos para poder acceder al CV desde el navegador
app.use('/uploads', express.static(path.join(__dirname, '../../uploads')));

// Configuración de almacenamiento local para los CV subidos
const uploadDir = path.join(__dirname, '../../uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// Configura Multer para definir dónde y cómo se guardarán los archivos
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    // Genera un nombre de archivo único utilizando la fecha actual
    cb(null, 'cv-' + Date.now() + path.extname(file.originalname));
  }
});
const upload = multer({ storage });

/**
 * Programa la eliminación de una oferta de trabajo que ha sido descartada.
 * Se eliminará permanentemente de la base de datos una vez transcurrida 1 hora.
 * 
 * @param {number} jobId ID de la oferta de trabajo.
 * @param {string | null} discardedAt Fecha ISO en la que se descartó la oferta.
 */
function scheduleDiscardDeletion(jobId: number, discardedAt: string | null) {
  if (!discardedAt) {
    return;
  }

  const discardedDate = new Date(discardedAt).getTime();
  const delay = Math.max(0, ONE_HOUR_MS - (Date.now() - discardedDate));

  setTimeout(async () => {
    try {
      const db = getDb();
      const result = await db.run('DELETE FROM job_offers WHERE id = ? AND status = ?', [jobId, 'Descartado']);
      if (result.changes && result.changes > 0) {
        console.log(`Deleted discarded job ${jobId}`);
      }
    } catch (err) {
      console.error(`Failed to delete discarded job ${jobId}`, err);
    }
  }, delay);
}

/**
 * Restaura los temporizadores de eliminación para las ofertas descartadas si el servidor
 * se reinicia antes de que haya transcurrido la hora.
 */
async function restoreDiscardedJobsCleanup() {
  try {
    const db = getDb();
    const rows = await db.all('SELECT id, discarded_at FROM job_offers WHERE status = ? AND discarded_at IS NOT NULL', ['Descartado']);
    rows.forEach((row: any) => {
      scheduleDiscardDeletion(row.id, row.discarded_at);
    });
  } catch (err) {
    console.error('Failed to restore discarded job cleanup', err);
  }
}

// Ruta de health check (sirve para verificar que la API está viva)
// Además informa si la IA está configurada y el estado de la cuota diaria de Gemini,
// para que el frontend pueda advertir al usuario antes de agotarla.
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    geminiConfigured: isGeminiConfigured(),
    ai: getAIInfo(),
    aiQuota: getGeminiUsageInfo(),
  });
});

/**
 * Devuelve el estado actual de cada bot (idle, running, done, error).
 * El frontend lo consumirá con polling cada pocos segundos para mostrar el indicador visual.
 */
app.get('/api/bot-status', async (req, res) => {
  try {
    const statuses = await getAllBotStatuses();
    res.json(statuses);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Endpoint para subir el currículum. 
 * Utiliza Multer. Espera recibir un form-data con un campo llamado `cv`.
 */
app.post('/api/upload-cv', upload.single('cv'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No se subió ningún archivo' });
  }
  // Devolver la ruta relativa o absoluta que se guardará en el perfil
  res.json({ cvPath: path.resolve(req.file.path) });
});

/**
 * Endpoint que devuelve las ofertas de trabajo paginadas.
 * Adicionalmente, se encarga de purgar en la DB las ofertas descartadas que expiraron.
 */
app.get('/api/jobs', async (req, res) => {
  try {
    const db = getDb();
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const offset = (page - 1) * limit;

    // Purga de ofertas expiradas (Descartado hace más de 1 hora)
    await db.run("DELETE FROM job_offers WHERE status = 'Descartado' AND discarded_at IS NOT NULL AND datetime(discarded_at, '+1 hour') <= datetime('now')");

    // Extrae paginación
    const countRow = await db.get('SELECT COUNT(*) as total FROM job_offers');
    const total = countRow?.total || 0;
    const rows = await db.all('SELECT * FROM job_offers ORDER BY created_at DESC LIMIT ? OFFSET ?', [limit, offset]);
    
    res.json({ jobs: rows, total, page, totalPages: Math.ceil(total / limit) });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Endpoint para actualizar el estado de una oferta (Pendiente, Postulado, Descartado).
 * Si cambia a Descartado, programa su eliminación automática.
 */
app.put('/api/jobs/:id', async (req, res) => {
  try {
    const db = getDb();
    const { status } = req.body;
    const jobId = Number(req.params.id);
    const discardedAt = status === 'Descartado' ? new Date().toISOString() : null;

    await db.run('UPDATE job_offers SET status = ?, discarded_at = ? WHERE id = ?', [status, discardedAt, jobId]);

    if (status === 'Descartado') {
      scheduleDiscardDeletion(jobId, discardedAt);
    }

    res.json({ status: 'ok' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// --- Endpoints de disparo de Bots --- //

/**
 * Inicia el bot de Computrabajo en segundo plano.
 * Si ya hay una corrida en curso, responde 409 para evitar duplicados.
 */
app.post('/api/bot/computrabajo', async (req, res) => {
  if (isBotRunning('Computrabajo')) {
    return res.status(409).json({ error: 'El bot de Computrabajo ya está en ejecución.' });
  }
  try {
    runComputrabajoBot().catch(console.error);
    res.json({ status: 'started' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Inicia el bot de Indeed en segundo plano.
 * Si ya hay una corrida en curso, responde 409 para evitar duplicados.
 */
app.post('/api/bot/indeed', async (req, res) => {
  if (isBotRunning('Indeed')) {
    return res.status(409).json({ error: 'El bot de Indeed ya está en ejecución.' });
  }
  try {
    runIndeedBot().catch(console.error);
    res.json({ status: 'started' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Inicia el bot de Trabajando en segundo plano.
 * Si ya hay una corrida en curso, responde 409 para evitar duplicados.
 */
app.post('/api/bot/trabajando', async (req, res) => {
  if (isBotRunning('Trabajando')) {
    return res.status(409).json({ error: 'El bot de Trabajando ya está en ejecución.' });
  }
  try {
    runTrabajandoBot().catch(console.error);
    res.json({ status: 'started' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// --- Endpoints del Asistente IA de Postulación --- //

/**
 * Genera respuestas personalizadas a las preguntas de un formulario de postulación
 * usando Gemini y el perfil del usuario.
 * Si el cliente no envía el perfil, se carga el guardado en la base de datos.
 */
app.post('/api/ai/answers', async (req, res) => {
  try {
    const { questions, jobContext, extraInstructions, profile: clientProfile } = req.body || {};

    // Usa el perfil enviado por el cliente si existe; si no, carga el de la BD
    let profile = clientProfile;
    if (!profile || typeof profile !== 'object' || Object.keys(profile).length === 0) {
      const db = getDb();
      const row = await db.get('SELECT data FROM user_profile WHERE id = 1');
      profile = row ? JSON.parse(row.data) : {};
    }

    const answers = await generateApplicationAnswers({
      questions,
      jobContext,
      extraInstructions,
      profile,
    });

    res.json({ answers });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// --- Endpoints de preguntas de postulación --- //

/**
 * Genera las preguntas típicas de postulación para una oferta concreta.
 * Permite que el frontend precargue el asistente sin tener que escribir las preguntas a mano.
 */
app.post('/api/ai/offer-questions', async (req, res) => {
  try {
    const { title, company, summary, location } = req.body || {};
    const questions = await generateOfferQuestions({ title, company, summary, location });
    res.json({ questions });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// --- Endpoints del Perfil --- //

/**
 * Obtiene el perfil de usuario almacenado en la base de datos.
 */
app.get('/api/profile', async (req, res) => {
  try {
    const db = getDb();
    const row = await db.get('SELECT data FROM user_profile WHERE id = 1');
    if (row) {
      res.json(JSON.parse(row.data));
    } else {
      res.json({});
    }
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Actualiza el perfil de usuario o lo inserta si es el primero.
 */
app.post('/api/profile', async (req, res) => {
  try {
    const db = getDb();
    const data = JSON.stringify(req.body);
    const row = await db.get('SELECT id FROM user_profile WHERE id = 1');
    if (row) {
      await db.run('UPDATE user_profile SET data = ? WHERE id = 1', [data]);
    } else {
      await db.run('INSERT INTO user_profile (id, data) VALUES (1, ?)', [data]);
    }
    res.json({ status: 'ok' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Función principal que arranca la aplicación.
 * 1. Inicializa la conexión a la base de datos y crea tablas si no existen.
 * 2. Restaura trabajos de limpieza descartados en caso de reinicio de la app.
 * 3. Arranca el servidor Express escuchando en el puerto designado.
 */
async function startServer() {
  await initDb();
  await restoreDiscardedJobsCleanup();

  // Limpieza de estados 'running' que quedaron de una sesión anterior (crash, apagado del PC)
  try {
    const db = getDb();
    const result = await db.run("UPDATE bot_status SET status = 'idle', finished_at = ? WHERE status = 'running'", [new Date().toISOString()]);
    if (result.changes && result.changes > 0) {
      console.log(`Se reiniciaron ${result.changes} bot(s) que quedaron en estado 'running' de una sesión anterior.`);
    }
  } catch (err) {
    console.error('No se pudo limpiar estados de bot atascados:', err);
  }

  // Estado de la IA al arrancar (proveedor, configuración y cuota)
  const aiInfo = getAIInfo();
  if (!aiInfo.ready) {
    console.warn(`⚠️  La IA no está configurada: ${getActiveProvider() === 'gemini' ? 'agrega GEMINI_API_KEY en backend/.env o cambia AI_PROVIDER a openai para usar un proveedor gratuito (Groq/Ollama).' : 'define AI_BASE_URL, AI_API_KEY y AI_MODEL en backend/.env (ej. Groq: https://api.groq.com/openai/v1).'}`);
  } else if (getActiveProvider() === 'gemini' && isGeminiQuotaExhausted()) {
    console.warn('⚠️  La cuota diaria de Gemini está agotada. El filtro IA guardará ofertas sin filtrar y el asistente quedará pausado hasta la medianoche (hora del Pacífico). Considera AI_PROVIDER=openai con Groq/Ollama.');
  } else {
    console.log(`[IA] Proveedor activo: ${aiInfo.provider} (${aiInfo.model}).`);
    if (getActiveProvider() === 'gemini') {
      const info = getGeminiUsageInfo();
      console.log(`[Gemini] Cuota diaria: ${info.totalUsed}/${info.totalLimit} llamadas usadas (${info.byModel && Object.keys(info.byModel).length ? JSON.stringify(info.byModel) : 'sin uso aún'}).`);
    }
  }

  app.listen(port, () => {
    console.log(`Backend listening at http://localhost:${port}`);
  });

  // Agendamiento de Bots (Cron Jobs)
  // Ejecuta Computrabajo cada 4 horas
  cron.schedule('0 */4 * * *', () => {
    console.log('[Cron] Iniciando bot de Computrabajo...');
    runComputrabajoBot().catch(console.error);
  });

  // Ejecuta Indeed cada 4 horas (desfasado 1 hora)
  cron.schedule('0 1-23/4 * * *', () => {
    console.log('[Cron] Iniciando bot de Indeed...');
    runIndeedBot().catch(console.error);
  });

  // Ejecuta Trabajando cada 4 horas (desfasado 2 horas)
  cron.schedule('0 2-23/4 * * *', () => {
    console.log('[Cron] Iniciando bot de Trabajando...');
    runTrabajandoBot().catch(console.error);
  });

}

startServer().catch((err) => {
  console.error('Failed to start backend', err);
  process.exit(1);
});
