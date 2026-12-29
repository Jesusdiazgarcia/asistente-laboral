import { config } from 'dotenv';
import { portalLink } from './bot/portalLinks';

type SearchJob = { via?: string; apply_options?: Array<{link?: string}> };
type ResponseData = { error?: string; jobs_results?: SearchJob[] };

export function summarizeGoogleJobs(data: ResponseData) {
  if (data.error || !Array.isArray(data.jobs_results)) {
    throw new Error('SerpApi no devolvió una lista de ofertas. No se puede medir la cobertura.');
  }
  const ids = { Indeed: new Set<string>(), Computrabajo: new Set<string>() };
  let matchedJobs = 0;
  for (const job of data.jobs_results) {
    let matched = false;
    for (const option of Array.isArray(job?.apply_options) ? job.apply_options : []) {
      const parsed = portalLink(option?.link);
      if (!parsed || (parsed.platform !== 'Indeed' && parsed.platform !== 'Computrabajo')) continue;
      ids[parsed.platform].add(parsed.id);
      matched = true;
    }
    if (matched) matchedJobs++;
  }
  return { results: data.jobs_results.length, matchedJobs,
    uniqueLinks: { Indeed: ids.Indeed.size, Computrabajo: ids.Computrabajo.size } };
}

// Una sola página, sin reintentos, sin almacenamiento ni envío del perfil.
export async function probeSerpApi(key: string, request = fetch) {
  if (!key.trim()) throw new Error('Falta SERPAPI_KEY en backend/.env');
  const url = new URL('https://serpapi.com/search.json');
  url.search = new URLSearchParams({engine:'google_jobs', gl:'cl', hl:'es',
    q:'ventas en Chile', api_key:key.trim()}).toString();
  const response = await request(url, {redirect:'error',signal:AbortSignal.timeout(20000)})
    .catch(() => { throw new Error('No se pudo conectar con SerpApi.'); });
  if (!response.ok) throw new Error('SerpApi respondió HTTP ' + response.status);
  const data = await response.json().catch(() => { throw new Error('Respuesta JSON inválida.'); });
  return summarizeGoogleJobs(data as ResponseData);
}

if (require.main === module) {
  config({quiet:true});
  probeSerpApi(process.env.SERPAPI_KEY || '').then(result => console.log(JSON.stringify(result)))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
