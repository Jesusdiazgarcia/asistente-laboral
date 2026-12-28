import dotenv from 'dotenv';
dotenv.config();

/**
 * Selector de proveedor de IA.
 *
 * La app puede usar dos tipos de proveedor, configurados en backend/.env:
 *
 * - AI_PROVIDER=gemini (por defecto): usa la API de Google Gemini con la rotación
 *   de modelos y la gestión de cuota diaria (free tier ~20 llamadas/día por modelo).
 *
 * - AI_PROVIDER=openai: usa CUALQUIER API compatible con OpenAI (chat completions),
 *   lo que permite proveedores GRATUITOS con límites mucho más generosos:
 *     * Groq (https://api.groq.com/openai/v1): 1.000 peticiones/día gratis, sin
 *       tarjeta (modelo por defecto: llama-3.3-70b-versatile).
 *     * Ollama local (http://localhost:11434/v1): 100% gratis, sin límites, sin
 *       clave, funciona sin internet (modelos: llama3.2, qwen2.5:7b, ...).
 *     * OpenRouter, Cerebras, etc.: compatibles con el mismo formato.
 *
 * Variables:
 *   AI_PROVIDER=gemini|openai
 *   AI_BASE_URL=  (ej. https://api.groq.com/openai/v1 o http://localhost:11434/v1)
 *   AI_API_KEY=   (gratis en console.groq.com; vacía para Ollama local)
 *   AI_MODEL=     (ej. llama-3.3-70b-versatile, llama3.2, qwen2.5:7b)
 */

export type AIProvider = 'gemini' | 'openai';

export interface AIInfo {
  provider: AIProvider;
  model: string;
  baseUrl: string;
  ready: boolean;
}

/** Devuelve el proveedor activo según la env AI_PROVIDER (por defecto: gemini). */
export function getActiveProvider(): AIProvider {
  const p = (process.env.AI_PROVIDER || 'gemini').trim().toLowerCase();
  return p === 'openai' || p === 'openai-compatible' ? 'openai' : 'gemini';
}

/** Configuración del proveedor compatible con OpenAI (Groq, Ollama, OpenRouter...). */
export function getOpenAIConfig(): { baseUrl: string; apiKey: string; model: string } {
  return {
    baseUrl: (process.env.AI_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/+$/, ''),
    apiKey: process.env.AI_API_KEY || '',
    model: process.env.AI_MODEL || 'llama-3.3-70b-versatile',
  };
}

/**
 * Verifica si la API Key de Gemini está configurada correctamente en el .env.
 * (Fuente única de verdad; jobAssistant la re-exporta por compatibilidad.)
 * @returns {boolean} true si la key existe y no es el placeholder por defecto.
 */
export function isGeminiConfigured(): boolean {
  return !!process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'tu_api_key_aqui';
}

/** true si el proveedor activo está configurado correctamente. */
export function isAIReady(): boolean {
  if (getActiveProvider() === 'gemini') {
    return isGeminiConfigured();
  }
  const { baseUrl, apiKey } = getOpenAIConfig();
  // Ollama local no necesita API key; el resto de proveedores sí
  if (/localhost|127\.0\.0\.1|0\.0\.0\.0/.test(baseUrl)) {
    return true;
  }
  return !!apiKey && apiKey !== 'tu_api_key_aqui';
}

/** Información del proveedor activo, para exponerla en /api/health. */
export function getAIInfo(): AIInfo {
  const provider = getActiveProvider();
  if (provider === 'openai') {
    const { model, baseUrl } = getOpenAIConfig();
    return { provider, model, baseUrl, ready: isAIReady() };
  }
  return {
    provider,
    model: 'Gemini (rotación automática de modelos)',
    baseUrl: 'https://generativelanguage.googleapis.com',
    ready: isAIReady(),
  };
}

/** Mensaje de error claro según el proveedor activo. */
export function aiNotConfiguredMessage(): string {
  if (getActiveProvider() === 'gemini') {
    return 'La IA no está configurada. Agrega tu GEMINI_API_KEY en backend/.env o cambia AI_PROVIDER a openai para usar un proveedor gratuito (Groq/Ollama).';
  }
  return 'El proveedor de IA no está configurado. Define en backend/.env: AI_BASE_URL (ej. https://api.groq.com/openai/v1), AI_API_KEY (gratis en console.groq.com) y AI_MODEL. Para Ollama local: AI_BASE_URL=http://localhost:11434/v1 sin clave.';
}

/**
 * Llama a un endpoint /chat/completions compatible con OpenAI (Groq, Ollama, OpenRouter...).
 * Reintenta automáticamente los 429 respetando el header Retry-After.
 *
 * @param {string} prompt Texto de la petición.
 * @param {{ maxTokens?: number }} [opts] Opciones (máximo de tokens de salida).
 * @returns {Promise<string>} El texto generado (recortado).
 * @throws {Error} Si el proveedor no responde o no devuelve texto.
 */
export async function generateTextWithOpenAI(prompt: string, opts: { maxTokens?: number } = {}): Promise<string> {
  const { baseUrl, apiKey, model } = getOpenAIConfig();
  const url = `${baseUrl}/chat/completions`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const body: Record<string, unknown> = {
    model,
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.3,
  };
  if (opts.maxTokens) {
    body.max_tokens = opts.maxTokens;
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    } catch (err: any) {
      throw new Error(`No se pudo conectar con el proveedor de IA (${baseUrl}): ${err.message}`);
    }

    if (res.ok) {
      const data: any = await res.json().catch(() => null);
      const text = data?.choices?.[0]?.message?.content;
      if (typeof text === 'string' && text.trim()) {
        return text.trim();
      }
      throw new Error('El proveedor de IA no devolvió texto.');
    }

    const errText = await res.text().catch(() => '');
    if (res.status === 429 && attempt < 2) {
      const retryAfter = res.headers.get('retry-after');
      const wait = Math.min(retryAfter ? (parseInt(retryAfter, 10) || 5) * 1000 : 5000, 30_000);
      console.warn(`[IA] Rate limit del proveedor (429). Reintentando en ${Math.round(wait / 1000)}s...`);
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    throw new Error(`El proveedor de IA (${baseUrl}) respondió ${res.status}: ${errText.slice(0, 200)}`);
  }

  throw new Error('El proveedor de IA no respondió tras varios intentos.');
}
