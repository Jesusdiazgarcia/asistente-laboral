import { saveJobOffersBatch } from './jobStorage';
import { PortalResponseError, safeGoto, sleep } from './scraperUtils';
import { getRandomDelay, checkForCaptcha } from './botHelpers';
import { runBot, type ScrapeAction } from './botRunner';
import { enrichJobsConcurrently } from './botFetch';
import { logApplicationEvent } from '../db';
import { parsePublishedDate } from './jobParser';
import type { JobOfferPayload } from '../types';

/** Lógica de extracción para Chiletrabajos.cl (página pública de búsqueda). */
const scrapeChiletrabajos: ScrapeAction = async ({ page, keyword, db, aiInstructions, stats, maxPages, shouldStop }) => {
  if (!page) return;
  let currentUrl = `https://www.chiletrabajos.cl/encuentra-un-empleo?2=${encodeURIComponent(keyword)}`;
  let pageNum = 1;
  const visited = new Set<string>();

  while (pageNum <= maxPages && currentUrl && !visited.has(currentUrl)) {
    if (shouldStop()) break;
    visited.add(currentUrl);
    console.log(`[Chiletrabajos] "${keyword}" — Página ${pageNum}...`);

    try {
      await safeGoto(page, currentUrl);
      if (await checkForCaptcha(page)) {
        stats.blocked = 'El portal solicita una verificación. Búsqueda detenida.';
        stats.errors++;
        console.log('[Chiletrabajos] ⚠️ CAPTCHA/bloqueo detectado. Se omite esta palabra clave.');
        await logApplicationEvent(keyword, 'Chiletrabajos', 'Aviso', 'CAPTCHA detectado; búsqueda omitida');
        return;
      }

      const hasItems = await page.waitForSelector('.job-item, .job-item h2 a', { timeout: 20000 }).then(() => true).catch(() => false);
      if (!hasItems) {
        console.log(`[Chiletrabajos] "${keyword}": sin resultados o estructura no reconocida.`);
        break;
      }
      await sleep(getRandomDelay(1000, 2200));

      const rawJobs = await page.$$eval('.job-item', (nodes) => nodes.map((n) => {
        const root = n as HTMLElement;
        const titleLink = n.querySelector('h2.title a, h2 a, a.font-weight-bold');
        const metas = Array.from(n.querySelectorAll('h3.meta'));
        const companyMeta = metas[0] as HTMLElement | undefined;
        const dateMeta = metas[1] as HTMLElement | undefined;
        const locationLink = n.querySelector('h3.meta a[href*="/ciudad/"], h3.meta a');
        const descriptionNode = n.querySelector('.description');
        const benefits = Array.from(n.querySelectorAll('.icon-beneficio[title]')).map((el) => el.getAttribute('title') || '').filter(Boolean);
        const onClick = n.querySelector('[onclick*="window.location.href"]')?.getAttribute('onclick') || '';
        const match = onClick.match(/window\.location\.href='([^']+)'/);
        const url = titleLink ? (titleLink as HTMLAnchorElement).href : (match ? match[1] : null);
        // Empresa: texto del primer meta antes del enlace de ciudad
        let company = '';
        if (companyMeta) {
          const clone = companyMeta.cloneNode(true) as HTMLElement;
          clone.querySelectorAll('a').forEach((a) => a.remove());
          company = (clone.innerText || clone.textContent || '').replace(/^[\s,·-]+|[\s,·-]+$/g, '').trim();
        }
        const description = descriptionNode
          ? ((descriptionNode as HTMLElement).innerText || '').replace(/Ver\s*m[aá]s\s*$/i, '').trim()
          : '';
        return {
          title: titleLink ? ((titleLink as HTMLElement).innerText || '').trim() : 'Sin título',
          url,
          company,
          location: locationLink ? ((locationLink as HTMLElement).innerText || '').trim() : '',
          dateText: dateMeta ? ((dateMeta as HTMLElement).innerText || '').trim() : '',
          summary: description,
          benefits,
        };
      }));

      const baseJobs: JobOfferPayload[] = rawJobs
        .filter((job) => job.url && job.title && job.title !== 'Sin título')
        .map((job) => {
          const idMatch = (job.url as string).match(/-(\d{5,})(?:[/?#]|$)/);
          return {
            title: job.title,
            company: job.company || 'Empresa Oculta',
            url: job.url as string,
            platform: 'Chiletrabajos',
            location: job.location || 'Sin especificar',
            summary: job.summary,
            published_at: parsePublishedDate(job.dateText),
            benefits: job.benefits,
            source_job_id: idMatch ? idMatch[1] : null,
          };
        });

      console.log(`[Chiletrabajos] "${keyword}" pág ${pageNum} → ${baseJobs.length} ofertas.`);
      if (baseJobs.length === 0) break;

      const jobs = await enrichJobsConcurrently(baseJobs, 6);
      const saved = await saveJobOffersBatch(db, jobs, aiInstructions);
      stats.jobsFound += jobs.length;
      stats.jobsNew += saved.saved;
      stats.duplicates += saved.duplicates;
      stats.discarded += saved.discarded;

      // Paginación: buscar siguiente enlace real en el paginador
      const nextUrl = await page.evaluate(() => {
        const selectors = [
          '.pagination a[rel="next"]', 'a[rel="next"]', 'ul.pagination a.next',
          '.paginador a.next', 'a[aria-label*="Siguiente"]', '.pagination li:last-child a',
        ];
        for (const selector of selectors) {
          const el = document.querySelector(selector) as HTMLAnchorElement | null;
          if (el && el.href && !el.classList.contains('disabled') && /pagina=|page=|\?p=|\/encuentra-un-empleo\/\d+/.test(el.href)) {
            return el.href;
          }
        }
        return null;
      }).catch(() => null);

      if (!nextUrl || shouldStop()) break;
      currentUrl = nextUrl;
      pageNum++;
      await sleep(getRandomDelay(1500, 2800));
    } catch (err: any) {
      if (err instanceof PortalResponseError) stats.blocked = err.message;
      stats.errors++;
      console.error(`[Chiletrabajos] Error en página ${pageNum}:`, err?.message || err);
      await logApplicationEvent(keyword, 'Chiletrabajos', 'Error', err?.message || 'Error de página');
      break;
    }
  }
};

/** Ejecuta el bot de scraping para Chiletrabajos.cl. */
export async function runChiletrabajosBot(): Promise<void> {
  await runBot('Chiletrabajos', scrapeChiletrabajos, { needsBrowser: true });
}
