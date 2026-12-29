import { saveJobOffersBatch } from './jobStorage';
import { runBot, type ScrapeAction } from './botRunner';
import { sleep } from './scraperUtils';
import { logApplicationEvent } from '../db';
import { stripHtml, truncate } from '../utils/text';
import { extractTechnologies, parseModality } from './jobParser';
import { enrichJobsConcurrently } from './botFetch';
import type { JobOfferPayload } from '../types';

const API_BASE = 'https://www.getonbrd.com/api/v0';

/** Normaliza la modalidad informada por Get on Board. */
function mapModality(value: unknown): string | null {
  const v = String(value || '').toLowerCase();
  if (!v) return null;
  if (v.includes('hybrid') || v.includes('hibrid')) return 'Híbrido';
  if (v.includes('remote') || v.includes('remot')) return 'Remoto';
  if (v.includes('on-site') || v.includes('onsite') || v.includes('presential') || v.includes('in_person')) return 'Presencial';
  return parseModality(v);
}

/** Obtiene el nombre de una empresa por id (API pública de Get on Board). */
async function fetchCompanyName(id: number | string | undefined, cache: Map<string, string>): Promise<string> {
  if (id === undefined || id === null) return '';
  const key = String(id);
  if (cache.has(key)) return cache.get(key)!;
  let name = '';
  try {
    const res = await fetch(`${API_BASE}/companies/${key}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'AsistenteLaboral/1.0 (uso personal)' },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const json: any = await res.json();
      name = json?.data?.attributes?.name || json?.data?.attributes?.company_name || '';
    }
  } catch {
    // Sin nombre de empresa: se conserva genérico
  }
  cache.set(key, name);
  return name;
}

function mapGetOnBoardJob(item: any, companyName: string): JobOfferPayload | null {
  const id = item?.id;
  const a = item?.attributes || {};
  const title = typeof a.title === 'string' ? a.title.trim() : '';
  if (!id || !title) return null;

  const rawDescription = [a.description, a.projects, a.functions, a.desirable, a.benefits]
    .filter((p) => typeof p === 'string' && p.trim())
    .map((p) => stripHtml(p as string))
    .join('\n\n');
  const modality = mapModality(a.remote_modality) || (a.remote === true ? 'Remoto' : mapModality(a.modality?.data?.attributes?.name || a.modality));
  const cityData = a.location_cities?.data;
  const city = Array.isArray(cityData) && cityData[0]?.attributes?.name ? String(cityData[0].attributes.name) : '';
  const locality = modality === 'Remoto' ? (city || 'Remoto') : (city || 'Sin especificar');
  const url = item?.links?.public_url || `https://www.getonbrd.com/jobs/${id}`;

  const minSalary = Number(a.min_salary);
  const maxSalary = Number(a.max_salary);
  const hasSalary = Number.isFinite(minSalary) && minSalary >= 50000;
  const salaryText = hasSalary
    ? `$${Math.round(minSalary).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${Number.isFinite(maxSalary) && maxSalary > minSalary ? ' - $' + Math.round(maxSalary).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.') : ''} CLP`
    : null;

  let publishedAt: string | null = null;
  if (a.published_at) {
    const n = Number(a.published_at);
    const d = Number.isFinite(n) ? new Date(n > 1e12 ? n : n * 1000) : new Date(String(a.published_at));
    if (!Number.isNaN(d.getTime())) publishedAt = d.toISOString();
  }

  const perks = Array.isArray(a.perks) ? a.perks.map(String) : [];
  return {
    title,
    company: companyName || 'Empresa en Get on Board',
    url,
    platform: 'GetOnBoard',
    location: locality,
    summary: truncate(rawDescription, 20000),
    modality,
    salary_min: hasSalary ? Math.round(minSalary) : null,
    salary_max: hasSalary && Number.isFinite(maxSalary) ? Math.round(maxSalary) : null,
    salary_text: salaryText,
    published_at: publishedAt,
    technologies: extractTechnologies(`${title} ${rawDescription}`),
    benefits: perks.length ? perks : null,
    source_job_id: String(id),
    raw_extra: { getonbrd_id: id, category: a.category_name || null, seniority: a.seniority || null },
  };
}

/** Bot de Get on Board usando su API pública JSON (sin cuenta ni autenticación). */
const scrapeGetOnBoard: ScrapeAction = async ({ keyword, db, aiInstructions, stats, maxPages, shouldStop }) => {
  const companyCache = new Map<string, string>();
  for (let page = 1; page <= maxPages; page++) {
    if (shouldStop()) break;
    try {
      const url = `${API_BASE}/search/jobs?query=${encodeURIComponent(keyword)}&page=${page}&per_page=20`;
      console.log(`[GetOnBoard] "${keyword}" — Página ${page}...`);
      const res = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'AsistenteLaboral/1.0 (uso personal)' },
        signal: AbortSignal.timeout(15000),
      });
      if (res.status === 429) {
        stats.blocked = 'Límite de solicitudes (HTTP 429). Búsqueda detenida.';
        stats.errors++;
        await logApplicationEvent(keyword, 'GetOnBoard', 'Aviso', 'Límite de solicitudes (429); se omite el resto');
        break;
      }
      if (!res.ok) {
        if ([401, 403].includes(res.status)) stats.blocked = `Acceso denegado (HTTP ${res.status}). Búsqueda detenida.`;
        stats.errors++;
        await logApplicationEvent(keyword, 'GetOnBoard', 'Error', `Respuesta HTTP ${res.status}`);
        break;
      }
      const json: any = await res.json();
      const data: any[] = Array.isArray(json?.data) ? json.data : [];
      if (data.length === 0) {
        console.log(`[GetOnBoard] "${keyword}": sin resultados en página ${page}.`);
        break;
      }

      const jobs: JobOfferPayload[] = [];
      for (const item of data) {
        const companyId = item?.attributes?.company?.data?.id;
        const companyName = await fetchCompanyName(companyId, companyCache);
        const mapped = mapGetOnBoardJob(item, companyName);
        if (mapped) jobs.push(mapped);
      }
      console.log(`[GetOnBoard] "${keyword}" pág ${page} → ${jobs.length} ofertas.`);
      // La búsqueda JSON no incluye nombre de empresa ni ciudad: enriquecer algunas fichas con JSON-LD público
      const enriched = await enrichJobsConcurrently(jobs, 8);
      const saved = await saveJobOffersBatch(db, enriched, aiInstructions);
      stats.jobsFound += jobs.length;
      stats.jobsNew += saved.saved;
      stats.duplicates += saved.duplicates;
      stats.discarded += saved.discarded;

      const totalPages = Number(json?.meta?.total_pages ?? json?.meta?.pages ?? 0);
      if (data.length < 20 || (totalPages && page >= totalPages) || shouldStop()) break;
      await sleep(1200);
    } catch (err: any) {
      stats.errors++;
      console.error(`[GetOnBoard] Error en página ${page}:`, err?.message || err);
      await logApplicationEvent(keyword, 'GetOnBoard', 'Error', err?.message || 'Error de solicitud');
      break;
    }
  }
};

/** Ejecuta el bot de Get on Board (sin navegador: API pública JSON). */
export async function runGetOnBoardBot(): Promise<void> {
  await runBot('GetOnBoard', scrapeGetOnBoard, { needsBrowser: false });
}
