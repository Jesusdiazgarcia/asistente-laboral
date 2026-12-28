const { chromium } = require('playwright');
const fs = require('fs');

(async () => {
  const browser = await chromium.launch({ headless: false, args: ['--disable-blink-features=AutomationControlled'] });
  const context = await browser.newContext();
  const page = await context.newPage();
  
  page.on('response', response => {
    if (response.url().includes('api')) {
      console.log('API RESPONSE:', response.url(), response.status());
    }
  });

  await page.goto('https://www.trabajando.cl/trabajo-empleo?q=vendedor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(10000);
  
  await browser.close();
})();
