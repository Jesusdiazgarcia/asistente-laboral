import { saveJobOffersBatch } from './jobStorage';
import { safeGoto, sleep } from './scraperUtils';
import { getRandomDelay, checkForCaptcha } from './botHelpers';
import { runBot, type ScrapeAction } from './botRunner';
import { logApplicationEvent } from '../db';
import type { JobOfferPayload } from '../types';

/** Normaliza campos heterogéneos de la oferta de Trabajando.cl. */
function mapTrabajandoOffer(offer: any): JobOfferPayload | null {
  const id = offer?.idOferta ?? offer?.id ?? offer?.idAviso;
  const title = offer?.nombreCargo || offer?.cargo || offer?.titulo || '';
  if (!id || !title) return null;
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
    offer?.descripcionCargo, offer?.resumen, offer?.funciones, offer?.requisitos,
    offer?.descripcion, offer?.detalle,
  ].filter((p) => typeof p === 'string' && p.trim().length > 0);
  const summary = descriptionParts.join('\n').slice(0, 20000);
  return {
    title,
    company: offer?.nombreEmpresa || offer?.empresa || 'Empresa Oculta',
    url: `https://www.trabajando.cl/empleos/ofertas/${id}`,
    platform: 'Trabajando',
    location: typeof location === 'string' ? location : 'Sin especificar',
    summary,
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
      const url = pageNum === 1
        ? `https://www.trabajando.cl/trabajo-empleo?q=${encodeURIComponent(keyword)}`
        : `https://www.trabajando.cl/trabajo-empleo?q=${encodeURIComponent(keyword)}&pagina=${pageNum}`;
      console.log(`[Trabajando] "${keyword}" — Página ${pageNum}...`);
      await safeGoto(page, url);

      for (let i = 0; i < 15; i++) {
        if (apiResponseData?.ofertas) break;
        if (shouldStop()) break;
        await sleep(1000);
      }

      if (!apiResponseData?.ofertas || !Array.isArray(apiResponseData.ofertas) || apiResponseData.ofertas.length === 0) {
        if (await checkForCaptcha(page)) {
          stats.errors++;
          console.log('[Trabajando] ⚠️ CAPTCHA/bloqueo detectado. Se omite esta palabra clave.');
          await logApplicationEvent(keyword, 'Trabajando', 'Aviso', 'CAPTCHA detectado; búsqueda omitida');
        } else {
          console.log(`[Trabajando] "${keyword}": sin resultados en página ${pageNum}.`);
        }
        break;
      }

      const jobs = (apiResponseData.ofertas as any[])
        .map(mapTrabajandoOffer)
        .filter((j): j is JobOfferPayload => j !== null);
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
