const { chromium } = require('playwright');
const fs = require('fs');

(async () => {
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext();
  const page = await context.newPage();
  
  await page.goto('https://www.trabajando.cl/trabajo-empleo?q=full%20time', { waitUntil: 'networkidle' });
  
  await page.waitForTimeout(10000); // wait 10 seconds
  
  const html = await page.content();
  fs.writeFileSync('C:\\Users\\Atomikray\\Desktop\\practica\\intento\\backend\\trabajando_playwright_html.txt', html);
  
  await browser.close();
})();
