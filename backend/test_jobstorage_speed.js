// Test temporal: verifica que saveJobOffersBatch optimizado deduplica igual que antes
// y mide la mejora de velocidad contra el algoritmo viejo (cargar toda la tabla + 1 query por oferta).
const { open } = require('sqlite');
const sqlite3 = require('sqlite3');
const { saveJobOffersBatch, normalizeJobUrl } = require('./dist/bot/jobStorage');

async function main() {
  const db = await open({ filename: ':memory:', driver: sqlite3.Database });
  await db.exec(`
    CREATE TABLE job_offers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      company TEXT,
      url TEXT NOT NULL UNIQUE,
      platform TEXT NOT NULL,
      location TEXT DEFAULT 'Sin especificar',
      status TEXT DEFAULT 'Pendiente',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      discarded_at DATETIME,
      summary TEXT
    );
  `);

  // Semilla: 20.000 ofertas existentes
  const seed = await db.prepare(
    'INSERT INTO job_offers (title, company, url, platform, summary) VALUES (?, ?, ?, ?, ?)'
  );
  for (let i = 1; i <= 20000; i++) {
    await seed.run(`Oferta Semilla ${i}`, `Empresa ${i % 100}`, `https://seed.example.com/oferta/${i}`, 'Computrabajo', 'desc semilla');
  }
  await seed.finalize();

  // Lote 1: 300 nuevas + 80 duplicadas por URL + 20 duplicadas lógicas (mismo título+empresa, distinta URL)
  const batch1 = [];
  for (let i = 1; i <= 300; i++) {
    batch1.push({ title: `Oferta Nueva ${i}`, company: 'Empresa Nueva', url: `https://nueva.example.com/oferta/${i}`, platform: 'Computrabajo', summary: 'desc', location: 'Santiago' });
  }
  for (let i = 1; i <= 80; i++) {
    batch1.push({ title: `Oferta Semilla ${i}`, company: `Empresa ${i % 100}`, url: `https://seed.example.com/oferta/${i}`, platform: 'Computrabajo', summary: 'desc' });
  }
  for (let i = 1; i <= 10; i++) {
    batch1.push({ title: `Oferta Nueva ${i}`, company: 'Empresa Nueva', url: `https://nueva.example.com/oferta/${i}`, platform: 'Computrabajo', summary: 'desc' }); // duplicada INTRA-lote
  }
  for (let i = 1; i <= 20; i++) {
    batch1.push({ title: `Oferta Semilla ${i}`, company: `Empresa ${i % 100}`, url: `https://repost.example.com/oferta/${i}`, platform: 'Computrabajo', summary: 'desc' });
  }

  // --- CAMINO NUEVO (optimizado) ---
  let t0 = Date.now();
  await saveJobOffersBatch(db, batch1, ''); // aiInstructions vacío => sin llamadas a IA
  const newMs = Date.now() - t0;

  const total = (await db.get('SELECT COUNT(*) as n FROM job_offers')).n;
  const inserted = total - 20000;
  const ok = inserted === 300;
  console.log(`[NUEVO] insertadas: ${inserted} (esperado 300) -> ${ok ? 'CORRECTO' : 'FALLO'}`);
  console.log(`[NUEVO] tiempo total (dedupe + insert de 400 candidatos): ${newMs} ms`);

  // --- CAMINO VIEJO (replicado) solo para comparar el tiempo del dedupe ---
  const batch2 = [];
  for (let i = 301; i <= 600; i++) {
    batch2.push({ title: `Oferta Nueva ${i}`, company: 'Empresa Nueva', url: `https://nueva.example.com/oferta/${i}`, platform: 'Computrabajo', summary: 'desc' });
  }
  t0 = Date.now();
  const rows = await db.all('SELECT url FROM job_offers WHERE url IS NOT NULL'); // 20.300 filas
  const existingUrls = new Set(rows.map((r) => normalizeJobUrl(r.url)));
  const nonDup = batch2.filter((j) => !existingUrls.has(normalizeJobUrl(j.url)));
  for (const job of nonDup) {
    await db.get(
      `SELECT id FROM job_offers WHERE title = ? AND company = ? AND platform = ? AND created_at >= datetime('now','-7 days') LIMIT 1`,
      [job.title, job.company, job.platform]
    );
  }
  const oldMs = Date.now() - t0;
  console.log(`[VIEJO] tiempo solo del dedupe (cargar tabla + 1 query por oferta): ${oldMs} ms`);
  console.log(`Mejora del dedupe: ${oldMs / Math.max(1, newMs)}x`);

  await db.close();
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error('Error en el test:', err);
  process.exit(1);
});
