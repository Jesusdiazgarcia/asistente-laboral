import { stripHtml, truncate } from '../utils/text';
import { mapRegionCommune, parseModality, parsePublishedDate } from './jobParser';
import type { JobOfferPayload } from '../types';

const DEFAULT_TIMEOUT_MS = 15000;

/** GET con tiempo máximo y user agent de navegador (para enriquecer fichas de ofertas). */
export async function fetchHtml(url: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<{ status: number; html: string; finalUrl: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'es-CL,es;q=0.9',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    const text = await res.text();
    return { status: res.status, html: text.slice(0, 1_500_000), finalUrl: res.url || url };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Extrae un objeto JSON-LD de tipo JobPosting desde el HTML de una oferta. */
export function extractJsonLdJobPosting(html: string): Record<string, any> | null {
  if (!html) return null;
  const scripts = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi) || [];
  for (const script of scripts) {
    const jsonText = script.replace(/^[\s\S]*?>/, '').replace(/<\/script>$/i, '').trim();
    try {
      const parsed = JSON.parse(jsonText);
      const items = Array.isArray(parsed) ? parsed : parsed?.['@graph'] && Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed];
      for (const item of items) {
        const type = item?.['@type'];
        const types = Array.isArray(type) ? type : [type];
        if (types.some((t) => typeof t === 'string' && t.toLowerCase() === 'jobposting')) {
          return item as Record<string, any>;
        }
      }
    } catch {
      // JSON-LD inválido: continuar
    }
  }
  return null;
}

/** Convierte un monto JSON-LD (valor o rango) a número CLP aproximado. */
function jsonLdSalary(baseSalary: any): { min: number | null; max: number | null; text: string | null } {
  if (!baseSalary) return { min: null, max: null, text: null };
  const value = baseSalary.value;
  let min: number | null = null;
  let max: number | null = null;
  if (typeof value === 'number') { min = max = value; }
  else if (value && typeof value === 'object') {
    const vMin = Number(value.minValue ?? value.value ?? value.maxValue);
    const vMax = Number(value.maxValue ?? value.value ?? value.minValue);
    if (Number.isFinite(vMin)) min = vMin;
    if (Number.isFinite(vMax)) max = vMax;
  }
  const unit = String(baseSalary.unitText || '').toUpperCase();
  if (unit === 'HOUR' && min) { min *= 160; max = (max || min / 160) * 160; }
  if (unit === 'DAY' && min) { min *= 22; max = (max || min / 22) * 22; }
  const fmt = (n: number) => '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  if (min && max && min >= 50000) {
    return { min: Math.round(min), max: Math.round(max), text: min === max ? `${fmt(min)} CLP` : `${fmt(min)} - ${fmt(max)} CLP` };
  }
  return { min: null, max: null, text: null };
}

/**
 * Enriquece una oferta con datos de su página de detalle (JSON-LD JobPosting / meta description).
 * Si la página no responde o no tiene datos, devuelve la oferta original.
 */
export async function enrichJobFromDetail(job: JobOfferPayload): Promise<JobOfferPayload> {
  const res = await fetchHtml(job.url);
  if (!res || res.status !== 200 || !res.html) return job;
  const ld = extractJsonLdJobPosting(res.html);
  if (!ld) {
    const metaDesc = res.html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)?.[1]
      || res.html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)?.[1];
    if (metaDesc && stripHtml(metaDesc).length > (job.summary || '').length + 60) {
      return { ...job, summary: truncate(stripHtml(metaDesc), 20000) };
    }
    return job;
  }
  const description = stripHtml(String(ld.description || ''));
  const salary = jsonLdSalary(ld.baseSalary);
  const loc = ld.jobLocation?.address || ld.jobLocation || {};
  const city = [loc.addressLocality, loc.addressRegion].filter(Boolean).join(', ');
  const remote = String(ld.jobLocationType || '').toUpperCase().includes('TELECOMMUTE');
  const modality = remote ? 'Remoto' : job.modality || null;
  const employmentType = Array.isArray(ld.employmentType) ? ld.employmentType.join(', ') : ld.employmentType;
  const summary = description.length > (job.summary || '').length ? truncate(description, 20000) : job.summary;
  const geo = mapRegionCommune(city);
  return {
    ...job,
    summary,
    company: job.company || ld.hiringOrganization?.name || 'Empresa Oculta',
    location: job.location && job.location !== 'Sin especificar' ? job.location : (city || job.location),
    region: job.region || geo.region,
    commune: job.commune || geo.commune,
    modality: modality || parseModality(summary || ''),
    published_at: job.published_at || (ld.datePosted ? safeIso(ld.datePosted) : parsePublishedDate(summary || '')),
    expires_at: ld.validThrough ? safeIso(ld.validThrough) : job.expires_at || null,
    salary_min: job.salary_min ?? salary.min,
    salary_max: job.salary_max ?? salary.max,
    salary_text: job.salary_text || salary.text,
    contract_type: job.contract_type || (employmentType ? String(employmentType).replace(/_/g, ' ') : null),
    source_job_id: job.source_job_id || String(ld.identifier?.value || ld.identifier || '') || null,
  };
}

function safeIso(value: any): string | null {
  if (!value) return null;
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Enriquece hasta `limit` ofertas en paralelo controlado (3 solicitudes a la vez). */
export async function enrichJobsConcurrently(jobs: JobOfferPayload[], limit = 8): Promise<JobOfferPayload[]> {
  const targets = jobs.slice(0, limit);
  const results: JobOfferPayload[] = [...jobs];
  const chunkSize = 3;
  for (let i = 0; i < targets.length; i += chunkSize) {
    const chunk = targets.slice(i, i + chunkSize);
    const enriched = await Promise.all(chunk.map((job) => enrichJobFromDetail(job).catch(() => job)));
    enriched.forEach((job, idx) => { results[i + idx] = job; });
  }
  return results;
}
