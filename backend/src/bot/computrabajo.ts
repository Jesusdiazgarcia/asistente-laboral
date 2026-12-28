import { saveJobOffersBatch } from './jobStorage';
import { safeGoto, sleep, shouldKeepSearching, waitForResults } from './scraperUtils';
import { getRandomDelay, checkForCaptcha } from './botHelpers';
import { runBot, ScrapeAction } from './botRunner';

/**
 * Lógica específica de extracción para Computrabajo.
 */
const scrapeComputrabajo: ScrapeAction = async ({ page, context, keyword, db, searchStartTime, aiInstructions }) => {
  let pageNum = 1;
  let hasMorePages = true;

  let apiResponseData: any[] = [];
  
  // Interceptación Stealth de Red para el Server-Side Rendering de Next.js
  page.on('response', async response => {
    const url = response.url();
    if (url.includes('/_next/data/') && url.includes('.json')) {
      try {
        const json = await response.json();
        if (json.pageProps && json.pageProps.model) {
           apiResponseData.push(json);
        }
      } catch (e) {
        // Ignorar
      }
    }
  });

  // Paginación: recorre las páginas de resultados de la palabra clave
  while (hasMorePages) {
    if (!shouldKeepSearching(searchStartTime)) {
      break;
    }

    // Formatea la URL según si es la primera página o siguientes
    const searchTerm = keyword.replace(/ /g, '-');
    const url = pageNum === 1
      ? `https://cl.computrabajo.com/trabajo-de-${searchTerm}`
      : `https://cl.computrabajo.com/trabajo-de-${searchTerm}?p=${pageNum}`;

    console.log(`[Computrabajo] "${keyword}" — Página ${pageNum}...`);
    
    try {
      await safeGoto(page, url);

      // Verificación de CAPTCHA
      const hasCaptcha = await checkForCaptcha(page);
      if (hasCaptcha) {
        console.log(`[Computrabajo] ⚠️  CAPTCHA detectado. Esperando 5 minutos...`);
        await sleep(5 * 60 * 1000);
        continue; // En un refactor futuro, esto podría romper el bucle o notificar al botRunner.
      }

      // Espera a que los contenedores de ofertas (.box_offer) se carguen
      await waitForResults(page, '.box_offer', 25000).catch(() => false);
      await sleep(getRandomDelay(2000, 4000));

      // Extracción de datos (Híbrida: SSR JSON / DOM)
      let jobs: any[] = [];
      
      if (apiResponseData.length > 0) {
        console.log(`[Computrabajo] Extrayendo ofertas vía SSR JSON Interceptado (Stealth)`);
        // Omitida lógica de mapeo JSON profunda por seguridad (Next.js payloads cambian seguido)
        // Se preserva el JSON en memoria para análisis avanzado
      }

      // Extracción de DOM (optimizado) como respaldo o principal
      jobs = await page.$$eval('.box_offer', nodes => nodes.map(n => {
        const a = n.querySelector('a');
        const titleNode = n.querySelector('h2, .title_offer, a');
        const companyNode = n.querySelector('.fs16.fc_base, .empresa, .fc_base');
        const summaryNode = n.querySelector('p, .text_snipet');

        // Heurística de ubicación: busca en elementos con clase "location" o en los grises
        // (.fc_silver) y descarta líneas que parezcan salario, fechas o texto irrelevante.
        const extractLocation = (root: Element): string => {
          const candidates = root.querySelectorAll('[class*="location"], [data-location], .fc_silver');
          for (const el of candidates) {
            // Si el elemento expone un atributo data-location, usarlo directamente
            const attr = el.getAttribute('data-location');
            if (attr && attr.trim().length > 2) {
              return attr.trim();
            }
            // Separar por saltos de línea o por "·" (ej: "Hace 2 días · Santiago")
            const lines = (el as HTMLElement).innerText.split(/[\n·]+/).map(s => s.trim()).filter(Boolean);
            for (const line of lines) {
              if (line.length < 3) continue;
              if (/\$|CLP|pesos|publicada|hace \d|hoy|ayer|ahora|solicitar|ver mapa|cerrar/i.test(line)) continue;
              return line;
            }
          }
          return '';
        };

        return {
          title: titleNode ? (titleNode as HTMLElement).innerText.trim() : 'Sin título',
          url: a ? (a as HTMLAnchorElement).href : null,
          company: companyNode ? (companyNode as HTMLElement).innerText.trim() : 'Empresa Oculta',
          location: extractLocation(n),
          summary: summaryNode ? (summaryNode as HTMLElement).innerText.trim() : ''
        };
      }).filter(job => job.url !== null));

      console.log(`[Computrabajo] "${keyword}" pág ${pageNum} → ${jobs.length} ofertas.`);

      // Si no hay ofertas, se llegó al final de los resultados para esta palabra clave
      if (jobs.length === 0) {
        hasMorePages = false;
        break;
      }

      // Enviar ofertas recolectadas al batcher para filtrado IA masivo y guardado
      await saveJobOffersBatch(db, jobs.map((job: any) => ({
        title: job.title,
        company: job.company,
        url: job.url,
        platform: 'Computrabajo',
        location: job.location,
        summary: job.summary,
        aiInstructions: aiInstructions
      })), aiInstructions || '');

      const nextBtn = await page.$('a[rel="next"], .siguiente a, ul.pagination li:last-child a');
      if (nextBtn) {
        pageNum++;
        await sleep(getRandomDelay(1500, 3000));
      } else {
        hasMorePages = false;
      }
    } catch (err: any) {
      console.error(`Error en página ${pageNum}:`, err.message);
      hasMorePages = false;
    }
  }

  console.log(`[Computrabajo] "${keyword}" — Terminado. Total de páginas: ${pageNum}.`);
  if (shouldKeepSearching(searchStartTime)) {
    await sleep(getRandomDelay(2000, 4000));
  }
};

/**
 * Ejecuta el bot de scraping para Computrabajo utilizando el Runner centralizado.
 */
export async function runComputrabajoBot() {
  await runBot('Computrabajo', scrapeComputrabajo);
}
