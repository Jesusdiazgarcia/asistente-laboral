import { saveJobOffersBatch } from './jobStorage';
import { safeGoto, sleep, shouldKeepSearching, waitForResults } from './scraperUtils';
import { getRandomDelay, checkForCaptcha } from './botHelpers';
import { runBot, ScrapeAction } from './botRunner';

/**
 * Lógica específica de extracción para Indeed.
 */
const scrapeIndeed: ScrapeAction = async ({ page, context, keyword, db, searchStartTime, aiInstructions }) => {
  let apiResponseData: any[] = [];
  
  // Interceptación Stealth de Red para GraphQL o APIs internas de Indeed
  page.on('response', async response => {
    const url = response.url();
    if (url.includes('/graphql') || url.includes('/api/')) {
      try {
        const json = await response.json();
        // Extracción heurística de arreglos de ofertas en el JSON
        const rawString = JSON.stringify(json);
        if (rawString.includes('jobkey') && rawString.includes('company')) {
           apiResponseData.push(json);
        }
      } catch (e) {
        // Ignorar request sin JSON o abortados
      }
    }
  });

  console.log(`[Indeed] Buscando: "${keyword}"...`);
  
  try {
    await safeGoto(page, `https://cl.indeed.com/jobs?q=${encodeURIComponent(keyword)}`);

    // Verificación de CAPTCHA
    const hasCaptcha = await checkForCaptcha(page);
    if (hasCaptcha) {
      console.log(`[Indeed] ⚠️  CAPTCHA detectado. Esperando 5 minutos antes de reintentar...`);
      await sleep(5 * 60 * 1000);
      return; // El botRunner cerrará el contexto y pasará a la siguiente palabra
    }

    // Espera a que la lista de resultados aparezca en el DOM
    const foundResults = await waitForResults(page, '.job_seen_beacon, .jobsearch-ResultsList', 25000);
    if (!foundResults) {
      console.log(`[Indeed] No se encontraron resultados para "${keyword}"`);
    }

    await sleep(getRandomDelay(2000, 4000));

    // Extracción de datos (Híbrida: Red / DOM)
    let jobs: any[] = [];
    
    if (apiResponseData.length > 0) {
      console.log(`[Indeed] Extrayendo ofertas vía API Interceptada (Stealth)`);
      // Lógica heurística para encontrar objetos que parezcan trabajos en respuestas GraphQL
      const stringified = JSON.stringify(apiResponseData);
      const regexTitle = /"title":"([^"]+)"/g;
      const regexCompany = /"companyName":"([^"]+)"/g;
      // Extraemos algunos, pero para un bot robusto, mezclar con extracción de DOM es mejor
      // (Omitida lógica compleja JSON profunda, priorizando DOM si la API falla)
    }

    // Extracción de DOM (optimizado) como respaldo o principal
    jobs = await page.$$eval('.job_seen_beacon', nodes => nodes.map(n => {
      const titleNode = n.querySelector('h2 a span, .jcs-JobTitle span');
      const linkNode = n.querySelector('h2 a, .jcs-JobTitle');
      const companyNode = n.querySelector('[data-testid="company-name"], .companyName');
      const summaryNode = n.querySelector('.job-snippet, [data-testid="jobsnippet_footer"]');
      const locationNode = n.querySelector('[data-testid="text-location"], .companyLocation');
      return {
        title: titleNode ? (titleNode as HTMLElement).innerText.trim() : 'Sin título',
        url: linkNode ? (linkNode as HTMLAnchorElement).href : null,
        company: companyNode ? (companyNode as HTMLElement).innerText.trim() : 'Empresa Oculta',
        location: locationNode ? (locationNode as HTMLElement).innerText.trim() : '',
        summary: summaryNode ? (summaryNode as HTMLElement).innerText.trim() : ''
      };
    }).filter(job => job.url !== null));

    console.log(`[Indeed] "${keyword}" → ${jobs.length} ofertas encontradas.`);

    // Enviar ofertas recolectadas al batcher para filtrado IA masivo y guardado
    await saveJobOffersBatch(db, jobs.map((job: any) => ({
      title: job.title,
      company: job.company,
      url: job.url,
      platform: 'Indeed',
      location: job.location,
      summary: job.summary,
      aiInstructions: aiInstructions
    })), aiInstructions || '');

    if (shouldKeepSearching(searchStartTime)) {
      await sleep(getRandomDelay(2000, 4000));
    }
  } catch (err: any) {
    console.error(`Error durante búsqueda en Indeed:`, err.message);
  }
};

/**
 * Ejecuta el bot de scraping para Indeed utilizando el Runner centralizado.
 */
export async function runIndeedBot() {
  await runBot('Indeed', scrapeIndeed);
}
