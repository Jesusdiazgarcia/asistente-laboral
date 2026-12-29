import type { JobOfferPayload, JobRecord } from './types';
import { normalizeText, tokenize, jaccard, truncate, safeJsonParse } from './utils/text';
import { mapRegionCommune, parseModality, parsePublishedDate } from './bot/jobParser';

/** Sinónimos de cargos para normalizar títulos (ej. Programador ≡ Desarrollador). */
const TITLE_SYNONYMS: Record<string, string> = {
  programador: 'desarrollador',
  programadora: 'desarrollador',
  programming: 'desarrollador',
  developer: 'desarrollador',
  dev: 'desarrollador',
  devs: 'desarrollador',
  desarrolladora: 'desarrollador',
  jr: 'junior',
  jrs: 'junior',
  sr: 'senior',
  srs: 'senior',
  ing: 'ingeniero',
  inge: 'ingeniero',
  inga: 'ingeniero',
  ingeniera: 'ingeniero',
  analista: 'analista',
};

const COMPANY_LEGAL_SUFFIXES = new Set([
  'spa', 'sa', 's', 'a', 'ltda', 'limitada', 'sas', 'eirl', 'cia', 'compania', 'inc', 'corp',
  'corporation', 'llc', 'sac', 'plc', 'gmbh', 'de', 'del', 'la', 'el', 'los', 'las', 'y', 'e',
  'chile', 'internacional', 'international',
]);

const UNKNOWN_COMPANIES = new Set([
  '', 'empresa oculta', 'confidencial', 'empresa confidencial', 'sin nombre', 'anonimo',
  'anonima', 'no especificada', 'no informada', 'empresa', 'sin especificar', 'oculta',
]);

/** Normaliza el nombre de una empresa (sin tildes, sin razón social ni puntuación). */
export function normalizeCompanyName(company: string | null | undefined): string {
  const norm = normalizeText(company || '');
  if (!norm) return '';
  const tokens = norm.split(' ').filter((t) => t.length >= 2 && !COMPANY_LEGAL_SUFFIXES.has(t));
  return tokens.join(' ').trim();
}

/** Indica si el nombre de empresa es desconocido/genérico. */
export function isUnknownCompany(company: string | null | undefined): boolean {
  const raw = normalizeText(company || '');
  if (!raw || UNKNOWN_COMPANIES.has(raw)) return true;
  return normalizeCompanyName(company).length < 2;
}

/** Tokens normalizados de un título de cargo (sinónimos aplicados, sin ubicación entre paréntesis). */
export function normalizedTitleTokens(title: string | null | undefined): Set<string> {
  let raw = (title || '').replace(/\([^)]*\)/g, ' ');
  raw = raw.replace(/\b(desarrollador|programador|developer|analista|ingeniero)\s*\/\s*(a|as|es)\b/gi, '$1');
  const tokens = tokenize(raw, 2).map((t) => TITLE_SYNONYMS[t] || t);
  return new Set(tokens.filter((t) => t.length >= 2));
}

/** Similitud entre dos títulos (Jaccard de tokens normalizados). */
export function titleSimilarity(a: string | null | undefined, b: string | null | undefined): number {
  return jaccard(normalizedTitleTokens(a), normalizedTitleTokens(b));
}

/** Similitud entre dos empresas normalizadas. */
export function companySimilarity(a: string | null | undefined, b: string | null | undefined): number {
  if (isUnknownCompany(a) || isUnknownCompany(b)) return 0;
  const na = normalizeCompanyName(a);
  const nb = normalizeCompanyName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const ta = new Set(na.split(' '));
  const tb = new Set(nb.split(' '));
  const jac = jaccard(ta, tb);
  const contains = na.includes(nb) || nb.includes(na);
  return Math.max(jac, contains ? 0.85 : 0);
}

function descriptionShingles(summary: string | null | undefined): { uni: Set<string>; bi: Set<string> } {
  const tokens = tokenize(summary || '').filter((t) => t.length >= 3).slice(0, 400);
  const uni = new Set(tokens);
  const bi = new Set<string>();
  for (let i = 0; i < tokens.length - 1; i++) bi.add(`${tokens[i]} ${tokens[i + 1]}`);
  return { uni, bi };
}

/** Similitud textual de descripciones (0..1) o null si no hay texto suficiente para comparar. */
export function descriptionSimilarity(a: string | null | undefined, b: string | null | undefined): number | null {
  const la = (a || '').trim().length;
  const lb = (b || '').trim().length;
  if (la < 80 || lb < 80) return null;
  const sa = descriptionShingles(a);
  const sb = descriptionShingles(b);
  if (sa.uni.size < 8 || sb.uni.size < 8) return null;
  const uni = jaccard(sa.uni, sb.uni);
  const bi = sa.bi.size > 0 && sb.bi.size > 0 ? jaccard(sa.bi, sb.bi) : uni;
  return Math.min(1, 0.45 * uni + 0.55 * bi);
}

function locationSimilarity(a: string | null | undefined, b: string | null | undefined, modA?: string | null, modB?: string | null): number {
  if (modA === 'Remoto' && modB === 'Remoto') return 1;
  const na = normalizeText(a || '');
  const nb = normalizeText(b || '');
  if (!na || !nb || /sin especificar|no especificada/.test(na) || /sin especificar|no especificada/.test(nb)) return 0.5;
  const ta = new Set(tokenize(`${na} ${mapRegionCommune(a).region || ''}`, 2));
  const tb = new Set(tokenize(`${nb} ${mapRegionCommune(b).region || ''}`, 2));
  for (const t of ta) if (tb.has(t)) return 1;
  const ra = mapRegionCommune(a).region;
  const rb = mapRegionCommune(b).region;
  if (ra && rb && normalizeText(ra) === normalizeText(rb)) return 0.8;
  return 0;
}

function dateSimilarity(a: string | null | undefined, b: string | null | undefined): number {
  const ta = a ? Date.parse(a) : NaN;
  const tb = b ? Date.parse(b) : NaN;
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return 0.5;
  const days = Math.abs(ta - tb) / 86400000;
  if (days <= 21) return 1;
  if (days <= 45) return 0.6;
  return 0.2;
}

interface ComparableJob {
  title?: string | null;
  company?: string | null;
  summary?: string | null;
  location?: string | null;
  modality?: string | null;
  published_at?: string | null;
  platform?: string | null;
  source_job_id?: string | null;
}

export interface DuplicateEvaluation {
  confidence: number;
  highConfidence: boolean;
  reasons: string[];
  titleSim: number;
  companySim: number;
  descSim: number | null;
}

/** Compara dos ofertas y decide si son la misma vacante con alta confianza. */
export function evaluateDuplicatePair(a: ComparableJob, b: ComparableJob): DuplicateEvaluation {
  // Identificador propio de la plataforma: misma plataforma + mismo id => misma oferta
  if (a.source_job_id && b.source_job_id && a.source_job_id === b.source_job_id && a.platform === b.platform) {
    return { confidence: 1, highConfidence: true, reasons: ['Mismo identificador interno de la plataforma'], titleSim: 1, companySim: 1, descSim: null };
  }

  const titleSim = titleSimilarity(a.title, b.title);
  const companySim = companySimilarity(a.company, b.company);
  const companyKnown = !isUnknownCompany(a.company) && !isUnknownCompany(b.company);
  const descSim = descriptionSimilarity(a.summary, b.summary);
  const locSim = locationSimilarity(a.location, b.location, a.modality || parseModality(a.summary || ''), b.modality || parseModality(b.summary || ''));
  const dateSim = dateSimilarity(a.published_at || parsePublishedDate(a.summary || ''), b.published_at || parsePublishedDate(b.summary || ''));

  let confidence: number;
  if (descSim !== null) {
    confidence = companyKnown
      ? 0.28 * companySim + 0.30 * titleSim + 0.25 * descSim + 0.10 * locSim + 0.07 * dateSim
      : 0.50 * titleSim + 0.35 * descSim + 0.10 * locSim + 0.05 * dateSim;
  } else {
    confidence = companyKnown
      ? 0.40 * companySim + 0.42 * titleSim + 0.10 * locSim + 0.08 * dateSim
      : 0.75 * titleSim + 0.15 * locSim + 0.10 * dateSim;
  }
  confidence = Math.max(0, Math.min(1, confidence));

  let highConfidence = false;
  const reasons: string[] = [];
  const titleOk = titleSim >= 0.6;
  if (companyKnown && companySim >= 0.85 && titleOk) {
    if (descSim !== null) {
      highConfidence = descSim >= 0.55 && confidence >= 0.75;
    } else {
      // Sin descripción comparable: solo fusionar títulos prácticamente idénticos
      highConfidence = titleSim >= 0.85 && confidence >= 0.78;
    }
  } else if (!companyKnown) {
    highConfidence = titleSim >= 0.85 && descSim !== null && descSim >= 0.72 && locSim >= 0.8 && confidence >= 0.82;
  }

  if (companyKnown && companySim >= 0.85) reasons.push('Empresa coincidente');
  if (titleSim >= 0.6) reasons.push(`Título equivalente (${Math.round(titleSim * 100)}% de similitud)`);
  if (descSim !== null && descSim >= 0.55) reasons.push(`Descripción similar (${Math.round(descSim * 100)}%)`);
  if (locSim >= 0.8) reasons.push('Ubicación compatible');
  if (dateSim >= 0.6) reasons.push('Fecha de publicación cercana');

  // Las cadenas publican el mismo texto para varias sucursales y jornadas.
  if (a.platform === b.platform && (a.platform === 'Indeed' || a.platform === 'Computrabajo')
      && a.source_job_id && b.source_job_id && a.source_job_id !== b.source_job_id
      && ((a.title || '').trim().toLowerCase() !== (b.title || '').trim().toLowerCase()
          || (a.location || '').trim().toLowerCase() !== (b.location || '').trim().toLowerCase())) {
    highConfidence = false;
    reasons.push('Avisos distintos del mismo portal con título o ubicación diferente');
  }

  return { confidence, highConfidence, reasons, titleSim, companySim, descSim };
}

/**
 * Busca en la base de datos una oferta canónica equivalente con alta confianza.
 * Las coincidencias dudosas devuelven null y se mantienen separadas.
 */
export async function findBestDuplicate(
  db: any,
  job: ComparableJob
): Promise<{ canonical: JobRecord; confidence: number; reasons: string[] } | null> {
  if (job.source_job_id) {
    const sameSource = await db.get(
      `SELECT * FROM job_offers WHERE platform = ? AND source_job_id = ? AND is_duplicate = 0 LIMIT 1`,
      [job.platform || '', job.source_job_id]
    );
    if (sameSource) {
      return { canonical: sameSource as JobRecord, confidence: 1, reasons: ['Mismo identificador interno de la plataforma'] };
    }
  }

  const candidates: JobRecord[] = await db.all(
    `SELECT * FROM job_offers
     WHERE COALESCE(is_duplicate, 0) = 0
       AND created_at >= datetime('now', '-60 days')
     ORDER BY created_at DESC LIMIT 600`
  );
  if (!candidates.length) return null;

  let best: { canonical: JobRecord; confidence: number; reasons: string[]; high: boolean } | null = null;
  for (const candidate of candidates) {
    const evalResult = evaluateDuplicatePair(job, {
      title: candidate.title,
      company: candidate.company,
      summary: candidate.summary,
      location: candidate.location,
      modality: candidate.modality,
      published_at: candidate.published_at,
      platform: candidate.platform,
      source_job_id: candidate.source_job_id,
    });
    if (!evalResult.highConfidence) continue;
    if (!best || evalResult.confidence > best.confidence) {
      best = {
        canonical: candidate,
        confidence: evalResult.confidence,
        reasons: evalResult.reasons,
        high: evalResult.highConfidence,
      };
    }
  }
  if (!best) return null;
  return { canonical: best.canonical, confidence: Number(best.confidence.toFixed(3)), reasons: best.reasons };
}

/** Resumen de portales donde aparece una oferta agrupada (usado por el frontend). */
export function summarizeDuplicateLinks(canonical: JobRecord, duplicates: JobRecord[]): Array<{ platform: string; url: string; id: number }> {
  const links = [{ platform: canonical.platform, url: canonical.url, id: canonical.id }];
  for (const dup of duplicates) {
    links.push({ platform: dup.platform, url: dup.url, id: dup.id });
  }
  return links;
}

/** Punto de entrada auxiliar para pruebas: evalúa un payload contra un registro. */
export function evaluatePayloadAgainstRecord(payload: JobOfferPayload, record: JobRecord): DuplicateEvaluation {
  return evaluateDuplicatePair(payload, {
    title: record.title,
    company: record.company,
    summary: record.summary,
    location: record.location,
    modality: record.modality,
    published_at: record.published_at,
    platform: record.platform,
    source_job_id: record.source_job_id,
  });
}

void truncate;
void safeJsonParse;
