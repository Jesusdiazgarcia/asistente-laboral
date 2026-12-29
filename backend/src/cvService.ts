import fs from 'fs';
import path from 'path';
import { PDFParse } from 'pdf-parse';
import { sha256 } from './utils/text';

/**
 * Servicio de lectura del CV del usuario.
 * El CV se analiza una sola vez por versión (hash del archivo) y el texto extraído
 * se guarda en caché local para no volver a leer el PDF en cada evaluación.
 */

const DATA_DIR = process.env.LOCAL_DATA_DIR || path.join(__dirname, '../data');
const CACHE_FILE = path.join(DATA_DIR, 'cv-cache.json');
const MAX_CV_BYTES = 15 * 1024 * 1024;
const MAX_CV_TEXT = 15000;

interface CvCache {
  [hash: string]: { text: string; extractedAt: string; chars: number };
}

let memCache: CvCache | null = null;

/** Rutas candidatas para localizar el archivo del CV (ruta guardada + ubicaciones relativas). */
export function cvPathCandidates(cvPath?: string): string[] {
  if (!cvPath) return [];
  const uploadsDir = path.join(__dirname, '../../uploads');
  const names = new Set<string>();
  const list = [
    cvPath,
    path.join(process.cwd(), cvPath),
    path.join(__dirname, '../../uploads', path.basename(cvPath)),
    path.join(uploadsDir, path.basename(cvPath)),
  ];
  return list.filter((c) => {
    if (names.has(c)) return false;
    names.add(c);
    return true;
  });
}

/** Devuelve la primera ruta existente y válida del CV, o null. */
export function resolveCvPath(cvPath?: string): string | null {
  for (const candidate of cvPathCandidates(cvPath)) {
    try {
      const stat = fs.statSync(candidate);
      if (stat.isFile() && stat.size > 0 && stat.size <= MAX_CV_BYTES) return candidate;
    } catch {
      // Probar siguiente candidata
    }
  }
  return null;
}

/** Hash del contenido del CV actual (null si no existe). Cambia solo si el archivo cambia. */
export function computeCvHash(cvPath?: string): string | null {
  const resolved = resolveCvPath(cvPath);
  if (!resolved) return null;
  try {
    return sha256(fs.readFileSync(resolved));
  } catch {
    return null;
  }
}

function loadCache(): CvCache {
  if (memCache) return memCache;
  let loaded: CvCache = {};
  try {
    const parsed = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    if (parsed && typeof parsed === 'object') loaded = parsed as CvCache;
  } catch {
    loaded = {};
  }
  memCache = loaded;
  return loaded;
}

function persistCache(cache: CvCache): void {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    // Mantener solo las últimas 10 versiones del CV
    const entries = Object.entries(cache)
      .sort((a, b) => (b[1].extractedAt || '').localeCompare(a[1].extractedAt || ''))
      .slice(0, 10);
    fs.writeFileSync(CACHE_FILE, JSON.stringify(Object.fromEntries(entries), null, 2));
  } catch (err: any) {
    console.error('[CV] No se pudo guardar la caché del CV:', err?.message || err);
  }
}

/** Extrae texto de un PDF local (sin caché). */
async function extractPdfText(filePath: string): Promise<string | null> {
  try {
    const data = await fs.promises.readFile(filePath);
    const parser = new PDFParse({ data });
    try {
      const result = await parser.getText();
      const text = (result?.text || '').trim();
      return text ? text.slice(0, MAX_CV_TEXT) : null;
    } finally {
      try { await parser.destroy(); } catch { /* parser ya liberado */ }
    }
  } catch (err: any) {
    console.warn('[CV] No se pudo extraer texto del PDF:', err?.message || err);
    return null;
  }
}

/**
 * Devuelve el texto del CV usando caché por hash de archivo.
 * Solo vuelve a analizar el PDF cuando el archivo cambia.
 */
export async function getCvTextCached(cvPath?: string): Promise<{ text: string | null; hash: string | null }> {
  if (!cvPath || !/\.pdf$/i.test(cvPath)) {
    return { text: null, hash: null };
  }
  const resolved = resolveCvPath(cvPath);
  if (!resolved) return { text: null, hash: null };

  let hash: string | null = null;
  try {
    hash = sha256(fs.readFileSync(resolved));
  } catch {
    return { text: null, hash: null };
  }

  const cache = loadCache();
  if (cache[hash]?.text) {
    return { text: cache[hash].text, hash };
  }

  const text = await extractPdfText(resolved);
  if (text) {
    cache[hash] = { text, extractedAt: new Date().toISOString(), chars: text.length };
    persistCache(cache);
  }
  return { text, hash };
}

/** Indica si el CV existe y tiene texto analizable (para el estado del perfil). */
export async function getCvStatus(cvPath?: string): Promise<{
  exists: boolean;
  fileName: string | null;
  hash: string | null;
  chars: number;
  analyzed: boolean;
}> {
  if (!cvPath) return { exists: false, fileName: null, hash: null, chars: 0, analyzed: false };
  const resolved = resolveCvPath(cvPath);
  const fileName = path.basename(cvPath);
  if (!resolved) return { exists: false, fileName, hash: null, chars: 0, analyzed: false };
  if (!/\.pdf$/i.test(cvPath)) {
    return { exists: true, fileName, hash: computeCvHash(cvPath), chars: 0, analyzed: false };
  }
  const { text, hash } = await getCvTextCached(cvPath);
  return { exists: true, fileName, hash, chars: text?.length || 0, analyzed: !!text };
}
