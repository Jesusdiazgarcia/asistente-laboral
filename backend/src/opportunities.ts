import { candidateHasSkill } from './candidate';
import { extractTechnologies, parseExperienceYears } from './bot/jobParser';
import type { CandidateContext, JobRecord, CompatibilityDetails } from './types';
import { normalizeText, toMs } from './utils/text';

// Familias ocupacionales locales. Solo orientan búsqueda y afinidad de cargo.
const occupations = [
  ['ventas', 'vendedor', 'vendedora', 'ejecutivo comercial', 'asesor comercial', 'ejecutiva comercial', 'promotor de ventas'],
  ['atención al cliente', 'servicio al cliente', 'atención a público', 'customer service', 'atención de clientes'],
  ['bodega', 'bodeguero', 'operario de bodega', 'auxiliar de bodega', 'almacenista', 'logística', 'picker'],
  ['reponedor', 'reponedora', 'mercaderista', 'reposición'],
  ['cajero', 'cajera', 'operador de caja'],
  ['administrativo', 'asistente administrativo', 'administrativa', 'auxiliar administrativo'],
  ['desarrollador', 'programador', 'developer', 'desarrolladora', 'ingeniero de software'],
  ['soporte técnico', 'mesa de ayuda', 'help desk', 'soporte ti'],
  ['analista de datos', 'data analyst', 'análisis de datos'],
  ['chofer', 'conductor', 'repartidor'],
  ['aseo', 'limpieza', 'auxiliar de aseo'],
  ['recepcionista', 'recepción'],
  ['call center', 'teleoperador', 'teleoperadora', 'contact center'],
  ['guardia de seguridad', 'vigilante', 'guardia'],
];
const families = [
  ...occupations,
  ['junior', 'jr', 'inicial'],
  ['remoto', 'teletrabajo', 'home office', 'remote'],
  ['part time', 'media jornada', 'jornada parcial'],
  ['full time', 'jornada completa'],
];
const entries = families.flatMap(group => group.map(label => ({ label, group, term: normalizeText(label) })))
  .sort((a,b) => b.term.length - a.term.length);
function contains(text: string, term: string) {
  return (' ' + text.replace(/\./g, ' ') + ' ').includes(' ' + term + ' ');
}

export function relatedRoles(text: string) {
  const norm = normalizeText(text);
  return occupations.filter(group => group.some(label => contains(norm, normalizeText(label))));
}

export function roleReason(title: string, ctx: CandidateContext) {
  const groups = relatedRoles(title);
  if (!groups.length) return null;
  const evidence = relatedRoles([ctx.profile.skills, ctx.cvText].join(' '));
  const interests = relatedRoles(ctx.keywords.join(' '));
  for (const [source, groupsFound] of [['tu perfil o CV', evidence], ['tus búsquedas', interests]] as const) {
    const match = groups.find(g => groupsFound.includes(g));
    if (match) return 'Cargo relacionado con ' + match[0] + ' según ' + source + '.';
  }
  return null;
}

// AND entre términos, OR entre variantes de una misma expresión.
export function searchGroups(value: string): string[][] {
  let rest = normalizeText(value);
  const groups: string[][] = [];
  for (const {term, group} of entries) {
    if (!contains(rest, term)) continue;
    groups.push(group.map(normalizeText));
    rest = (' ' + rest + ' ').replace(' ' + term + ' ', ' ').trim();
  }
  for (const word of rest.split(' ')) if (word.length > 1) groups.push([word]);
  return groups.slice(0, 8);
}

export function relatedSearches(keywords: string[]) {
  const seen = new Set(keywords.map(normalizeText));
  const extra: string[] = [];
  for (const word of keywords) {
    const norm = normalizeText(word);
    const match = entries.find(e => contains(norm, e.term) && occupations.includes(e.group));
    if (!match) continue;
    for (const alternative of match.group) {
      const q = norm.replace(match.term, alternative);
      if (seen.has(normalizeText(q))) continue;
      extra.push(q);
      seen.add(normalizeText(q));
      break;
    }
  }
  return extra.slice(0, 3);
}

export function reviewOffer(job: Partial<JobRecord>, ctx: CandidateContext) {
  const text = [job.title, job.summary].filter(Boolean).join('\n');
  const warnings = new Set<string>();
  const checks = new Set<string>();
  let conflict = false;
  let mandatory = false;
  for (const raw of text.split(/[\n;!?]+|\.\s+/)) {
    const t = normalizeText(raw);
    if (!t) continue;
    if (!/\b(no (?:se )?(?:pide|exige|solicita|cobramos|requiere|cobrara)|nunca|sin costo|no debes|no (?:te )?pediremos|no pagues|no compartas)\b/.test(t)) {
      if (/\b(paga|pagar|pago|deposito|deposita|depositar|transfiere|transferir|transferencia)\b.{0,48}\b(postular|cupo|uniforme|inscripcion|proceso de seleccion|reserva de vacante|kit de inicio)\b/.test(t))
        warnings.add('Posible cobro para participar en la selección.');
      if (/\b(envia|enviar|comparte|compartir|solicitamos|adjunta|indica|entrega)\b.{0,45}\b(clave unica|claveunica|clave bancaria|contrasena|pin bancario|codigo de verificacion|cvv)\b/.test(t))
        warnings.add('Posible solicitud de claves o códigos privados.');
      if (/\b(recibir|recibe|recibas)\b.{0,36}\b(dinero|transferencias|fondos)\b.{0,40}\b(tu cuenta|cuenta personal)\b/.test(t))
        warnings.add('Posible uso de una cuenta personal para recibir dinero.');
    }
    if (/^(beneficios|ofrecemos|funciones|deseables|requisitos deseables)\b/.test(t)) mandatory = false;
    if (/^requisitos (excluyentes|obligatorios|indispensables)\b/.test(t)) mandatory = true;
    if (/\b(no (?:es |son )?(?:excluyente|obligatorio|indispensable)|deseable|opcional|idealmente|un plus|no se requiere|no requiere|sin experiencia)\b/.test(t)) continue;
    if (!mandatory && !/\b(excluyentes?|obligatori[oa]s?|indispensables?|imprescindibles?|se exige|requisito minimo)\b/.test(t)) continue;
    const years = parseExperienceYears(raw).years;
    const missing = extractTechnologies(raw).filter(skill => !candidateHasSkill(skill, ctx));
    const declared = String(ctx.profile.yearsExperience ?? '').trim();
    if (years && declared && ctx.yearsExperience !== null && years > ctx.yearsExperience) {
      conflict = true;
      checks.add('Se exigen ' + years + ' años de experiencia. Tu perfil indica ' + ctx.yearsExperience + '.');
    } else if (years && (!declared || ctx.yearsExperience === null)) checks.add('Confirma si tienes ' + years + ' años de experiencia.');
    if (missing.length) checks.add('Sin acreditar en el perfil o CV: ' + missing.join(', ') + '.');
    if (!missing.length && !years && !/^requisitos (excluyentes|obligatorios|indispensables)\.?$/.test(t)
      && (/\b(licencia|certificado|certificacion|turnos|titulo|residencia|disponibilidad|movilizacion|nivel|avanzado|avanzada)\b/.test(t) || !extractTechnologies(raw).length))
      checks.add(raw.trim().slice(0, 180));
  }
  return { warnings: [...warnings], checks: [...checks].slice(0, 6), conflict };
}

export function opportunity(job: Partial<JobRecord>, details: CompatibilityDetails | null, preference: number, now = Date.now()) {
  const date = toMs(job.published_at) ?? toMs(job.created_at);
  const days = date == null ? Infinity : (now - date) / 86400000;
  const fresh = days < 0 ? 0 : days <= 2 ? 8 : days <= 7 ? 5 : days <= 14 ? 2 : 0;
  const salary = details?.breakdown?.salary?.score;
  const pay = salary == null ? 0 : Math.round((salary - 0.5) * 10);
  const review = details?.review;
  const caution = (review?.warnings.length ? 30 : 0) + (review?.conflict ? 20 : review?.checks.length ? 4 : 0);
  const base = job.compatibility_score ?? details?.score ?? 0;
  return { priority: Math.round(base + preference + fresh + pay - caution), fresh, pay, caution };
}
