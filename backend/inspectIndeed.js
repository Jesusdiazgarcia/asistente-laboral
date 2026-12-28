const { chromium } = require('playwright-extra');
const stealthPlugin = require('puppeteer-extra-plugin-stealth');
chromium.use(stealthPlugin());

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  let indeedPage = await context.newPage();
  
  await indeedPage.goto('https://cl.indeed.com/jobs?q=desarrollador', { waitUntil: 'domcontentloaded' });
  await indeedPage.waitForTimeout(3000);

  const initialData = await indeedPage.evaluate(() => window._initialData);
  // Let's dump the keys of initialData to see where jobs are
  if (initialData) {
    console.log("Keys of _initialData:", Object.keys(initialData));
    
    // Most likely it's in initialData.jobList or initialData.searchResult
    if (initialData.jobList && initialData.jobList.models) {
      console.log("First job from jobList.models:", initialData.jobList.models[0]);
    } else if (initialData.searchResult) {
      console.log("searchResult keys:", Object.keys(initialData.searchResult));
    } else {
       // Deep search for job titles
       console.log("InitialData stringified snippet:", JSON.stringify(initialData).substring(0, 1000));
    }
  } else {
    console.log("No _initialData found.");
  }

  await browser.close();
})();
