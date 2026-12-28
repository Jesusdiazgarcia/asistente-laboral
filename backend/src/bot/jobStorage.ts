/**
 * Tipo que representa la estructura de los datos de una oferta de empleo
 * al momento de intentar guardarla en la base de datos.
 */
type JobOfferPayload = {
  title: string;
  company: string;
  url: string;
  platform: string;
  location?: string;
  summary?: string;
  aiInstructions?: string;
};

import { evaluateJobOffer, evaluateJobOffersBatch } from './aiFilter';

/**
 * Divide un arreglo en lotes de tamaño fijo.
 * Evita superar el límite de variables por consulta de SQLite (por defecto 999).
 *
 * @param {T[]} arr Arreglo a dividir.
 * @param {number} size Tamaño máximo por lote.
 * @returns {T[][]} Arreglo de lotes.
 */
function chunkArray<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

/**
 * Limpia y normaliza una URL de oferta de trabajo.
 * Elimina todos los parámetros de búsqueda excepto los identificadores clave (ej. 'jk' de Indeed) y anclas (#).
 * Esto garantiza que no hayan duplicados de la misma oferta con distintos parámetros.
 * 
 * @param {string} url La URL original.
 * @returns {string} La URL normalizada.
 */
export function normalizeJobUrl(url: string): string {
  const trimmedUrl = url?.trim() || '';

  if (!trimmedUrl) {
    return '';
  }

  try {
    const parsed = new URL(trimmedUrl);
    parsed.hash = ''; // Eliminar anclas (#)

    // Solo conservar parámetros que sean identificadores únicos de ofertas
    const allowedParams = ['jk', 'id']; // jk = Indeed
    
    // Obtener todos los parámetros actuales
    const currentParams = Array.from(parsed.searchParams.keys());
    
    // Eliminar cualquier parámetro que no esté en la lista permitida
    for (const param of currentParams) {
      if (!allowedParams.includes(param)) {
        parsed.searchParams.delete(param);
      }
    }

    let pathname = parsed.pathname.replace(/\/+$/, '');
    if (!pathname) {
      pathname = '/';
    }

    parsed.pathname = pathname;
    return parsed.toString().replace(/\/$/, '') || parsed.origin;
  } catch {
    return trimmedUrl.replace(/\/+$/, '');
  }
}

/**
 * Guarda una oferta de empleo en la base de datos si no existe previamente.
 * Evita duplicados exactos por URL y duplicados lógicos (mismo título y empresa en los últimos 7 días).
 * 
 * @param {any} db Instancia de la base de datos.
 * @param {JobOfferPayload} job Datos de la oferta a guardar.
 * @returns {Promise<boolean>} Retorna `true` si la oferta fue insertada con éxito, `false` si era duplicada o inválida.
 */
export async function saveJobOffer(db: any, job: JobOfferPayload): Promise<boolean> {
  const normalizedUrl = normalizeJobUrl(job.url);

  if (!normalizedUrl) {
    return false;
  }

  // 1. Verificación estricta por URL
  const existingRows = await db.all('SELECT url FROM job_offers WHERE url IS NOT NULL');
  const alreadyExistsUrl = existingRows.some((row: any) => normalizeJobUrl(row.url) === normalizedUrl);

  if (alreadyExistsUrl) {
    console.log(`[JobStorage] Enlace duplicado omitido (por URL): ${normalizedUrl}`);
    return false;
  }

  // 2. Verificación lógica: Mismo Título y Empresa en los últimos 7 días
  const recentDuplicate = await db.get(`
    SELECT id FROM job_offers 
    WHERE title = ? 
      AND company = ? 
      AND platform = ?
      AND created_at >= datetime('now', '-7 days')
    LIMIT 1
  `, [job.title, job.company, job.platform]);

  if (recentDuplicate) {
    console.log(`[JobStorage] Oferta duplicada omitida (por Título+Empresa): "${job.title}" en "${job.company}"`);
    return false;
  }

  // Evaluación con IA
  let finalStatus = 'Pendiente';
  let discardedAt = null;
  if (job.aiInstructions) {
    const isApproved = await evaluateJobOffer(job.title, job.company, job.summary || '', job.aiInstructions);
    if (!isApproved) {
      finalStatus = 'Descartado';
      discardedAt = new Date().toISOString();
      console.log(`[IA Filter] Oferta descartada por IA: "${job.title}"`);
    }
  }

  // Si pasa ambos filtros, realiza la inserción
  const result = await db.run(
    'INSERT OR IGNORE INTO job_offers (title, company, url, platform, location, summary, status, discarded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [job.title, job.company, normalizedUrl, job.platform, job.location || 'Sin especificar', job.summary || '', finalStatus, discardedAt]
  );

  return (result?.changes ?? 0) > 0;
}

/**
 * Guarda múltiples ofertas de empleo en lote, filtrando duplicados primero
 * y luego evaluándolas todas juntas con la IA para ahorrar llamadas API.
 * 
 * @param {any} db Instancia de SQLite.
 * @param {JobOfferPayload[]} jobs Array de ofertas a procesar.
 * @param {string} aiInstructions Instrucciones de filtrado IA.
 */
export async function saveJobOffersBatch(db: any, jobs: JobOfferPayload[], aiInstructions: string): Promise<void> {
  if (!jobs || jobs.length === 0) return;

  const validJobs: JobOfferPayload[] = [];
  
  // 1. Filtrar URLs vacías o inválidas
  for (const job of jobs) {
    job.url = normalizeJobUrl(job.url);
    if (job.url) {
      validJobs.push(job);
    }
  }

  if (validJobs.length === 0) return;

  // 1b. Deduplicar dentro del mismo lote: una misma URL puede repetirse dentro
  //     de una corrida (solapamiento de paginación). Sin esto, cada copia
  //     pasaría el chequeo contra la DB, gastaría una llamada IA de más y el
  //     INSERT OR IGNORE descartaría silenciosamente la segunda.
  const seenInBatch = new Set<string>();
  const batchUnique = validJobs.filter((job) => {
    if (seenInBatch.has(job.url)) return false;
    seenInBatch.add(job.url);
    return true;
  });

  // 2. Duplicados por URL: consulta directa con WHERE url IN (...) en lotes.
  //    Antes se cargaba TODA la tabla (SELECT url FROM job_offers) y se
  //    re-normalizaba cada URL en JS en cada corrida — O(n) creciente que hacía
  //    los bots lentos. Como 'url' tiene índice UNIQUE y se guarda ya normalizada,
  //    basta consultar solo las URLs candidatas. El INSERT OR IGNORE final cubre
  //    cualquier hueco que pudiera quedar.
  const existingUrls = new Set<string>();
  for (const chunk of chunkArray(batchUnique, 200)) {
    const placeholders = chunk.map(() => '?').join(',');
    const rows = await db.all(
      `SELECT url FROM job_offers WHERE url IN (${placeholders})`,
      chunk.map((j) => j.url)
    );
    for (const row of rows) {
      existingUrls.add(row.url);
    }
  }

  const nonDuplicateUrlJobs = batchUnique.filter(job => !existingUrls.has(job.url));

  // 3. Verificación lógica (Mismo Título y Empresa en últimos 7 días) en UNA
  //    consulta por lote, en vez de una consulta por oferta (la otra gran fuente
  //    de lentitud en corridas con muchas ofertas).
  const duplicateKeys = new Set<string>();
  for (const chunk of chunkArray(nonDuplicateUrlJobs, 200)) {
    const conditions = chunk.map(() => '(title = ? AND company = ? AND platform = ?)').join(' OR ');
    const params: any[] = [];
    for (const job of chunk) {
      params.push(job.title, job.company, job.platform);
    }
    const rows = await db.all(
      `SELECT title, company, platform FROM job_offers
       WHERE created_at >= datetime('now', '-7 days') AND (${conditions})`,
      params
    );
    for (const row of rows) {
      duplicateKeys.add(JSON.stringify([row.title, row.company, row.platform]));
    }
  }

  const finalJobsToEvaluate: JobOfferPayload[] = [];
  for (const job of nonDuplicateUrlJobs) {
    if (duplicateKeys.has(JSON.stringify([job.title, job.company, job.platform]))) {
      console.log(`[JobStorage] Oferta duplicada omitida (lógica): "${job.title}" en "${job.company}"`);
    } else {
      finalJobsToEvaluate.push(job);
    }
  }

  if (finalJobsToEvaluate.length === 0) return;

  console.log(`[JobStorage] Evaluando ${finalJobsToEvaluate.length} ofertas nuevas con la IA...`);

  // 4. Evaluar con IA en lote
  const iaResults = await evaluateJobOffersBatch(finalJobsToEvaluate, aiInstructions);

  // 5. Inserción Masiva
  for (let i = 0; i < finalJobsToEvaluate.length; i++) {
    const job = finalJobsToEvaluate[i];
    const isApproved = iaResults[i];
    
    const finalStatus = isApproved ? 'Pendiente' : 'Descartado';
    const discardedAt = isApproved ? null : new Date().toISOString();

    if (!isApproved) {
      console.log(`[IA Filter] Descartada: "${job.title}"`);
    }

    try {
      await db.run(
        'INSERT OR IGNORE INTO job_offers (title, company, url, platform, location, summary, status, discarded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [job.title, job.company, job.url, job.platform, job.location || 'Sin especificar', job.summary || '', finalStatus, discardedAt]
      );
    } catch (err: any) {
      console.error(`Error insertando oferta ${job.title}:`, err.message);
    }
  }
}

