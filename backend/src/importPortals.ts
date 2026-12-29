import { initDb, getDb, closeDb } from './db';
import { saveJobOffersBatch } from './bot/jobStorage';
import { portalLink } from './bot/portalLinks';
import { stripHtml } from './utils/text';
import type { JobOfferPayload } from './types';

function clean(value: unknown, limit: number) {
  return typeof value === 'string' ? stripHtml(value).trim().slice(0, limit) : '';
}

/** Recibe exclusivamente fichas de ofertas, sin datos de cuenta, cookies ni CV. */
export function preparePortalBatch(input: unknown, now = Date.now()) {
  if (!Array.isArray(input) || input.length > 200) throw new Error('Se espera una lista de hasta 200 ofertas.');
  const jobs = new Map<string, JobOfferPayload>();
  const rejected: { row: number; reason: string }[] = [];
  input.forEach((item, i) => {
    const reject = (reason: string) => { rejected.push({row: i+1, reason}); };
    const link = portalLink(item?.url);
    if (!link || (item.platform && item.platform !== link.platform)) return reject('Enlace de vacante no reconocido');
    const title = clean(item.title,300);
    if (!title || item.active !== true) return reject('Falta título o confirmación de vigencia de la fuente');
    const published = item.published_at ? Date.parse(item.published_at) : null;
    const expires = item.expires_at ? Date.parse(item.expires_at) : null;
    if (published !== null && (!Number.isFinite(published) || published > now + 86400000)) return reject('Fecha de publicación inválida');
    if (expires !== null && (!Number.isFinite(expires) || expires <= now)) return reject('Vencida o con vencimiento inválido');
    const summary = clean(item.summary ?? item.description,20000);
    const key = link.platform + ':' + link.id;
    if (jobs.has(key) && (jobs.get(key)?.summary?.length ?? 0) >= summary.length) return;
    jobs.set(key, {
      title, platform:link.platform, url:link.url, source_job_id:link.id,
      company:clean(item.company,200) || 'Empresa Oculta',
      location:clean(item.location,200) || 'Sin especificar', summary,
      salary_text:clean(item.salary_text,120) || null,
      published_at:published === null ? null : new Date(published).toISOString(),
      expires_at:expires === null ? null : new Date(expires).toISOString(),
    });
  });
  return {jobs:[...jobs.values()], rejected};
}

export async function importPortalBatch(input: unknown) {
  const {jobs,rejected} = preparePortalBatch(input);
  // Sin invocar IA externa ni hacer solicitudes a los enlaces de entrada.
  const stats = await saveJobOffersBatch(getDb(),jobs,'');
  return { ...stats, rejected };
}

async function main() {
  let raw = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    raw += chunk;
    if (raw.length > 5000000) throw new Error('Lote demasiado grande.');
  }
  const items = JSON.parse(raw.replace(/^\uFEFF/, ''));
  const batch = preparePortalBatch(items);
  if (!process.argv.includes('--save') || !batch.jobs.length) {
    console.log(JSON.stringify({valid:batch.jobs.length, rejected:batch.rejected, saved:0}));
    return;
  }
  try {
    await initDb();
    console.log(JSON.stringify(await importPortalBatch(items)));
  } finally { await closeDb(); }
}
if (require.main === module) main().catch(err => {
  console.error(err instanceof SyntaxError ? 'Formato JSON inválido.' : err.message);
  process.exitCode = 1;
});
