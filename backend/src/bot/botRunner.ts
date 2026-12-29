import { buildCandidateContext } from '../candidate';
import { relatedRoles, relatedSearches } from '../opportunities';
import { chromium } from 'playwright';
import type { Browser, Page, BrowserContext } from 'playwright';
import { getDb, logApplicationEvent } from '../db';
import { sleep, shouldKeepSearching, DEFAULT_SEARCH_DURATION_MS } from './scraperUtils';
import { getRandomDelay } from './botHelpers';
import { updateBotStatus } from './botStatus';
import { redactSensitive } from '../utils/security';
import { emitEvent } from '../events';
import { createNotification } from '../notifications';
import { nowIso } from '../utils/text';

/** Plataformas con una corrida en curso (evita ejecuciones simultáneas del mismo bot). */
const runningBots = new Set<string>();
/** Plataformas con solicitud de detención segura. */
const stopRequests = new Set<string>();

export function isBotRunning(platform: string): boolean {
  return runningBots.has(platform);
}

export function isStopRequested(platform: string): boolean {
  return stopRequests.has(platform);
}

/** Solicita detener de forma segura un bot en ejecución. */
export function requestStopBot(platform: string): boolean {
  if (!runningBots.has(platform)) return false;
  stopRequests.add(platform);
  emitEvent('bot', { platform, status: 'stopping' });
  return true;
}

export interface BotRunStats {
  jobsFound: number;
  jobsNew: number;
  duplicates: number;
  discarded: number;
  errors: number;
  blocked?: string;
}

export interface BotConfig {
  platform: string;
  enabled: number;
  paused: number;
  frequency_hours: number;
  max_pages: number;
  max_duration_ms: number;
  keywords: string | null;
  next_run_at: string | null;
}

export interface ScrapeContext {
  page: Page | null;
  context: BrowserContext | null;
  keyword: string;
  db: any;
  searchStartTime: number;
  aiInstructions: string;
  stats: BotRunStats;
  maxPages: number;
  shouldStop: () => boolean;
}

export type ScrapeAction = (params: ScrapeContext) => Promise<void>;

/** Lee la configuración de un bot (con valores por defecto). */
export async function getBotConfig(platform: string): Promise<BotConfig> {
  const db = getDb();
  let row = await db.get('SELECT * FROM bot_config WHERE platform = ?', [platform]);
  if (!row) {
    await db.run(
      `INSERT OR IGNORE INTO bot_config (platform, enabled, paused, frequency_hours, max_pages, max_duration_ms, updated_at)
       VALUES (?, 1, 0, 4, 3, ?, ?)`,
      [platform, DEFAULT_SEARCH_DURATION_MS, nowIso()]
    );
    row = await db.get('SELECT * FROM bot_config WHERE platform = ?', [platform]);
  }
  return row as BotConfig;
}

/** Cierra un navegador con tiempo máximo para no dejar procesos colgados. */
async function closeBrowserSafely(browser: Browser | null): Promise<void> {
  if (!browser) return;
  try {
    await Promise.race([
      browser.close(),
      new Promise((resolve) => setTimeout(resolve, 8000)),
    ]);
  } catch {
    // Navegador ya cerrado
  }
}

async function closeContextSafely(context: BrowserContext | null): Promise<void> {
  if (!context) return;
  try {
    await Promise.race([
      context.close(),
      new Promise((resolve) => setTimeout(resolve, 5000)),
    ]);
  } catch {
    // Contexto ya cerrado
  }
}

/** Espera interrumpible: termina antes si se solicita detener el bot. */
async function interruptibleSleep(ms: number, shouldStop: () => boolean): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end && !shouldStop()) {
    await sleep(Math.min(1000, Math.max(0, end - Date.now())));
  }
}


/**
 * Ciclo de vida completo de un bot:
 * - Lock anti-ejecuciones simultáneas y detención segura.
 * - Límite de tiempo máximo, páginas por palabra clave y rondas.
 * - Aislamiento de errores: un fallo en una palabra clave no detiene las demás.
 * - Rotación de navegador y cierre garantizado de contextos/páginas/navegador.
 * - Registro de historial en bot_runs, estado en bot_status y notificaciones locales.
 */
export async function runBot(
  platformName: string,
  scrapeAction: ScrapeAction,
  options: { needsBrowser?: boolean } = {}
): Promise<void> {
  if (runningBots.has(platformName)) {
    console.log(`[${platformName}] Ya hay una corrida en curso. Se omite esta solicitud.`);
    return;
  }
  runningBots.add(platformName);
  stopRequests.delete(platformName);

  const db = getDb();
  const startedMs = Date.now();
  const startedAt = nowIso();
  const stats: BotRunStats = { jobsFound: 0, jobsNew: 0, duplicates: 0, discarded: 0, errors: 0 };
  let runId: number | null = null;
  let browser: Browser | null = null;
  let lastBrowserRestart = Date.now();
  let finalStatus: 'done' | 'error' | 'stopped' = 'done';
  let fatalError: string | null = null;
  let keywordLabel = '';

  try {
    const inserted = await db.run(
      'INSERT INTO bot_runs (platform, started_at, status) VALUES (?, ?, ?)',
      [platformName, startedAt, 'running']
    );
    runId = inserted.lastID ?? null;

    const profileRow = await db.get('SELECT data FROM user_profile WHERE id = 1');
    if (!profileRow?.data) {
      throw new Error('Perfil no configurado. Configura tu perfil antes de ejecutar los bots.');
    }
    const profile = JSON.parse(profileRow.data);
    const config = await getBotConfig(platformName);
    const rawKeywords = (config.keywords && config.keywords.trim()) || profile.keywords || '';
    keywordLabel = rawKeywords;
    const keywordList = String(rawKeywords)
      .split(',')
      .map((k: string) => k.trim())
      .filter((k: string) => k.length > 0)
      .slice(0, 12);
    if (!keywordList.length) {
      // Solo enviar nombres de cargos del diccionario, nunca el texto del CV.
      const ctx = await buildCandidateContext(profile);
      keywordList.push(...relatedRoles(ctx.skills.join(' ')).slice(0, 3).map(group => group[0]));
      if (!keywordList.length) throw new Error('No se detectaron cargos de búsqueda en el perfil.');
      keywordLabel = keywordList.join(', ');
    }

    const aiInstructions = profile.aiInstructions || '';
    const maxDurationMs = Math.max(60000, Number(config.max_duration_ms) || DEFAULT_SEARCH_DURATION_MS);
    const maxPages = Math.max(1, Math.min(10, Number(config.max_pages) || 3));
    const needsBrowser = options.needsBrowser !== false;

    const shouldStop = () =>
      !!stats.blocked || stopRequests.has(platformName) || !shouldKeepSearching(startedMs, maxDurationMs);

    await logApplicationEvent('Global', platformName, 'Info', `Iniciando bot para: ${keywordLabel}`);
    await updateBotStatus(platformName, {
      status: 'running',
      keyword: rawKeywords,
      jobs_found: 0,
      last_error: null,
      started_at: startedAt,
      finished_at: null,
    });
    emitEvent('bot', { platform: platformName, status: 'running', stats });

    async function createBrowser(): Promise<Browser> {
      await closeBrowserSafely(browser);
      browser = await chromium.launch({
        headless: true,
      });
      lastBrowserRestart = Date.now();
      return browser;
    }

    if (needsBrowser) browser = await createBrowser();

    // Segunda ronda con términos relacionados en vez de repetir las mismas páginas.
    const batches = [keywordList, relatedSearches(keywordList)];
    for (const [index, terms] of batches.entries()) {
      if (!terms.length || shouldStop() || (index && stats.errors)) break;
      const round = index + 1;
      if (needsBrowser && Date.now() - lastBrowserRestart > 15 * 60 * 1000) {
        await createBrowser();
      }
      if (round > 1) {
        // Pausa entre rondas (interrumpible) para no sobrecargar los portales
        await interruptibleSleep(getRandomDelay(15000, 30000), shouldStop);
        if (shouldStop()) break;
      }

      for (const keyword of terms) {
        if (shouldStop()) break;
        let context: BrowserContext | null = null;
        let page: Page | null = null;
        try {
          if (needsBrowser) {
            if (!browser) browser = await createBrowser();
            context = await browser.newContext({
              locale: 'es-CL',
              extraHTTPHeaders: {
                'Accept-Language': 'es-CL,es;q=0.9',
                Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
              },
            });
            page = await context.newPage();
            page.setDefaultTimeout(25000);
            page.setDefaultNavigationTimeout(45000);
            // Bloquear recursos pesados innecesarios
            await page.route('**/*', (route) => {
              const type = route.request().resourceType();
              if (['image', 'stylesheet', 'font', 'media'].includes(type)) route.abort().catch(() => {});
              else route.continue().catch(() => {});
            });
          }
          await scrapeAction({
            page,
            context,
            keyword,
            db,
            searchStartTime: startedMs,
            aiInstructions,
            stats,
            maxPages,
            shouldStop,
          });
        } catch (error: any) {
          stats.errors++;
          const msg = redactSensitive(error);
          console.error(`[${platformName}] Error buscando "${keyword}":`, msg);
          await logApplicationEvent(keyword, platformName, 'Error', msg);
        } finally {
          await closeContextSafely(context);
        }
      }

      await updateBotStatus(platformName, { status: 'running', jobs_found: stats.jobsFound });
      emitEvent('bot', { platform: platformName, status: 'running', round, stats });
    }

    if (stopRequests.has(platformName)) {
      finalStatus = 'stopped';
      await logApplicationEvent('Global', platformName, 'Info', 'Scraping detenido por el usuario');
    } else if (stats.errors > 0) {
      finalStatus = 'error';
      fatalError = stats.blocked || `${stats.jobsFound ? 'Resultados parciales' : 'Búsqueda con errores'}: ${stats.errors} error(es), ${stats.jobsFound} ofertas encontradas. Revisa el registro del bot.`;
      await logApplicationEvent('Global', platformName, 'Error', fatalError);
    } else {
      await logApplicationEvent('Global', platformName, 'Info', 'Scraping finalizado');
    }
  } catch (error: any) {
    finalStatus = 'error';
    fatalError = redactSensitive(error);
    console.error(`Error en el scraper de ${platformName}:`, fatalError);
    await logApplicationEvent('Global', platformName, 'Error Crítico', fatalError);
  } finally {
    await closeBrowserSafely(browser);
    browser = null;
    runningBots.delete(platformName);
    stopRequests.delete(platformName);

    const durationMs = Date.now() - startedMs;
    const finishedAt = nowIso();
    try {
      if (runId !== null) {
        await db.run(
          `UPDATE bot_runs SET finished_at = ?, duration_ms = ?, status = ?, keyword = ?,
             jobs_found = ?, jobs_new = ?, duplicates = ?, discarded = ?, errors = ?, error_message = ?
           WHERE id = ?`,
          [finishedAt, durationMs, finalStatus, keywordLabel, stats.jobsFound, stats.jobsNew, stats.duplicates, stats.discarded, stats.errors, fatalError, runId]
        );
      }
      await updateBotStatus(platformName, {
        status: finalStatus,
        jobs_found: stats.jobsFound,
        last_error: finalStatus === 'error' ? fatalError : null,
        finished_at: finishedAt,
      });
      // Próxima ejecución automática según frecuencia configurada
      const cfg = await getBotConfig(platformName);
      if (cfg.frequency_hours > 0) {
        const next = new Date(Date.now() + cfg.frequency_hours * 3600000).toISOString();
        await db.run('UPDATE bot_config SET next_run_at = ?, updated_at = ? WHERE platform = ?', [next, finishedAt, platformName]);
      }
      // Notificaciones locales
      if (finalStatus === 'error') {
        await createNotification({
          type: 'bot_error',
          title: `Error en el bot de ${platformName}`,
          message: fatalError || 'El bot terminó con un error inesperado.',
          priority: 'alta',
          link: '/bots',
          dedupeKey: `bot_error:${platformName}:${finishedAt.slice(0, 13)}`,
        });
      } else if (finalStatus === 'done') {
        await createNotification({
          type: 'bot_finished',
          title: `Búsqueda finalizada: ${platformName}`,
          message: `Se encontraron ${stats.jobsFound} ofertas, ${stats.jobsNew} nuevas, ${stats.duplicates} duplicadas y ${stats.discarded} descartadas en ${Math.round(durationMs / 1000)}s.`,
          priority: 'normal',
          link: '/ofertas',
          dedupeKey: `bot_done:${platformName}:${finishedAt}`,
        });
      }
      emitEvent('bot', {
        platform: platformName,
        status: finalStatus,
        stats,
        durationMs,
        finishedAt,
      });
      emitEvent('jobs', { action: 'bot-finished', platform: platformName });
    } catch (e) {
      console.error(`[${platformName}] Error guardando el resultado de la corrida:`, redactSensitive(e));
    }
  }
}
