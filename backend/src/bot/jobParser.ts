import {
  normalizeText,
  stripHtml,
  safeJsonParse,
  tokenize,
  truncate,
} from '../utils/text';
import { cleanString } from '../utils/security';
import type { JobOfferPayload, JobRecord } from '../types';

/** Diccionario de tecnologías/habilidades técnicas frecuentes en Chile. */
const TECH_DICTIONARY: Array<{ name: string; pattern: RegExp }> = [
  { name: 'React', pattern: /\breact(?:\.?js)?\b/i },
  { name: 'React Native', pattern: /\breact\s*native\b/i },
  { name: 'Next.js', pattern: /\bnext\.?js\b/i },
  { name: 'Node.js', pattern: /\bnode(?:\.?js)?\b/i },
  { name: 'TypeScript', pattern: /\btypescript\b|\bts\b(?=\s*[,(/])/i },
  { name: 'JavaScript', pattern: /\bjavascript\b|\bjs\b(?=\s*[,(/])/i },
  { name: 'Angular', pattern: /\bangular\b/i },
  { name: 'Vue.js', pattern: /\bvue(?:\.?js)?\b/i },
  { name: 'HTML', pattern: /\bhtml5?\b/i },
  { name: 'CSS', pattern: /\bcss3?\b/i },
  { name: 'Tailwind CSS', pattern: /\btailwind\b/i },
  { name: 'Python', pattern: /\bpython\b/i },
  { name: 'Django', pattern: /\bdjango\b/i },
  { name: 'Flask', pattern: /\bflask\b/i },
  { name: 'Java', pattern: /\bjava\b(?!\s*script)/i },
  { name: 'Spring Boot', pattern: /\bspring(?:\s*boot)?\b/i },
  { name: 'C#', pattern: /(?:^|\s)c#(?=\s|,|$)/i },
  { name: 'C++', pattern: /c\+\+/i },
  { name: '.NET', pattern: /\.net\b/i },
  { name: 'PHP', pattern: /\bphp\b/i },
  { name: 'Laravel', pattern: /\blaravel\b/i },
  { name: 'Ruby', pattern: /\bruby\b/i },
  { name: 'Go', pattern: /\bgolang\b/i },
  { name: 'Kotlin', pattern: /\bkotlin\b/i },
  { name: 'Swift', pattern: /\bswift\b/i },
  { name: 'Flutter', pattern: /\bflutter\b/i },
  { name: 'SQL', pattern: /\bsql\b/i },
  { name: 'MySQL', pattern: /\bmysql\b/i },
  { name: 'PostgreSQL', pattern: /\bpostgres(?:ql)?\b/i },
  { name: 'SQL Server', pattern: /\bsql\s*server\b|\bmssql\b/i },
  { name: 'Oracle', pattern: /\boracle\b/i },
  { name: 'MongoDB', pattern: /\bmongo(?:db)?\b/i },
  { name: 'Redis', pattern: /\bredis\b/i },
  { name: 'Firebase', pattern: /\bfirebase\b/i },
  { name: 'Supabase', pattern: /\bsupabase\b/i },
  { name: 'Docker', pattern: /\bdocker\b/i },
  { name: 'Kubernetes', pattern: /\bkubernetes\b|\bk8s\b/i },
  { name: 'AWS', pattern: /\baws\b|\bamazon web services\b/i },
  { name: 'Azure', pattern: /\bazure\b/i },
  { name: 'Google Cloud', pattern: /\bgcp\b|\bgoogle cloud\b/i },
  { name: 'Git', pattern: /\bgit\b/i },
  { name: 'GitHub', pattern: /\bgithub\b/i },
  { name: 'Linux', pattern: /\blinux\b/i },
  { name: 'REST API', pattern: /\brest(?:ful)?\b|\bapi[s]?\s+rest\b/i },
  { name: 'GraphQL', pattern: /\bgraphql\b/i },
  { name: 'Microservicios', pattern: /\bmicroservicios?\b/i },
  { name: 'Scrum', pattern: /\bscrum\b/i },
  { name: 'Agile', pattern: /\bagile\b|\bágil(?:es)?\b/i },
  { name: 'Machine Learning', pattern: /\bmachine\s+learning\b/i },
  { name: 'Inteligencia Artificial', pattern: /\binteligencia artificial\b|\bartificial intelligence\b|\bia\s+generativa\b/i },
  { name: 'Power BI', pattern: /\bpower\s*bi\b/i },
  { name: 'Excel', pattern: /\bexcel\b/i },
  { name: 'SAP', pattern: /\bsap\b/i },
  { name: 'Salesforce', pattern: /\bsalesforce\b/i },
  { name: 'Scrapy', pattern: /\bscrapy\b/i },
  { name: 'Selenium', pattern: /\bselenium\b/i },
  { name: 'Playwright', pattern: /\bplaywright\b/i },
  { name: 'Puppeteer', pattern: /\bpuppeteer\b/i },
  { name: 'JSON', pattern: /\bjson\b/i },
  { name: 'Kafka', pattern: /\bkafka\b/i },
  { name: 'Terraform', pattern: /\bterraform\b/i },
  { name: 'Jest', pattern: /\bjest\b/i },
  { name: 'Cypress', pattern: /\bcypress\b/i },
  { name: 'Figma', pattern: /\bfigma\b/i },
  { name: 'Automatización', pattern: /\bautomatizaci[oó]n\b|\brpa\b/i },
  { name: 'Contabilidad', pattern: /\bcontabilidad\b|\bcontable\b/i },
  { name: 'Atención al cliente', pattern: /\batencion al cliente\b|\batencion a publico\b/i },
  { name: 'Ventas', pattern: /\bventas\b|\bvendedor\b/i },
  { name: 'Logística', pattern: /\blogistica\b|\bbodega\b/i },
  { name: 'Inglés', pattern: /\bingles\b|\benglish\b/i },
];

/** Extrae tecnologías/habilidades conocidas de un texto. */
export function extractTechnologies(text: string): string[] {
  if (!text) return [];
  const found = new Set<string>();
  for (const tech of TECH_DICTIONARY) {
    if (tech.pattern.test(text)) found.add(tech.name);
  }
  return Array.from(found);
}

/** Lista pública de tecnologías canónicas (para sugerencias en frontend). */
export function knownTechnologies(): string[] {
  return TECH_DICTIONARY.map((t) => t.name);
}

/** Convierte un monto textual (ej. "900.000", "1.200", "900 mil") a número CLP. */
function parseAmount(raw: string, mil = false): number | null {
  if (!raw) return null;
  let text = raw.trim().toLowerCase();
  const isMil = mil || /\bmil\b|\bmillones?\b/.test(text);
  text = text.replace(/\s*(mil|millones?|clp|pesos|brutos?|liquidos?|l[ií]quidos?)\b.*$/i, '').replace(/[.$\s]/g, '');
  if (!/^\d+$/.test(text)) return null;
  let value = parseInt(text, 10);
  if (!Number.isFinite(value)) return null;
  if (/\bmillones?\b/.test(raw.toLowerCase())) value *= 1_000_000;
  else if (isMil && value < 1000) value *= 1000;
  if (value > 0 && value < 1000) value *= 1000; // "900" en contexto sueldo => 900.000
  return value >= 100000 && value <= 100000000 ? value : null;
}

/** Detecta un rango salarial en CLP dentro de un texto. */
export function parseChileanSalary(text: string): { min: number | null; max: number | null; label: string | null } {
  if (!text) return { min: null, max: null, label: null };
  const raw = text.replace(/\u00a0/g, ' ');
  // Rango con $ o CLP: "$900.000 - $1.200.000" / "900.000 a 1.200.000"
  const rangePatterns = [
    /\$\s*([\d.]+)\s*(mil|millones?)?\s*(?:-|–|—|a|hasta)\s*\$?\s*([\d.]+)\s*(mil|millones?)?/i,
    /\b([\d]{3}\.[\d]{3})\s*(?:-|–|a)\s*([\d]{3}\.[\d]{3})\b/,
    /([\d.]+)\s*(mil|millones?)\s*(?:-|–|a|hasta)\s*([\d.]+)\s*(mil|millones?)?/i,
  ];
  for (const re of rangePatterns) {
    const m = raw.match(re);
    if (m) {
      const min = parseAmount(m[1], !!m[2]);
      const max = parseAmount(m[3], !!(m[2] || m[4]));
      if (min && max && max >= min) {
        return { min, max, label: `${formatRange(min, max)}` };
      }
    }
  }
  // Monto único con $ o CLP
  const singlePatterns = [
    /\$\s*([\d.]{4,})\s*(mil|millones?)?/i,
    /(?:sueldo|renta|salario|remuneraci[oó]n)[^$\n]{0,25}\$?\s*([\d.]{4,})\s*(mil|millones?)?/i,
    /([\d.]{4,})\s*(?:clp|pesos)\b/i,
  ];
  for (const re of singlePatterns) {
    const m = raw.match(re);
    if (m) {
      const val = parseAmount(m[1], !!m[2]);
      if (val) return { min: val, max: val, label: formatRange(val, val) };
    }
  }
  return { min: null, max: null, label: null };
}

function formatRange(min: number, max: number): string {
  const fmt = (n: number) => '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return min === max ? `${fmt(min)} CLP` : `${fmt(min)} - ${fmt(max)} CLP`;
}

/** Detecta modalidad de trabajo. */
export function parseModality(text: string): string | null {
  const t = normalizeText(text);
  if (!t) return null;
  if (/\bhibrid[oa]s?\b/.test(t)) return 'Híbrido';
  if (/\bremot[oa]s?\b|\bteletrabajo\b|\bhome office\b|\btrabajo a distancia\b/.test(t)) return 'Remoto';
  if (/\bpresencial(es)?\b/.test(t)) return 'Presencial';
  return null;
}

/** Detecta tipo de contrato. */
export function parseContractType(text: string): string | null {
  const t = normalizeText(text);
  if (!t) return null;
  if (/\bindefinido\b/.test(t)) return 'Indefinido';
  if (/\bplazo fijo\b|\breemplazo\b/.test(t)) return 'Plazo fijo';
  if (/\bpor obra\b|\bproyecto\b/.test(t)) return 'Por obra o proyecto';
  if (/\bhonorarios\b|\bboleta\b/.test(t)) return 'Honorarios';
  if (/\bpart[\s-]?time\b|\bmedio tiempo\b/.test(t)) return 'Part-time';
  if (/\btiempo completo\b|\bjornada completa\b|\bfull[\s-]?time\b/.test(t)) return 'Tiempo completo';
  return null;
}

/** Detecta jornada laboral. */
export function parseWorkday(text: string): string | null {
  const t = normalizeText(text);
  if (!t) return null;
  if (/\bmedia jornada\b|\bmedio tiempo\b|\bpart[\s-]?time\b/.test(t)) return 'Media jornada';
  if (/\bturnos?\b|\brotativ[oa]\b/.test(t)) return 'Turnos';
  if (/\bjornada completa\b|\btiempo completo\b|\bfull[\s-]?time\b/.test(t)) return 'Jornada completa';
  if (/\b4x3\b|\b7x7\b|\b5x2\b/.test(t)) return 'Turnos';
  return null;
}

/** Detecta años de experiencia solicitados. */
export function parseExperienceYears(text: string): { years: number | null; label: string | null } {
  if (!text) return { years: null, label: null };
  const t = normalizeText(text);
  if (/\bsin experiencia\b|\bno se requiere experiencia\b|\bno requiere experiencia\b/.test(t)) {
    return { years: 0, label: 'Sin experiencia previa' };
  }
  const range = t.match(/(\d{1,2})\s*(?:a|-|–|hasta)\s*(\d{1,2})\s*anos?\b/);
  if (range) {
    const min = parseInt(range[1], 10);
    return { years: min, label: `${range[1]} a ${range[2]} años de experiencia` };
  }
  const single = t.match(/(\d{1,2})\s*\+?\s*anos?\b(?:\s+de\s+experiencia)?/);
  const context = /experiencia|anos de exp|experiencia minima|experiencia laboral/.test(t);
  if (single && context) {
    const n = parseInt(single[1], 10);
    if (n >= 0 && n <= 25) return { years: n, label: `${n} año${n === 1 ? '' : 's'} de experiencia` };
  }
  if (/\bexperiencia\b/.test(t)) return { years: null, label: 'Experiencia solicitada (sin años especificados)' };
  return { years: null, label: null };
}

/** Nivel educacional detectado (1 media, 2 técnico, 3 profesional, 4 magíster, 5 doctorado). */
export function parseEducationLevel(text: string): { level: number; label: string | null } {
  const t = normalizeText(text);
  if (!t) return { level: 0, label: null };
  if (/\bdoctorado\b|\bphd\b/.test(t)) return { level: 5, label: 'Doctorado' };
  if (/\bmagister\b|\bmaster\b|\bmba\b/.test(t)) return { level: 4, label: 'Magíster' };
  if (/\btitulo profesional\b|\bingenier[ií]a\b|\bingeniero\b|\blicenciatura\b|\blicenciado\b|\barquitectura\b|\bcontador auditor\b|\bprofesional\b/.test(t)) {
    return { level: 3, label: 'Título profesional / Licenciatura' };
  }
  if (/\btecnico\b|\bt[eé]cnica\b|\bip\b|\bcfd\b|\btecnico nivel superior\b/.test(t)) {
    return { level: 2, label: 'Técnico nivel superior' };
  }
  if (/\bensenanza media\b|\bmedia completa\b|\blicencia de ensenanza media\b/.test(t)) {
    return { level: 1, label: 'Enseñanza media completa' };
  }
  return { level: 0, label: null };
}

/** Detecta fecha de publicación expresada en texto relativo o absoluto. */
export function parsePublishedDate(text: string, now = new Date()): string | null {
  if (!text) return null;
  const raw = text.replace(/\u00a0/g, ' ');
  const iso = raw.match(/\b(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2})?))?/);
  if (iso) {
    const d = new Date(iso[2] ? `${iso[1]}T${iso[2]}` : `${iso[1]}T12:00:00`);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  const t = normalizeText(raw);
  if (/\bhace\s+(menos de\s+)?1\s+minuto\b|\bahora\b|\brecien\b/.test(t)) return now.toISOString();
  let m = t.match(/hace\s+(\d{1,3})\s*(minutos?|mins?)\b/);
  if (m) return new Date(now.getTime() - parseInt(m[1], 10) * 60000).toISOString();
  m = t.match(/hace\s+(\d{1,3})\s*(horas?|hrs?)\b/) || t.match(/\bhace\s+(\d{1,3})\s*h\b/);
  if (m) return new Date(now.getTime() - parseInt(m[1], 10) * 3600000).toISOString();
  if (/\bhoy\b|\bpublicada hoy\b/.test(t)) return now.toISOString();
  if (/\bayer\b/.test(t)) return new Date(now.getTime() - 86400000).toISOString();
  m = t.match(/hace\s+(\d{1,3})\s*dias?\b/) || t.match(/\bhace\s+(\d{1,3})\s*d\b/);
  if (m) return new Date(now.getTime() - parseInt(m[1], 10) * 86400000).toISOString();
  const months: Record<string, number> = {
    enero: 0, febrero: 1, marzo: 2, abril: 3, mayo: 4, junio: 5, julio: 6, agosto: 7,
    septiembre: 8, setiembre: 8, octubre: 9, noviembre: 10, diciembre: 11,
  };
  m = t.match(/(\d{1,2})\s+de\s+([a-z]+)(?:\s+de\s+(\d{4}))?/);
  if (m && months[m[2]] !== undefined) {
    const day = parseInt(m[1], 10);
    const year = m[3] ? parseInt(m[3], 10) : now.getFullYear();
    const d = new Date(year, months[m[2]], day, 12, 0, 0);
    if (!Number.isNaN(d.getTime()) && d.getTime() <= now.getTime() + 86400000) return d.toISOString();
  }
  return null;
}

/** Mapa de ciudades/comunas frecuentes a región de Chile. */
const CITY_REGION: Array<[RegExp, string]> = [
  [/\bsantiago\b|\bprovidencia\b|\blas condes\b|\bmaipu\b|\bpuente alto\b|\bnuñoa\b|\bla florida\b|\bvitacura\b|\bcolina\b|\bmelipilla\b|\btalagante\b|\bsan bernardo\b|\bpenalolen\b|\bmacul\b|\bretiro\b/, 'Región Metropolitana'],
  [/\bvalparaiso\b|\bvina del mar\b|\bquilpue\b|\bsan antonio\b|\bconcon\b|\bquillota\b|\blos andes\b/, 'Valparaíso'],
  [/\bconcepcion\b|\btalcahuano\b|\bbio bio\b|\blos angeles\b|\bchiguayante\b|\bsan pedro de la paz\b|\bcoronel\b|\blota\b/, 'Biobío'],
  [/\bantofagasta\b|\bcalama\b|\bmejillones\b|\btocopilla\b/, 'Antofagasta'],
  [/\btemuco\b|\bpadre las casas\b|\bvillarrica\b|\bpucon\b|\bangol\b/, 'La Araucanía'],
  [/\brancagua\b|\bsan fernando\b|\bsanta cruz\b|\bmachalí\b|\bmachali\b/, 'O\'Higgins'],
  [/\btalca\b|\bcurico\b|\blinares\b|\bconstitucion\b|\bparral\b/, 'Maule'],
  [/\bchillan\b|\bsan carlos\b/, 'Ñuble'],
  [/\bla serena\b|\bcoquimbo\b|\bovalle\b|\billapel\b/, 'Coquimbo'],
  [/\biqqique\b|\biquique\b|\balto hospicio\b/, 'Tarapacá'],
  [/\barica\b|\bputre\b/, 'Arica y Parinacota'],
  [/\bpuerto montt\b|\bcastro\b|\bosorno\b|\bpuerto varas\b/, 'Los Lagos'],
  [/\bvaldivia\b|\bcastro\b|\bcorral\b/, 'Los Ríos'],
  [/\bcopiapo\b|\bvallenar\b|\bcaldera\b/, 'Atacama'],
  [/\bpunta arenas\b|\bpuerto natales\b/, 'Magallanes'],
  [/\bcoyhaique\b|\baysen\b/, 'Aysén'],
];

/** Deduce región y comuna desde un texto de ubicación. */
export function mapRegionCommune(location: string | null | undefined): { region: string | null; commune: string | null } {
  const raw = (location || '').trim();
  if (!raw) return { region: null, commune: null };
  const t = normalizeText(raw);
  let region: string | null = null;
  if (/region metropolitana|\brm\b/.test(t)) region = 'Región Metropolitana';
  else if (/region de valparaiso|region de valparaiso/.test(t)) region = 'Valparaíso';
  else {
    for (const [re, name] of CITY_REGION) {
      if (re.test(t)) { region = name; break; }
    }
  }
  // Comuna: primer segmento antes de coma/guion/barra que no sea "chile" o región
  const first = raw.split(/[,/|·–-]/).map((s) => s.trim()).filter(Boolean)[0] || null;
  const commune = first && !/chile|region|remoto/i.test(first) ? first : null;
  return { region, commune };
}

/** Resume requisitos obligatorios y deseables desde la descripción de una oferta. */
export function extractRequirements(summary: string): { must: string[]; nice: string[] } {
  const text = (summary || '').replace(/\r/g, '');
  if (!text.trim()) return { must: [], nice: [] };

  const lines = text
    .split(/\n+/)
    .map((l) => l.replace(/^[\s•\-*·▪◦]+/, '').trim())
    .filter((l) => l.length >= 8 && l.length <= 300);

  const must: string[] = [];
  const nice: string[] = [];
  let mode: 'must' | 'nice' | 'none' = 'none';

  for (const rawLine of lines) {
    const t = normalizeText(rawLine);
    if (/^(requisitos deseables|deseables?|opcional|no excluyente)\b/.test(t)) {
      mode = 'nice';
      if (rawLine.includes(':')) {
        const item = rawLine.slice(rawLine.indexOf(':') + 1).trim();
        if (item) nice.push(truncate(item, 220));
      }
      continue;
    }
    if (/^(requisitos|requerimientos|buscamos|necesitamos|se requiere|se solicita|perfil del cargo|que buscamos|funciones y requisitos|requisitos del cargo|requisitos excluyentes)/.test(t)) {
      mode = 'must';
      const rest = rawLine.replace(/^[^:]{2,50}:\s*/, '').trim();
      if (rest && rest.length >= 8 && rest !== rawLine) must.push(truncate(rest, 220));
      continue;
    }
    if (/^(deseable|deseables|requisitos deseables|sera un plus|plus|beneficios|ofrecemos|que ofrecemos|condiciones|funciones)/.test(t)) {
      mode = /deseable|plus/.test(t) ? 'nice' : 'none';
      if (/funciones/.test(t)) mode = 'none';
      continue;
    }
    if (mode === 'none') continue;
    if (rawLine.length < 10) continue;
    if (/^(beneficios|ofrecemos|postula|te invitamos|envia tu cv|sueldo|renta|salario|remuneracion|jornada|contrato|modalidad|ubicacion|horario)/i.test(normalizeText(rawLine))) continue;
    (mode === 'must' ? must : nice).push(truncate(rawLine.replace(/\s+/g, ' '), 220));
    if (must.length + nice.length >= 30) break;
  }

  // Si no hay secciones claras, usar tecnologías detectadas como requisitos principales
  if (must.length === 0 && nice.length === 0) {
    const techs = extractTechnologies(text);
    if (techs.length > 0) must.push(`Manejo de ${techs.slice(0, 8).join(', ')}`);
  }

  return { must: dedupeStrings(must).slice(0, 12), nice: dedupeStrings(nice).slice(0, 10) };
}

function dedupeStrings(arr: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of arr) {
    const k = normalizeText(s);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(s);
  }
  return out;
}

/** Resultado normalizado del análisis textual de una oferta. */
export interface ParsedJobDetails {
  summary: string;
  salary_min: number | null;
  salary_max: number | null;
  salary_text: string | null;
  modality: string | null;
  contract_type: string | null;
  workday: string | null;
  experience_text: string | null;
  experience_years: number | null;
  education: string | null;
  published_at: string | null;
  technologies: string[];
  requirements_must: string[];
  requirements_nice: string[];
  region: string | null;
  commune: string | null;
}

/** Analiza el texto de una oferta y extrae todos los campos estructurados. */
export function parseJobDetails(job: Partial<JobOfferPayload> & { summary?: string | null }): ParsedJobDetails {
  const summary = cleanString(job.summary || '', 20000);
  const combined = `${job.title || ''}\n${summary}`;
  const salary = parseChileanSalary(`${job.salary_text || ''}\n${summary}`);
  const exp = parseExperienceYears(job.experience_text || summary);
  const edu = parseEducationLevel(job.education || summary);
  const reqs = extractRequirements(summary);
  const techs = Array.from(new Set([
    ...(Array.isArray(job.technologies) ? job.technologies : []),
    ...extractTechnologies(combined),
  ]));

  const listToText = (value: any): string | null => {
    if (!value) return null;
    if (typeof value === 'string') return truncate(value, 2000);
    if (Array.isArray(value)) return value.length ? JSON.stringify(value.map((v) => truncate(String(v), 300)).slice(0, 20)) : null;
    return null;
  };

  return {
    summary,
    salary_min: job.salary_min ?? salary.min,
    salary_max: job.salary_max ?? salary.max,
    salary_text: job.salary_text || salary.label,
    modality: job.modality || parseModality(summary),
    contract_type: job.contract_type || parseContractType(summary),
    workday: job.workday || parseWorkday(summary),
    experience_text: job.experience_text || exp.label,
    experience_years: job.experience_years ?? exp.years,
    education: job.education || edu.label,
    published_at: job.published_at || parsePublishedDate(summary),
    technologies: techs,
    requirements_must: Array.isArray(job.requirements_must) && job.requirements_must.length ? dedupeStrings(job.requirements_must).slice(0, 12) : reqs.must,
    requirements_nice: Array.isArray(job.requirements_nice) && job.requirements_nice.length ? dedupeStrings(job.requirements_nice).slice(0, 10) : reqs.nice,
    region: job.region || mapRegionCommune(job.location).region,
    commune: job.commune || mapRegionCommune(job.location).commune,
  };
}

/** Convierte la lista de beneficios en texto/JSON almacenable. */
export function benefitsToText(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return truncate(value, 2000);
  if (Array.isArray(value)) {
    const clean = value.map((v) => truncate(String(v), 300)).filter(Boolean).slice(0, 20);
    return clean.length ? JSON.stringify(clean) : null;
  }
  return null;
}

/** Obtiene la lista de tecnologías guardada como JSON en un registro. */
export function jobTechnologies(job: Partial<JobRecord>): string[] {
  if (Array.isArray(job.technologies)) {
    const arr = (job.technologies as unknown as string[]).filter((x) => typeof x === 'string');
    if (arr.length) return arr;
  }
  const fromCol = safeJsonParse<string[]>(job.technologies, []);
  if (Array.isArray(fromCol) && fromCol.length) return fromCol.filter((x) => typeof x === 'string');
  return extractTechnologies(`${job.title || ''}\n${job.summary || ''}`);
}

/** Obtiene requisitos como arreglo desde JSON. */
export function jobRequirements(field: string | null | undefined): string[] {
  const arr = safeJsonParse<string[]>(field, []);
  return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : [];
}

/** Extrae palabras clave principales de un texto (frecuencia ponderada, sin stopwords). */
export function extractKeywords(text: string, max = 25): string[] {
  const tokens = tokenize(text);
  const counts = new Map<string, number>();
  for (const token of tokens) {
    if (token.length < 4) continue;
    counts.set(token, (counts.get(token) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([token]) => token);
}

/** Versión HTML -> texto plano segura para prompts y UI. */
export function htmlToPlainText(html: string): string {
  return stripHtml(html);
}
