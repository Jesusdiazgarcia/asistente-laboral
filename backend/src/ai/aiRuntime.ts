import { getDb } from '../db';
import { sha256, nowIso } from '../utils/text';
import { redactSensitive } from '../utils/security';
import { getActiveProvider, getAIInfo, isAIReady } from './provider';
import {
  isGeminiQuotaExhausted,
  isFilterBudgetExhausted,
  getQuotaResetTimestamp,
} from './geminiUsage';
import { generateText } from './jobAssistant';
import { recordAiOutcome } from './aiStats';

/** Error controlado cuando la IA no está disponible o agotó su cuota. */
export class AIUnavailableError extends Error {
  code: 'not_configured' | 'quota' | 'budget';
  retryAt: number | null;
  constructor(code: 'not_configured' | 'quota' | 'budget', message: string, retryAt: number | null = null) {
    super(message);
    this.name = 'AIUnavailableError';
    this.code = code;
    this.retryAt = retryAt;
  }
}

const CACHE_TTL_DAYS = 30;

/** Indica si se puede usar la IA para el propósito dado (respeta cuotas y presupuesto). */
export function canUseAIFor(purpose: 'filter' | 'assistant' | 'questions' | 'compatibility'): {
  allowed: boolean;
  reason?: string;
  code?: 'not_configured' | 'quota' | 'budget';
  retryAt?: number | null;
} {
  if (!isAIReady()) {
    return { allowed: false, code: 'not_configured', reason: 'La IA no está configurada.' };
  }
  if (getActiveProvider() === 'gemini') {
    if (isGeminiQuotaExhausted()) {
      return { allowed: false, code: 'quota', retryAt: getQuotaResetTimestamp(), reason: 'Cuota diaria del proveedor de IA agotada.' };
    }
    if (purpose === 'filter' && isFilterBudgetExhausted()) {
      return { allowed: false, code: 'budget', retryAt: getQuotaResetTimestamp(), reason: 'Presupuesto diario del filtro IA alcanzado; se reserva cuota para el asistente.' };
    }
  }
  return { allowed: true };
}

/** Clave de caché determinística (proveedor + modelo + tipo + contenido). */
export function buildCacheKey(kind: string, input: string): string {
  const info = getAIInfo();
  return sha256(`${kind}|${info.provider}|${info.model}|${input}`);
}

/** Devuelve una respuesta cacheada vigente o null. */
export async function getCachedAI(kind: string, input: string): Promise<string | null> {
  try {
    const db = getDb();
    const key = buildCacheKey(kind, input);
    const row = await db.get('SELECT response, created_at FROM ai_cache WHERE cache_key = ?', [key]);
    if (!row) return null;
    const created = Date.parse(row.created_at);
    if (!Number.isFinite(created) || Date.now() - created > CACHE_TTL_DAYS * 86400000) {
      await db.run('DELETE FROM ai_cache WHERE cache_key = ?', [key]);
      return null;
    }
    return row.response;
  } catch {
    return null;
  }
}

/** Guarda una respuesta en la caché local de IA. */
export async function setCachedAI(kind: string, input: string, response: string): Promise<void> {
  try {
    const db = getDb();
    const key = buildCacheKey(kind, input);
    await db.run(
      'INSERT INTO ai_cache (cache_key, kind, response, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(cache_key) DO UPDATE SET response = excluded.response, created_at = excluded.created_at',
      [key, kind, response, nowIso()]
    );
    // Limpieza de entradas antiguas
    await db.run('DELETE FROM ai_cache WHERE created_at < ?', [new Date(Date.now() - CACHE_TTL_DAYS * 86400000).toISOString()]);
  } catch (err: any) {
    console.error('[AI Cache] No se pudo guardar la respuesta:', redactSensitive(err));
  }
}

let openAiLastCall = 0;
let openAiChain: Promise<void> = Promise.resolve();

/** Espaciado mínimo entre llamadas al proveedor OpenAI-compatible (20 req/min aprox.). */
function respectRateLimit(): Promise<void> {
  if (getActiveProvider() !== 'openai') return Promise.resolve();
  openAiChain = openAiChain.then(async () => {
    const wait = Math.max(0, 1200 - (Date.now() - openAiLastCall));
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    openAiLastCall = Date.now();
  });
  return openAiChain;
}

export interface AICallOptions {
  purpose: 'filter' | 'assistant' | 'questions' | 'compatibility';
  maxTokens?: number;
  /** Tipo de caché (si se indica junto con cacheInput, se reutiliza la respuesta). */
  cacheKind?: string;
  cacheInput?: string;
}

export interface AICallResult {
  text: string;
  cached: boolean;
}

/**
 * Llama al proveedor de IA activo con caché, control de cuotas, espaciado y registro de métricas.
 * Lanza AIUnavailableError si no se puede usar la IA (el llamador debe tener un plan local).
 */
export async function callAI(prompt: string, opts: AICallOptions): Promise<AICallResult> {
  const provider = getActiveProvider();
  const { purpose, cacheKind, cacheInput } = opts;

  if (cacheKind && cacheInput) {
    const cached = await getCachedAI(cacheKind, cacheInput);
    if (cached !== null) {
      await recordAiOutcome(provider, purpose, 'cache_hit');
      return { text: cached, cached: true };
    }
  }

  const availability = canUseAIFor(purpose);
  if (!availability.allowed) {
    await recordAiOutcome(provider, purpose, 'skipped', availability.reason);
    throw new AIUnavailableError(availability.code || 'quota', availability.reason || 'IA no disponible.', availability.retryAt ?? null);
  }

  await respectRateLimit();
  try {
    const text = await generateText(prompt, { purpose, maxTokens: opts.maxTokens });
    if (!text || !text.trim()) {
      throw new Error('La IA devolvió una respuesta vacía.');
    }
    if (cacheKind && cacheInput) {
      await setCachedAI(cacheKind, cacheInput, text);
    }
    await recordAiOutcome(provider, purpose, 'success');
    return { text, cached: false };
  } catch (err: any) {
    await recordAiOutcome(provider, purpose, 'error', err);
    throw new Error(redactSensitive(err));
  }
}

/** Estado resumido para el frontend (sin exponer claves). */
export function getAIStatusSummary() {
  const info = getAIInfo();
  const check = canUseAIFor('assistant');
  return {
    ...info,
    available: check.allowed,
    reason: check.allowed ? null : check.reason,
    retryAt: check.retryAt ?? null,
  };
}
