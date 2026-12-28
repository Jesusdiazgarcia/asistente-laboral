const { chromium } = require('playwright');
const fs = require('fs');

(async () => {
  const browser = await chromium.launch({ headless: false, args: ['--disable-blink-features=AutomationControlled'] });
  const context = await browser.newContext();
  const page = await context.newPage();
  
  page.on('response', async response => {
    if (response.url().includes('/api/searchjob')) {
      try {
        const json = await response.json();
        fs.writeFileSync('C:\\Users\\Atomikray\\Desktop\\practica\\intento\\backend\\trabajando_api.json', JSON.stringify(json, null, 2));
        console.log('Saved API response!');
      } catch (e) {
        console.error('Failed to parse json', e);
      }
    }
  });

  await page.goto('https://www.trabajando.cl/trabajo-empleo?q=vendedor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(5000);
  
  await browser.close();
})();
