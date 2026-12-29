import { enrichJobsConcurrently } from './botFetch';
import { stripHtml } from '../utils/text';
import { saveJobOffersBatch } from './jobStorage';
import { PortalResponseError, safeGoto, sleep } from './scraperUtils';
import { getRandomDelay, checkForCaptcha } from './botHelpers';
import { runBot, type ScrapeAction } from './botRunner';
import { logApplicationEvent } from '../db';
import type { JobOfferPayload } from '../types';

/** Normaliza campos heterogéneos de la oferta de Trabajando.cl. */
function mapTrabajandoOffer(offer: any, links: Map<string, string>): JobOfferPayload | null {
  const id = offer?.idOferta ?? offer?.id ?? offer?.idAviso;
  const title = offer?.nombreCargo || offer?.cargo || offer?.titulo || '';
  const url = links.get(String(id));
  if (!id || !title || !url) return null;
  const rawSalary = offer?.salario ?? offer?.renta ?? offer?.sueldo ?? offer?.remuneracion;
  let salaryText: string | null = null;
  if (typeof rawSalary === 'string') salaryText = rawSalary;
  else if (rawSalary && typeof rawSalary === 'object') {
    const min = rawSalary.minimo ?? rawSalary.min ?? rawSalary.desde;
    const max = rawSalary.maximo ?? rawSalary.max ?? rawSalary.hasta;
    if (min || max) salaryText = [min, max].filter(Boolean).join(' - ');
  }
  const rawDate = offer?.fechaPublicacion || offer?.fechaPublicacionOferta || offer?.fecha || offer?.fechaCreacion;
  let publishedAt: string | null = null;
  if (rawDate) {
    const d = new Date(String(rawDate));
    if (!Number.isNaN(d.getTime())) publishedAt = d.toISOString();
  }
  const location = offer?.ubicacion || offer?.comuna || offer?.ciudad || offer?.region || 'Sin especificar';
  const descriptionParts = [
    offer?.descripcionOferta, offer?.descripcionCargo, offer?.resumen, offer?.funciones, offer?.requisitos,
    offer?.descripcion, offer?.detalle,
  ].filter((p) => typeof p === 'string' && p.trim().length > 0);
  const summary = descriptionParts.join('\n').slice(0, 20000);
  return {
    title: stripHtml(title),
    company: offer?.nombreEmpresa || offer?.empresa || 'Empresa Oculta',
    url,
    platform: 'Trabajando',
    location: typeof location === 'string' ? location : 'Sin especificar',
    summary: stripHtml(summary),
    modality: typeof offer?.modalidad === 'string' ? offer.modalidad : (typeof offer?.tipoTrabajo === 'string' ? offer.tipoTrabajo : null),
    contract_type: typeof offer?.tipoContrato === 'string' ? offer.tipoContrato : null,
    workday: typeof offer?.jornada === 'string' ? offer.jornada : (typeof offer?.tipoJornada === 'string' ? offer.tipoJornada : null),
    salary_text: salaryText,
    published_at: publishedAt,
    source_job_id: String(id),
  };
}

/** Lógica de extracción para Trabajando.cl mediante la API pública que usa la web. */
const scrapeTrabajando: ScrapeAction = async ({ page, keyword, db, aiInstructions, stats, maxPages, shouldStop }) => {
  if (!page) return;
  let pageNum = 1;
  let totalFound = 0;
  const seen = new Set<string>();

  while (pageNum <= maxPages) {
    if (shouldStop()) break;
    let apiResponseData: any = null;
    const listener = async (response: any) => {
      if (response.url().includes('/api/searchjob')) {
        try { apiResponseData = await response.json(); } catch { /* respuesta parcial */ }
      }
    };
    page.on('response', listener);

    try {
      const base = 'https://www.trabajando.cl/trabajo-empleo/' + encodeURIComponent(keyword);
      const url = pageNum === 1 ? base : base + '?pagina=' + pageNum;
      console.log(`[Trabajando] "${keyword}" — Página ${pageNum}...`);
      await safeGoto(page, url);

      for (let i = 0; i < 15; i++) {
        if (apiResponseData?.ofertas) break;
        if (shouldStop()) break;
        await sleep(1000);
      }

      if (!apiResponseData?.ofertas || !Array.isArray(apiResponseData.ofertas) || apiResponseData.ofertas.length === 0) {
        if (await checkForCaptcha(page)) {
          stats.blocked = 'El portal solicita una verificación. Búsqueda detenida.';
          stats.errors++;
          console.log('[Trabajando] ⚠️ CAPTCHA/bloqueo detectado. Se omite esta palabra clave.');
          await logApplicationEvent(keyword, 'Trabajando', 'Aviso', 'CAPTCHA detectado; búsqueda omitida');
        } else if (!Array.isArray(apiResponseData?.ofertas) && !shouldStop()) {
          throw new Error('El portal no devolvió una lista de ofertas válida.');
        } else {
          console.log(`[Trabajando] "${keyword}": sin resultados en página ${pageNum}.`);
        }
        break;
      }

      // El enlace real contiene la ruta y el slug del aviso. No construir enlaces con solo el ID.
      const selector = 'a[href*="/trabajo/"]';
      await page.waitForSelector(selector, { state: 'attached', timeout: 8000 });
      const urls = await page.$$eval(selector, nodes => nodes.map(n => (n as HTMLAnchorElement).href));
      const links = new Map<string, string>();
      for (const href of urls) {
        const link = new URL(href);
        const id = link.pathname.match(/\/trabajo\/(\d+)(?:-|$)/)?.[1];
        if (id && link.origin === 'https://www.trabajando.cl') links.set(id, href);
      }
      const listings = (apiResponseData.ofertas as any[])
        .map(offer => mapTrabajandoOffer(offer, links))
        .filter((j): j is JobOfferPayload => j !== null && !seen.has(j.url));
      if (!listings.length && !seen.size) throw new Error('No se encontraron enlaces válidos para los resultados.');
      for (const item of listings) seen.add(item.url);
      const jobs = await enrichJobsConcurrently(listings, 6);
      console.log(`[Trabajando] "${keyword}" pág ${pageNum} → ${jobs.length} ofertas.`);
      if (jobs.length === 0) break;

      const saved = await saveJobOffersBatch(db, jobs, aiInstructions);
      stats.jobsFound += jobs.length;
      stats.jobsNew += saved.saved;
      stats.duplicates += saved.duplicates;
      stats.discarded += saved.discarded;
      totalFound += jobs.length;

      const totalPages = Number(apiResponseData?.totalPaginas ?? apiResponseData?.paginacion?.totalPaginas ?? 0);
      if (pageNum >= maxPages || (totalPages && pageNum >= totalPages) || jobs.length === 0) break;
      pageNum++;
      await sleep(getRandomDelay(1500, 3000));
    } catch (err: any) {
      if (err instanceof PortalResponseError) stats.blocked = err.message;
      stats.errors++;
      console.error(`[Trabajando] Error en página ${pageNum}:`, err?.message || err);
      await logApplicationEvent(keyword, 'Trabajando', 'Error', err?.message || 'Error de página');
      break;
    } finally {
      page.off('response', listener);
    }
  }

  console.log(`[Trabajando] "${keyword}" — Terminado (${totalFound} ofertas).`);
};

/** Ejecuta el bot de scraping para Trabajando.cl. */
export async function runTrabajandoBot(): Promise<void> {
  await runBot('Trabajando', scrapeTrabajando, { needsBrowser: true });
}
