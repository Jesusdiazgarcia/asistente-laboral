import dotenv from 'dotenv';
import { generateText } from '../ai/jobAssistant';
import { getActiveProvider, isAIReady } from '../ai/provider';
import { isGeminiQuotaExhausted, isFilterBudgetExhausted } from '../ai/geminiUsage';
dotenv.config();

export async function evaluateJobOffer(title: string, company: string, summary: string, aiInstructions: string): Promise<boolean> {
  // Si no hay instrucciones, no hay IA configurada o (con Gemini) se agotó la cuota, no filtramos
  if (!aiInstructions || !isAIReady()) {
    return true;
  }
  if (getActiveProvider() === 'gemini' && isGeminiQuotaExhausted()) {
    return true;
  }

  const prompt = `
Eres un filtro inteligente de ofertas de empleo.
Tu objetivo es leer una oferta y decidir si cumple con los requerimientos del usuario.

REQUERIMIENTOS DEL USUARIO:
"${aiInstructions}"

OFERTA ENCONTRADA:
Título: ${title}
Empresa: ${company}
Resumen/Descripción: ${summary}

Responde ÚNICAMENTE con la palabra "APROBADO" si la oferta parece cumplir con los requerimientos, o "DESCARTADO" si claramente no los cumple o es basura. No agregues ninguna otra palabra.
`;

  try {
    const text = await generateText(prompt, { purpose: 'filter' });
    const result = (text || '').trim().toUpperCase();
    return result.includes('APROBADO');
  } catch (err: any) {
    console.error('Error evaluando oferta con IA:', err.message);
    // En caso de error, no descartamos la oferta por seguridad
    return true;
  }
}

/**
 * Evalúa múltiples ofertas de empleo en un solo prompt (Batching).
 * Ahorra llamadas a la API (evita Rate Limit).
 * 
 * @param {any[]} jobs Arreglo de objetos de ofertas.
 * @param {string} aiInstructions Instrucciones de filtrado.
 * @returns {Promise<boolean[]>} Un arreglo de booleanos indicando si cada oferta fue aprobada (mismo orden que entrada).
 */
export async function evaluateJobOffersBatch(jobs: any[], aiInstructions: string): Promise<boolean[]> {
  if (!jobs || jobs.length === 0) return [];
  
  // Si no hay filtro o la IA no está configurada, todas se aprueban
  if (!aiInstructions || !isAIReady()) {
    return jobs.map(() => true);
  }

  // Protecciones de cuota SOLO aplican a Gemini (los proveedores OpenAI-compatibles
  // como Groq u Ollama no tienen ese límite diario).
  if (getActiveProvider() === 'gemini') {
    if (isGeminiQuotaExhausted()) {
      return jobs.map(() => true);
    }
    // Presupuesto diario del filtro: protege la cuota para el asistente interactivo.
    if (isFilterBudgetExhausted()) {
      console.warn('[Gemini] Presupuesto diario del filtro alcanzado. Las ofertas nuevas se guardarán sin filtrar por IA.');
      return jobs.map(() => true);
    }
  }

  // Construir el prompt para procesar todas las ofertas a la vez
  let prompt = `
Eres un filtro inteligente de ofertas de empleo.
Evalúa las siguientes ${jobs.length} ofertas contra los requerimientos del usuario.

REQUERIMIENTOS DEL USUARIO:
"${aiInstructions}"

OFERTAS:
`;
  
  jobs.forEach((job, index) => {
    prompt += `\n[ID: ${index}] Título: ${job.title}\nEmpresa: ${job.company}\nResumen: ${job.summary}\n`;
  });

  prompt += `
Responde ÚNICAMENTE con un arreglo JSON de booleanos válido (ejemplo: [true, false, true]). 
Debe tener exactamente ${jobs.length} elementos en el mismo orden que las ofertas provistas. true = APROBADO, false = DESCARTADO.
No incluyas texto markdown, comillas raras ni ninguna otra palabra, solo el arreglo puro como [true, false, ...]`;

  try {
    const text = await generateText(prompt, { purpose: 'filter' });
    
    // Intentar extraer el JSON del texto de respuesta (a veces la IA envuelve en markdown)
    let resultText = (text || '[]').replace(/```json/g, '').replace(/```/g, '').trim();
    
    let booleanArray: boolean[];
    try {
      booleanArray = JSON.parse(resultText);
    } catch {
      // Fallback: si falla el parseo, intentar buscar palabras "true" o "false" en el texto
      console.warn('Advertencia: El JSON de la IA estaba malformado, usando fallback de texto.');
      const matches: string[] | null = resultText.match(/(true|false)/gi);
      if (matches && matches.length === jobs.length) {
        booleanArray = matches.map((m: string) => m.toLowerCase() === 'true');
      } else {
        throw new Error('No se pudo extraer correctamente el arreglo de respuestas de la IA.');
      }
    }

    if (!Array.isArray(booleanArray) || booleanArray.length !== jobs.length) {
      throw new Error('La IA no devolvió un arreglo con la cantidad correcta de elementos.');
    }

    return booleanArray;
  } catch (err: any) {
    console.error('Error evaluando lote de ofertas con IA:', err.message);
    // En caso de fallo total, aprobamos todas para no perderlas
    return jobs.map(() => true);
  }
}
