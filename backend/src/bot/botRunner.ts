import { chromium } from 'playwright-extra';
import stealthPlugin from 'puppeteer-extra-plugin-stealth';
import { Browser, Page, BrowserContext } from 'playwright';
import { getDb, logApplicationEvent } from '../db';
import { sleep, shouldKeepSearching } from './scraperUtils';
import { getRandomUserAgent, getRandomDelay } from './botHelpers';
import { updateBotStatus } from './botStatus';

// Configura el plugin stealth para evadir detección de bots
chromium.use(stealthPlugin());

/**
 * Conjunto de plataformas con una corrida en curso.
 * Evita que un bot se lance dos veces (doble clic, cron + manual, etc.).
 */
const runningBots = new Set<string>();

/**
 * Indica si un bot ya tiene una corrida en curso.
 * @param {string} platform Nombre de la plataforma (ej. 'Indeed').
 * @returns {boolean} true si el bot ya está ejecutándose.
 */
export function isBotRunning(platform: string): boolean {
  return runningBots.has(platform);
}

/**
 * Tipo genérico para la lógica de scraping de cada plataforma.
 */
export type ScrapeAction = (params: {
  page: Page;
  context: BrowserContext;
  keyword: string;
  db: any;
  searchStartTime: number;
  aiInstructions?: string;
}) => Promise<void>;

/**
 * Función genérica que maneja el ciclo de vida completo de un bot.
 * Se encarga de: 
 * 1. Leer las palabras clave del perfil.
 * 2. Iniciar el navegador con Stealth.
 * 3. Rotar el navegador cada cierto tiempo.
 * 4. Iterar sobre las palabras clave llamando a la lógica de extracción específica.
 * 5. Reportar métricas a la base de datos.
 * 
 * @param platformName Nombre de la plataforma (Ej: 'Computrabajo', 'Indeed')
 * @param scrapeAction Lógica específica de la plataforma para extraer la data
 */
export async function runBot(platformName: string, scrapeAction: ScrapeAction) {
  // Lock anti-duplicados: si ya hay una corrida en curso, se omite esta solicitud
  if (runningBots.has(platformName)) {
    console.log(`[${platformName}] Ya hay una corrida en curso. Se omite esta solicitud.`);
    return;
  }
  runningBots.add(platformName);

  const db = getDb();
  const profileRow = await db.get('SELECT data FROM user_profile WHERE id = 1');
  
  if (!profileRow) {
    const errorMsg = 'Perfil no configurado. Ve al dashboard y guárdalo primero.';
    await logApplicationEvent('Global', platformName, 'Error', errorMsg);
    throw new Error(errorMsg);
  }
  
  const profile = JSON.parse(profileRow.data);
  const rawKeywords = profile.keywords || 'desarrollador';
  const keywordList = rawKeywords.split(',').map((k: string) => k.trim()).filter((k: string) => k.length > 0);
  const aiInstructions = profile.aiInstructions || '';

  const searchStartTime = Date.now();
  const BROWSER_ROTATION_MS = 15 * 60 * 1000;
  let lastBrowserRestartTime = Date.now();
  let browser: Browser | null = null;

  async function createBrowser() {
    if (browser) {
      try {
        await browser.close();
      } catch (e) {
        // Browser ya cerrado
      }
    }
    // Lanza con stealth, en modo headless para máxima velocidad
    browser = await chromium.launch({ 
      headless: true,
      args: ['--disable-blink-features=AutomationControlled']
    });
    lastBrowserRestartTime = Date.now();
    return browser;
  }

  try {
    browser = await createBrowser();
    await logApplicationEvent('Global', platformName, 'Info', `Iniciando bot para las keywords: ${rawKeywords}`);
    
    // Marcar bot como activo en la DB
    await updateBotStatus(platformName, {
      status: 'running',
      keyword: rawKeywords,
      jobs_found: 0,
      last_error: null,
      started_at: new Date().toISOString(),
      finished_at: null,
    });
      // Bucle continuo de rondas hasta agotar el tiempo máximo de búsqueda
      let round = 1;
      while (shouldKeepSearching(searchStartTime)) {
        console.log(`[${platformName}] Iniciando ronda ${round} de búsqueda...`);

        // Procesamiento concurrente de palabras clave en lotes (chunks) de 5
        const CONCURRENCY_LIMIT = 5;
        for (let i = 0; i < keywordList.length; i += CONCURRENCY_LIMIT) {
          if (!shouldKeepSearching(searchStartTime)) break;

          const chunk = keywordList.slice(i, i + CONCURRENCY_LIMIT);
          
          // Ejecuta hasta 5 palabras clave simultáneamente en pestañas separadas
          await Promise.all(chunk.map(async (keyword: string) => {
            if (!shouldKeepSearching(searchStartTime)) return;

            const context = await browser!.newContext({
              userAgent: getRandomUserAgent(),
              extraHTTPHeaders: {
                'Accept-Language': 'es-CL,es;q=0.9',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
              }
            });
            const page = await context.newPage();

            // Optimización de rendimiento: Bloquear carga de recursos pesados (Imágenes, CSS, Fuentes)
            await page.route('**/*', route => {
              const type = route.request().resourceType();
              if (['image', 'stylesheet', 'font', 'media'].includes(type)) {
                route.abort();
              } else {
                route.continue();
              }
            });

            try {
              await scrapeAction({ page, context, keyword, db, searchStartTime, aiInstructions });
            } catch (error: any) {
              console.error(`[${platformName}] Error buscando "${keyword}":`, error.message);
              await logApplicationEvent(keyword, platformName, 'Error', error.message);
            } finally {
              await context.close();
            }
          }));
        }

        round++;

        // Heartbeat: refresca updated_at para que el monitor detecte corridas atascadas
        await updateBotStatus(platformName, { status: 'running' });

        // Pausa entre rondas para no sobrecargar los servidores
        if (shouldKeepSearching(searchStartTime)) {
          const pauseBetweenRounds = getRandomDelay(30000, 60000); // 30 a 60 segundos entre rondas
          console.log(`[${platformName}] Ronda ${round - 1} completada. Pausa de ${Math.round(pauseBetweenRounds / 1000)}s antes de la siguiente...`);
          await sleep(pauseBetweenRounds);
        }
      }

    console.log(`[${platformName}] Scraping finalizado exitosamente.`);
    await logApplicationEvent('Global', platformName, 'Info', 'Scraping finalizado por límite de tiempo');
    // Marcar bot como finalizado
    await updateBotStatus(platformName, {
      status: 'done',
      finished_at: new Date().toISOString(),
    });

  } catch (error: any) {
    console.error(`Error en el scraper de ${platformName}:`, error);
    await logApplicationEvent('Global', platformName, 'Error Critico', error.message);
    // Marcar bot como error
    await updateBotStatus(platformName, {
      status: 'error',
      last_error: error.message,
      finished_at: new Date().toISOString(),
    });
  } finally {
    // Liberar el lock para permitir futuras corridas
    runningBots.delete(platformName);
    if (browser) {
      await browser.close();
    }
  }
}
