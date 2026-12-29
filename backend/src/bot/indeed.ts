import { portalLink } from './portalLinks';
import { saveJobOffersBatch } from './jobStorage';
import { PortalResponseError, safeGoto, sleep } from './scraperUtils';
import { getRandomDelay, checkForCaptcha } from './botHelpers';
import { runBot, type ScrapeAction } from './botRunner';
import { logApplicationEvent } from '../db';
import type { JobOfferPayload } from '../types';

/** Lógica específica de extracción para Indeed (paginación con el parámetro start). */
const scrapeIndeed: ScrapeAction = async ({ page, keyword, db, searchStartTime, aiInstructions, stats, maxPages, shouldStop }) => {
  if (!page) return;

  for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
    if (shouldStop()) break;
    const start = (pageNum - 1) * 10;
    const url = `https://cl.indeed.com/jobs?q=${encodeURIComponent(keyword)}${start > 0 ? `&start=${start}` : ''}`;
    console.log(`[Indeed] "${keyword}" — Página ${pageNum}...`);

    try {
      await safeGoto(page, url);
      if (await checkForCaptcha(page)) {
        stats.blocked = 'El portal solicita una verificación. Búsqueda detenida.';
        stats.errors++;
        console.log('[Indeed] ⚠️ CAPTCHA/bloqueo detectado. Se omite esta palabra clave sin insistir.');
        await logApplicationEvent(keyword, 'Indeed', 'Aviso', 'CAPTCHA detectado; búsqueda omitida');
        return;
      }

      const foundResults = await page.waitForSelector('.job_seen_beacon, .jobsearch-ResultsList, [data-testid="slider_container"]', { timeout: 20000 })
        .then(() => true)
        .catch(() => false);
      if (!foundResults) {
        console.log(`[Indeed] "${keyword}": sin resultados en página ${pageNum}.`);
        break;
      }
      await sleep(getRandomDelay(1200, 2600));

      const rawJobs = await page.$$eval('.job_seen_beacon, [data-testid="slider_container"]', (nodes) => nodes.map((n) => {
        const titleNode = n.querySelector('h2 a span, .jcs-JobTitle span, h2 a');
        const linkNode = n.querySelector('h2 a, .jcs-JobTitle, a[data-jk]');
        const companyNode = n.querySelector('[data-testid="company-name"], .companyName');
        const summaryNode = n.querySelector('.job-snippet, [data-testid="jobsnippet_footer"]');
        const locationNode = n.querySelector('[data-testid="text-location"], .companyLocation');
        const salaryNode = n.querySelector('[data-testid="attribute_snippet_testid"], .salary-snippet-container, .metadata.salary-snippet-container');
        const dateNode = n.querySelector('[data-testid="myJobsStateDate"], .date, span.date');
        const attrNodes = Array.from(n.querySelectorAll('[data-testid="attribute_snippet_testid"]')).map((el) => (el as HTMLElement).innerText.trim());
        const key = linkNode?.getAttribute('data-jk') || n.querySelector('[data-jk]')?.getAttribute('data-jk');
        const href = key && /^[a-f0-9]{16}$/i.test(key)
          ? 'https://cl.indeed.com/viewjob?jk=' + key
          : linkNode ? (linkNode as HTMLAnchorElement).href : null;
        return {
          title: titleNode ? ((titleNode as HTMLElement).innerText || '').trim() : 'Sin título',
          url: href,
          company: companyNode ? ((companyNode as HTMLElement).innerText || '').trim() : 'Empresa Oculta',
          location: locationNode ? ((locationNode as HTMLElement).innerText || '').trim() : '',
          summary: summaryNode ? ((summaryNode as HTMLElement).innerText || '').trim() : '',
          salaryText: salaryNode ? ((salaryNode as HTMLElement).innerText || '').trim() : '',
          dateText: dateNode ? ((dateNode as HTMLElement).innerText || '').trim() : '',
          attributes: attrNodes,
        };
      }));

      const jobs: JobOfferPayload[] = rawJobs
        .filter((job) => portalLink(job.url)?.platform === 'Indeed' && job.title && job.title !== 'Sin título')
        .map((job) => {
          const link = portalLink(job.url)!;
          const extraText = [job.salaryText, job.dateText, ...job.attributes].filter(Boolean).join(' · ');
          return {
            title: job.title,
            company: job.company,
            url: link.url,
            platform: 'Indeed',
            location: job.location || 'Sin especificar',
            summary: [job.summary, extraText].filter(Boolean).join('\n'),
            salary_text: job.salaryText || null,
            published_at: null,
            source_job_id: link.id,
          };
        });

      console.log(`[Indeed] "${keyword}" pág ${pageNum} → ${jobs.length} ofertas.`);
      if (jobs.length === 0) break;

      const saved = await saveJobOffersBatch(db, jobs, aiInstructions);
      stats.jobsFound += jobs.length;
      stats.jobsNew += saved.saved;
      stats.duplicates += saved.duplicates;
      stats.discarded += saved.discarded;

      if (jobs.length < 10 || shouldStop()) break;
      await sleep(getRandomDelay(1500, 3000));
    } catch (err: any) {
      if (err instanceof PortalResponseError) stats.blocked = err.message;
      stats.errors++;
      console.error(`[Indeed] Error en página ${pageNum}:`, err?.message || err);
      await logApplicationEvent(keyword, 'Indeed', 'Error', err?.message || 'Error de página');
      break;
    }
  }
};

/** Ejecuta el bot de scraping para Indeed. */
export async function runIndeedBot(): Promise<void> {
  await runBot('Indeed', scrapeIndeed, { needsBrowser: true });
}
