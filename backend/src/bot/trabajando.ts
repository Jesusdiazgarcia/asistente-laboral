import { saveJobOffersBatch } from './jobStorage';
import { safeGoto, sleep, shouldKeepSearching } from './scraperUtils';
import { getRandomDelay, checkForCaptcha } from './botHelpers';
import { runBot, ScrapeAction } from './botRunner';

/**
 * Lógica específica de extracción para Trabajando.com mediante interceptación de API.
 */
const scrapeTrabajando: ScrapeAction = async ({ page, context, keyword, db, searchStartTime, aiInstructions }) => {
  // Variable para almacenar la respuesta de la API interceptada
  let apiResponseData: any = null;
  
  // Listener para interceptar la respuesta de red de Trabajando.com
  page.on('response', async response => {
    if (response.url().includes('/api/searchjob')) {
      try {
        apiResponseData = await response.json();
      } catch (e) {
        // Ignore partial or aborted requests
      }
    }
  });

  console.log(`[Trabajando] Buscando: "${keyword}"...`);
  
  try {
    // Navega a la página de búsqueda
    await safeGoto(page, `https://www.trabajando.cl/trabajo-empleo?q=${encodeURIComponent(keyword)}`);

    // Wait up to 15 seconds for the API response
    for (let i = 0; i < 15; i++) {
      if (apiResponseData && apiResponseData.ofertas) break;
      await sleep(1000);
    }

    // Si no se capturó la data de la API o está vacía, verifica CAPTCHA o se aborta
    if (!apiResponseData || !apiResponseData.ofertas || apiResponseData.ofertas.length === 0) {
      const hasCaptcha = await checkForCaptcha(page);
      if (hasCaptcha) {
        console.log(`[Trabajando] ⚠️  CAPTCHA detectado. Esperando 5 minutos...`);
        await sleep(5 * 60 * 1000);
        return; // El botRunner se encarga de cerrar el contexto
      }
      console.log(`[Trabajando] No se encontraron resultados para "${keyword}"`);
      console.log(`[Trabajando] "${keyword}" → 0 ofertas encontradas.`);
      return;
    }

    // Extrae ofertas procesando el JSON capturado (no parsea HTML)
    const jobs = apiResponseData.ofertas.map((offer: any) => ({
      title: offer.nombreCargo || 'Sin título',
      company: offer.nombreEmpresa || 'Empresa Oculta',
      url: `https://www.trabajando.cl/empleos/ofertas/${offer.idOferta}`,
      location: offer.ubicacion || 'Sin especificar',
      summary: offer.descripcionCargo || offer.resumen || offer.funciones || ''
    }));

    console.log(`[Trabajando] "${keyword}" → ${jobs.length} ofertas encontradas.`);

    // Enviar todas las ofertas al batcher para filtrado IA masivo y guardado
    await saveJobOffersBatch(db, jobs.map((job: any) => ({
      title: job.title,
      company: job.company,
      url: job.url,
      platform: 'Trabajando',
      location: job.location || 'Sin especificar',
      summary: job.summary,
      aiInstructions: aiInstructions
    })), aiInstructions || '');

    if (shouldKeepSearching(searchStartTime)) {
      await sleep(getRandomDelay(2000, 4000));
    }
  } catch (err: any) {
    console.error(`Error durante búsqueda en Trabajando:`, err.message);
  }
};

/**
 * Ejecuta el bot de scraping para Trabajando.com utilizando el Runner centralizado.
 */
export async function runTrabajandoBot() {
  await runBot('Trabajando', scrapeTrabajando);
}
