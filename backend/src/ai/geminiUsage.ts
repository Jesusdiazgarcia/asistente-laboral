import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { zonedDateTimeToEpoch } from '../utils/dateTime';
dotenv.config();

/**
 * Seguimiento del uso diario de la API de Gemini.
 *
 * La capa gratuita de la Gemini API limita las peticiones POR DÍA y POR MODELO
 * (por proyecto). Google no publica una tabla única: el límite real depende del
 * modelo y de la cuenta. En la práctica se han observado cupos de ~20
 * peticiones/día por modelo para los modelos Gemini 3 en free tier.
 *
 * Este módulo:
 * - Lleva un contador persistente (backend/data/gemini_usage.json) de llamadas
 *   exitosas por modelo, que se reinicia solo cuando cambia el día.
 * - Expone límites configurables por variables de entorno:
 *   - GEMINI_DAILY_MODEL_LIMIT (por defecto 20): llamadas/día por modelo.
 *   - GEMINI_MODELS: lista de modelos a probar, separados por coma.
 *   - GEMINI_FILTER_MAX_CALLS_PER_DAY (por defecto 8): máx. de llamadas que el
 *     filtro automático de los bots puede gastar por día (el resto se aprueba
 *     sin IA para dejar cuota al asistente interactivo).
 */

const DATA_DIR = process.env.LOCAL_DATA_DIR || path.join(__dirname, '../../data');
const USAGE_FILE = path.join(DATA_DIR, 'gemini_usage.json');

/** Estado persistido: fecha (UTC) + contador por modelo + llamadas del filtro. */
interface DayUsage {
  date: string;
  byModel: Record<string, number>;
  filterCalls: number;
}

function today(): string {
  // La cuota diaria de Google se reinicia a la medianoche hora del Pacífico (no UTC),
  // así que el "día" del tracker debe usar esa misma zona horaria para no desfasarse.
  // 'en-CA' formatea como YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function load(): DayUsage {
  try {
    const raw = fs.readFileSync(USAGE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && parsed.date === today()) {
      return {
        date: parsed.date,
        byModel: parsed.byModel || {},
        filterCalls: parsed.filterCalls || 0,
      };
    }
  } catch {
    // Archivo inexistente o corrupto: empezar de cero
  }
  return { date: today(), byModel: {}, filterCalls: 0 };
}

let usage: DayUsage = load();

function persist(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(USAGE_FILE, JSON.stringify(usage, null, 2));
  } catch (err: any) {
    console.error('[GeminiUsage] No se pudo guardar el uso de la API:', err.message);
  }
}

function ensureToday(): void {
  if (usage.date !== today()) {
    usage = { date: today(), byModel: {}, filterCalls: 0 };
    persist();
  }
}

/**
 * Registra llamadas exitosas a un modelo.
 * @param {string} model Nombre del modelo (ej. 'gemini-3.6-flash').
 * @param {number} count Cantidad de llamadas a sumar (por defecto 1).
 */
export function recordGeminiCall(model: string, count = 1): void {
  ensureToday();
  usage.byModel[model] = (usage.byModel[model] || 0) + Math.max(0, count);
  persist();
}

/**
 * Marca un modelo como agotado por hoy (se usa tras un 429 de cuota diaria).
 * Ajusta el contador al límite para que no se vuelva a intentar en el día.
 * @param {string} model Nombre del modelo.
 */
export function markModelExhausted(model: string): void {
  const limit = getDailyModelLimit();
  const used = getModelDailyUsage(model);
  recordGeminiCall(model, Math.max(1, limit - used));
}

/** Límite de llamadas diarias por modelo (env GEMINI_DAILY_MODEL_LIMIT, default 20). */
export function getDailyModelLimit(): number {
  const raw = process.env.GEMINI_DAILY_MODEL_LIMIT;
  const n = raw ? parseInt(raw, 10) : NaN;
  return Number.isFinite(n) && n > 0 ? n : 20;
}

/** Límite diario de llamadas para el filtro automático de los bots. */
export function getFilterCallLimit(): number {
  const raw = process.env.GEMINI_FILTER_MAX_CALLS_PER_DAY;
  const n = raw ? parseInt(raw, 10) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : 8;
}

/** Llamadas de filtro gastadas hoy. */
export function getFilterCallsToday(): number {
  ensureToday();
  return usage.filterCalls || 0;
}

/** Registra una llamada del filtro de bots. */
export function recordFilterCall(): void {
  ensureToday();
  usage.filterCalls = (usage.filterCalls || 0) + 1;
  persist();
}

/** Llamadas exitosas hechas hoy a un modelo concreto. */
export function getModelDailyUsage(model: string): number {
  ensureToday();
  return usage.byModel[model] || 0;
}

/** true si el modelo ya alcanzó su cupo diario. */
export function isModelExhausted(model: string): boolean {
  return getModelDailyUsage(model) >= getDailyModelLimit();
}

/** Total de llamadas exitosas hoy (todos los modelos). */
export function getTotalDailyUsage(): number {
  ensureToday();
  return Object.values(usage.byModel).reduce((a, b) => a + (b || 0), 0);
}

/**
 * Lista de modelos a probar, en orden de preferencia.
 * Se puede reordenar/extender con la env GEMINI_MODELS (separada por comas).
 * Cada modelo tiene su propio cupo diario: si uno se agota, se pasa al siguiente,
 * multiplicando la capacidad diaria total.
 */
export function getGeminiModels(): string[] {
  const fromEnv = process.env.GEMINI_MODELS;
  if (fromEnv) {
    const list = fromEnv.split(',').map((m) => m.trim()).filter(Boolean);
    if (list.length > 0) {
      return list;
    }
  }
  return [
    'gemini-3.6-flash',
    'gemini-3.5-flash',
    'gemini-3.1-flash-lite',
    'gemini-2.5-flash-lite',
    'gemini-2.0-flash',
  ];
}

/** true si TODOS los modelos configurados agotaron su cupo diario. */
export function isGeminiQuotaExhausted(): boolean {
  return getGeminiModels().length > 0 && getGeminiModels().every(isModelExhausted);
}

/** true si el filtro de bots ya gastó su presupuesto diario. */
export function isFilterBudgetExhausted(): boolean {
  return getFilterCallsToday() >= getFilterCallLimit();
}

/**
 * Calcula el timestamp (epoch ms) de la próxima medianoche en hora del Pacífico
 * (zona horaria de Google para el reinicio de cuotas diarias).
 * @returns {number} Epoch ms del próximo reinicio de cuota.
 */
export function getQuotaResetTimestamp(): number {
  // Próxima medianoche en hora del Pacífico (zona de Google para el reinicio de cuotas)
  const zone = 'America/Los_Angeles';
  const dtf = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = dtf.formatToParts(new Date()).reduce((acc: Record<string, string>, p) => {
    acc[p.type] = p.value;
    return acc;
  }, {});

  // Medianoche del día siguiente según la fecha local actual (Date.UTC maneja el fin de mes/año)
  return zonedDateTimeToEpoch(
    {
      year: parseInt(parts.year, 10),
      month: parseInt(parts.month, 10),
      day: parseInt(parts.day, 10) + 1,
    },
    zone
  );
}

/**
 * Extrae el retryDelay (ms) de un error 429 de la API de Gemini.
 * Google lo incluye como RetryInfo.retryDelay (ej. "44.757867137s") o en el
 * mensaje ("Please retry in 44.7s").
 *
 * @param {any} err Error lanzado por el SDK de @google/genai.
 * @returns {number} Milisegundos a esperar, o 0 si no hay indicación.
 */
export function parseRetryDelay(err: any): number {
  try {
    const raw = `${err?.message || ''} ${JSON.stringify(err?.details || err?.response?.data?.error?.details || {})}`;
    const match =
      raw.match(/retryDelay["':\s]+"?([\d.]+)\s*s?/i) ||
      raw.match(/retry in\s+([\d.]+)\s*s/i);
    if (match) {
      const n = parseFloat(match[1]);
      if (Number.isFinite(n) && n > 0) {
        return n * 1000;
      }
    }
  } catch {
    // Ignorar fallos de parseo
  }
  return 0;
}

/**
 * Devuelve la información de uso actual para exponerla en /api/health
 * y que el frontend pueda advertir al usuario.
 */
export function getGeminiUsageInfo() {
  ensureToday();
  const models = getGeminiModels();
  const byModel: Record<string, number> = {};
  let totalUsed = 0;
  for (const m of models) {
    byModel[m] = getModelDailyUsage(m);
    totalUsed += byModel[m];
  }
  const dailyLimitPerModel = getDailyModelLimit();
  const totalLimit = models.length * dailyLimitPerModel;

  return {
    dailyLimitPerModel,
    byModel,
    totalUsed,
    totalLimit,
    filterCalls: getFilterCallsToday(),
    filterLimit: getFilterCallLimit(),
    filterExhausted: isFilterBudgetExhausted(),
    exhausted: isGeminiQuotaExhausted(),
    resetAt: getQuotaResetTimestamp(),
  };
}
