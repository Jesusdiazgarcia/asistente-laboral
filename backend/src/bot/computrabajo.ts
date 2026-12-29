import { portalLink } from './portalLinks';
import { saveJobOffersBatch } from './jobStorage';
import { PortalResponseError, safeGoto, sleep, shouldKeepSearching } from './scraperUtils';
import { getRandomDelay, checkForCaptcha } from './botHelpers';
import { runBot, type ScrapeAction } from './botRunner';
import { enrichJobsConcurrently } from './botFetch';
import { logApplicationEvent } from '../db';
import { truncate } from '../utils/text';
import type { JobOfferPayload } from '../types';

/** Lógica específica de extracción para Computrabajo (DOM + detalle JSON-LD). */
const scrapeComputrabajo: ScrapeAction = async ({ page, keyword, db, searchStartTime, aiInstructions, stats, maxPages, shouldStop }) => {
  if (!page) return;
  let pageNum = 1;
  let hasMorePages = true;

  while (hasMorePages && pageNum <= maxPages) {
    if (shouldStop() || !shouldKeepSearching(searchStartTime)) break;

    const searchTerm = encodeURIComponent(keyword.trim().replace(/\s+/g, '-'));
    const url = pageNum === 1
      ? `https://cl.computrabajo.com/trabajo-de-${searchTerm}`
      : `https://cl.computrabajo.com/trabajo-de-${searchTerm}?p=${pageNum}`;

    console.log(`[Computrabajo] "${keyword}" — Página ${pageNum}...`);

    try {
      await safeGoto(page, url);
      if (await checkForCaptcha(page)) {
        stats.blocked = 'El portal solicita una verificación. Búsqueda detenida.';
        stats.errors++;
        console.log('[Computrabajo] ⚠️ CAPTCHA/bloqueo detectado. Se omite esta palabra clave sin insistir.');
        await logApplicationEvent(keyword, 'Computrabajo', 'Aviso', 'CAPTCHA detectado; búsqueda omitida');
        return;
      }

      // Tolerancia a cambios de estructura: esperar selector principal o un contenedor genérico
      const hasCards = await page.waitForSelector('.box_offer, article.box_offer, main', { timeout: 20000 }).then(() => true).catch(() => false);
      if (!hasCards) {
        console.log(`[Computrabajo] "${keyword}": sin resultados o estructura no reconocida.`);
        break;
      }
      await sleep(getRandomDelay(1200, 2600));

      const rawJobs = await page.$$eval('.box_offer', (nodes) => nodes.map((n) => {
        const root = n as HTMLElement;
        const link = n.querySelector('a[href*="/ofertas-de-trabajo/oferta-de-trabajo-"]');
        const titleNode = n.querySelector('h2 a, h2, .title_offer, a');
        const companyNode = n.querySelector('.fs16.fc_base, .empresa, .fc_base, [class*="company"]');
        const summaryNode = n.querySelector('p, .text_snipet');
        const text = root.innerText || '';

        const extractLocation = (): string => {
          const candidates = root.querySelectorAll('[class*="location"], [data-location], .fc_silver');
          for (const el of candidates) {
            const attr = el.getAttribute('data-location');
            if (attr && attr.trim().length > 2) return attr.trim();
            const lines = ((el as HTMLElement).innerText || '').split(/[\n·]+/).map((s) => s.trim()).filter(Boolean);
            for (const line of lines) {
              if (line.length < 3) continue;
              if (/\$|CLP|pesos|publicada|hace \d|hoy|ayer|ahora|solicitar|ver mapa|cerrar|salario|jornada/i.test(line)) continue;
              return line;
            }
          }
          return '';
        };

        return {
          title: titleNode ? ((titleNode as HTMLElement).innerText || '').trim() : 'Sin título',
          url: link ? (link as HTMLAnchorElement).href : null,
          company: companyNode ? ((companyNode as HTMLElement).innerText || '').trim() : 'Empresa Oculta',
          location: extractLocation(),
          summary: summaryNode ? ((summaryNode as HTMLElement).innerText || '').trim() : '',
          cardText: text.slice(0, 800),
        };
      }));

      const baseJobs: JobOfferPayload[] = rawJobs
        .filter((job) => portalLink(job.url)?.platform === 'Computrabajo' && job.title !== 'Sin título')
        .map((job) => ({
          title: job.title,
          company: job.company,
          url: job.url as string,
          platform: 'Computrabajo',
          location: job.location || 'Sin especificar',
          // La tarjeta puede incluir sueldo/modalidad/fecha además del resumen
          summary: truncate([job.summary, job.cardText].filter(Boolean).join('\n'), 1500),
          source_job_id: portalLink(job.url)?.id ?? null,
        }));

      console.log(`[Computrabajo] "${keyword}" pág ${pageNum} → ${baseJobs.length} ofertas.`);
      if (baseJobs.length === 0) {
        hasMorePages = false;
        break;
      }

      // Enriquecer con la ficha completa (máx. 8 por página) usando JSON-LD público
      const jobs = await enrichJobsConcurrently(baseJobs, 8);

      const saved = await saveJobOffersBatch(db, jobs, aiInstructions);
      stats.jobsFound += jobs.length;
      stats.jobsNew += saved.saved;
      stats.duplicates += saved.duplicates;
      stats.discarded += saved.discarded;

      if (pageNum >= maxPages || shouldStop()) break;
      const nextBtn = await page.$('a[rel="next"], .siguiente a, ul.pagination li:last-child a, a[aria-label*="Siguiente"]');
      if (nextBtn) {
        const isDisabled = await nextBtn.evaluate((el) => el.classList.contains('disabled') || el.getAttribute('aria-disabled') === 'true' || !(el as HTMLAnchorElement).href);
        if (isDisabled) hasMorePages = false;
        else {
          pageNum++;
          await sleep(getRandomDelay(1500, 3000));
        }
      } else {
        hasMorePages = false;
      }
    } catch (err: any) {
      if (err instanceof PortalResponseError) stats.blocked = err.message;
      stats.errors++;
      console.error(`[Computrabajo] Error en página ${pageNum}:`, err?.message || err);
      await logApplicationEvent(keyword, 'Computrabajo', 'Error', err?.message || 'Error de página');
      break;
    }
  }

  console.log(`[Computrabajo] "${keyword}" — Terminado (${pageNum} página(s)).`);
};

/** Ejecuta el bot de scraping para Computrabajo. */
export async function runComputrabajoBot(): Promise<void> {
  await runBot('Computrabajo', scrapeComputrabajo, { needsBrowser: true });
}
