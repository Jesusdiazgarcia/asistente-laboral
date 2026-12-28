const { chromium } = require('playwright-extra');
const stealthPlugin = require('puppeteer-extra-plugin-stealth');
chromium.use(stealthPlugin());

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  
  console.log("--- COMPUTRABAJO ---");
  let compPage = await context.newPage();
  let compAjaxUrls = [];
  compPage.on('response', resp => {
    if (resp.url().includes('api') || resp.url().includes('json') || resp.request().resourceType() === 'fetch' || resp.request().resourceType() === 'xhr') {
      compAjaxUrls.push(resp.url());
    }
  });
  await compPage.goto('https://cl.computrabajo.com/trabajo-de-desarrollador', { waitUntil: 'domcontentloaded' });
  await compPage.waitForTimeout(3000);
  console.log("XHR/Fetch URLs for Computrabajo:", compAjaxUrls);
  
  const compGlobals = await compPage.evaluate(() => Object.keys(window).filter(k => k.includes('__') || k.includes('initial') || k.includes('data') || k.toLowerCase().includes('state')));
  console.log("Globals CT:", compGlobals);

  console.log("--- INDEED ---");
  let indeedPage = await context.newPage();
  let indeedAjaxUrls = [];
  indeedPage.on('response', resp => {
    if (resp.request().resourceType() === 'fetch' || resp.request().resourceType() === 'xhr') {
      indeedAjaxUrls.push(resp.url());
    }
  });
  await indeedPage.goto('https://cl.indeed.com/jobs?q=desarrollador', { waitUntil: 'domcontentloaded' });
  await indeedPage.waitForTimeout(3000);
  console.log("XHR/Fetch URLs for Indeed:", indeedAjaxUrls.slice(0, 5));

  const indeedGlobals = await indeedPage.evaluate(() => Object.keys(window).filter(k => k.includes('_initial') || k.includes('__')));
  console.log("Globals Indeed:", indeedGlobals);

  await browser.close();
})();
