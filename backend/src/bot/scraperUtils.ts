import { Page } from 'playwright';

/**
 * Duración por defecto para la ejecución continua del scraper (20 minutos).
 */
export const DEFAULT_SEARCH_DURATION_MS = 20 * 60 * 1000;

/**
 * Pausa la ejecución por una cantidad de milisegundos.
 * 
 * @param {number} ms Milisegundos a esperar.
 * @returns {Promise<void>}
 */
export async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Verifica si el scraper ha superado el tiempo máximo de búsqueda permitido.
 * 
 * @param {number} startTime Timestamp de cuándo inició la búsqueda.
 * @param {number} maxDurationMs Duración máxima permitida (por defecto 20 minutos).
 * @returns {boolean} `true` si aún debe seguir buscando, `false` si debe detenerse.
 */
export function shouldKeepSearching(startTime: number, maxDurationMs = DEFAULT_SEARCH_DURATION_MS) {
  return Date.now() - startTime < maxDurationMs;
}

export class PortalResponseError extends Error {}

/**
 * Navega a una URL de forma segura aplicando reintentos si falla por un timeout u otro error.
 * 
 * @param {Page} page Objeto Page de Playwright.
 * @param {string} url La URL a la cual navegar.
 * @param {number} retries Cantidad máxima de reintentos (por defecto 2).
 * @throws {Error} Si falla en todos los reintentos.
 */
export async function safeGoto(page: Page, url: string, retries = 2) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      if (response && response.status() >= 400) {
        const code = response.status();
        const message = code === 429 ? 'Límite de solicitudes' : [401, 403].includes(code) ? 'Acceso denegado' : 'Error del portal';
        throw new PortalResponseError(`${message} (HTTP ${code}). Búsqueda detenida.`);
      }
      return;
    } catch (error) {
      if (error instanceof PortalResponseError) throw error;
      if (attempt === retries) {
        throw error;
      }
      await sleep(2500);
    }
  }
}

/**
 * Espera pacientemente a que un elemento (selector) aparezca en el DOM.
 * Tiene reintentos en caso de que tarde en cargar.
 * 
 * @param {Page} page Objeto Page de Playwright.
 * @param {string} selector Selector CSS o XPath del elemento a buscar.
 * @param {number} timeout Tiempo máximo a esperar por intento (ms).
 * @param {number} retries Cantidad de reintentos en caso de fallo.
 * @returns {Promise<boolean>} `true` si el elemento apareció, `false` si agotó los reintentos y tiempo.
 */
export async function waitForResults(page: Page, selector: string, timeout = 25000, retries = 2) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      await page.waitForSelector(selector, { timeout });
      return true;
    } catch (error) {
      if (attempt === retries) {
        return false;
      }
      await sleep(2000);
    }
  }

  return false;
}
