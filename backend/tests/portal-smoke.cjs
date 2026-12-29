/** Ejecutar en proceso independiente después del build. No toca la BD ni los portales. */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fixtures = {
  Indeed: ['11223344556677ab', '<div class="job_seen_beacon"><h2><a data-jk="11223344556677ab" href="/rc/clk"><span>Ventas</span></a></h2></div>'],
  Computrabajo: ['123456789ABCDEF0123456789ABCDEF0', '<article class="box_offer"><h2><a href="/ofertas-de-trabajo/oferta-de-trabajo-ventas-123456789ABCDEF0123456789ABCDEF0">Ventas</a></h2></article>']
};

async function main() {
  const browser = await chromium.launch({headless:true});
  try {
    const page = await browser.newPage();
    let html;
    await page.route('**/*', route => route.fulfill({contentType:'text/html',body:html}));
    require('../dist/bot/botFetch').enrichJobsConcurrently = async jobs => jobs;
    require('../dist/db').logApplicationEvent = async () => {};
    require('../dist/bot/scraperUtils').sleep = async () => {};
    require('../dist/bot/botRunner').runBot = async (platform, scrape) => {
      const [key, body] = fixtures[platform];
      html = body;
      let results = [];
      require('../dist/bot/jobStorage').saveJobOffersBatch = async (_, jobs) => {
        results = jobs;
        return {saved:jobs.length, duplicates:0, discarded:0};
      };
      const stats = {jobsFound:0,jobsNew:0,errors:0,duplicates:0,discarded:0};
      await scrape({page,keyword:'ventas',searchStartTime:Date.now(),maxPages:1,shouldStop:()=>false,stats});
      assert.equal(stats.errors,0);
      assert.equal(results.length,1);
      assert.equal(results[0].source_job_id,key);
      assert.equal(results[0].title,'Ventas');
      assert.equal(results[0].platform,platform);
    };
    await require('../dist/bot/indeed').runIndeedBot();
    await require('../dist/bot/computrabajo').runComputrabajoBot();
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
