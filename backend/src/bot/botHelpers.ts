/**
 * Lista de User Agents comunes para evitar ser bloqueado o detectado como bot.
 */
export const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
];

/**
 * Devuelve un User Agent aleatorio de la lista disponible.
 * Útil para rotar la identidad del navegador entre peticiones o sesiones.
 * 
 * @returns {string} Un string representando el User Agent.
 */
export function getRandomUserAgent(): string {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

/**
 * Genera un retraso aleatorio (en milisegundos) entre un mínimo y un máximo.
 * Sirve para emular el comportamiento humano y evitar baneos por acciones demasiado rápidas.
 * 
 * @param {number} min Tiempo mínimo en milisegundos.
 * @param {number} max Tiempo máximo en milisegundos.
 * @returns {number} Un número aleatorio dentro del rango especificado.
 */
export function getRandomDelay(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Busca elementos comunes de CAPTCHA (Recaptcha, hCaptcha, etc.) en la página actual.
 * 
 * @param {any} page La página de Playwright actual.
 * @returns {Promise<boolean>} Retorna `true` si se detectó algún CAPTCHA, de lo contrario `false`.
 */
export async function checkForCaptcha(page: any): Promise<boolean> {
  try {
    const captchaSelectors = [
      'iframe[src*="recaptcha"]',
      '[id*="captcha"]',
      '[class*="captcha"]',
      '.rc-anchor',
      '#hcaptcha'
    ];

    for (const selector of captchaSelectors) {
      const element = await page.$(selector);
      if (element) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}
