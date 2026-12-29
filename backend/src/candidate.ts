import { getDb } from './db';
import { getCvTextCached, computeCvHash } from './cvService';
import { parseChileanSalary, parseEducationLevel, parseExperienceYears, mapRegionCommune, extractTechnologies } from './bot/jobParser';
import { normalizeText, sha256, tokenize } from './utils/text';
import type { CandidateContext, UserProfile } from './types';

/** Carga el perfil guardado en la base de datos (sin modificarlo). */
export async function loadProfile(): Promise<UserProfile> {
  try {
    const row = await getDb().get('SELECT data FROM user_profile WHERE id = 1');
    if (!row?.data) return {};
    const parsed = JSON.parse(row.data);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** Divide una lista escrita por el usuario (comas, punto y coma, líneas, pipes). */
export function splitUserList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
  if (typeof value !== 'string') return [];
  return value
    .split(/[,;\n|•]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .slice(0, 120);
}

/** Infiere años de experiencia a partir de rangos de fechas en el CV. */
export function inferYearsFromCv(cvText: string): number | null {
  if (!cvText) return null;
  const nowYear = new Date().getFullYear();
  const re = /\b(19[89]\d|20[0-2]\d)\s*(?:-|–|—|a|hasta)\s*((?:19|20)\d{2}|actual(?:idad)?|presente|hoy)\b/gi;
  let minStart: number | null = null;
  let maxEnd: number | null = null;
  let matches = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cvText)) !== null) {
    const start = parseInt(m[1], 10);
    const endRaw = m[2].toLowerCase();
    const end = /actual|presente|hoy/.test(endRaw) ? nowYear : parseInt(endRaw, 10);
    if (start >= 1980 && start <= nowYear + 1 && end >= start && end <= nowYear + 1) {
      minStart = minStart === null ? start : Math.min(minStart, start);
      maxEnd = maxEnd === null ? end : Math.max(maxEnd, end);
      matches++;
    }
  }
  if (matches === 0 || minStart === null || maxEnd === null) return null;
  const years = maxEnd - minStart;
  return years >= 0 && years <= 50 ? years : null;
}

/** Extrae preferencias positivas y negativas desde texto libre del perfil. */
export function parsePreferences(text: string): { positive: Set<string>; negative: Set<string> } {
  const positive = new Set<string>();
  const negative = new Set<string>();
  if (!text) return { positive, negative };
  const segments = text.split(/[\n.;!?]+/).map((s) => s.trim()).filter(Boolean);
  for (const segment of segments) {
    const norm = normalizeText(segment);
    if (!norm) continue;
    const isNegative = /\b(no quiero|no me interesa|no busco|evitar|descarta|descartar|excluir|excluye|sin |no acepto|no deseable|rechazar)\b/.test(norm);
    const cleaned = norm.replace(/\b(prefiero|me interesa|busco|quiero|ojala|idealmente|evitar|descarta|descartar|excluir|excluye|no quiero|no me interesa|no busco|no acepto)\b/g, ' ');
    for (const token of tokenize(cleaned)) {
      if (isNegative) negative.add(token);
      else positive.add(token);
    }
  }
  return { positive, negative };
}

function matchesTech(tech: string, skillsTextNorm: string, skillTokens: Set<string>): boolean {
  const norm = normalizeText(tech);
  if (!norm) return false;
  if (skillsTextNorm.includes(norm)) return true;
  const tokens = norm.split(' ').filter((t) => t.length >= 2);
  return tokens.length > 0 && tokens.every((t) => skillTokens.has(t));
}

/** Indica si el candidato posee (según perfil/CV) una tecnología o habilidad. */
export function candidateHasSkill(tech: string, ctx: CandidateContext): boolean {
  const normSkills = normalizeText(ctx.profile.skills || '') + ' ' + normalizeText(ctx.profile.keywords || '') + ' ' + normalizeText(ctx.cvText || '');
  return matchesTech(tech, normSkills, ctx.skillTokens);
}

/** Hash del perfil que afecta la compatibilidad (cambia si cambian datos relevantes). */
export function computeProfileHash(profile: UserProfile, cvHash: string | null): string {
  const relevant = {
    keywords: profile.keywords || '',
    aiInstructions: profile.aiInstructions || '',
    preferences: profile.preferences || '',
    skills: profile.skills || '',
    yearsExperience: profile.yearsExperience || '',
    education: profile.education || '',
    region: profile.region || '',
    commune: profile.commune || '',
    location: profile.location || '',
    preferredModality: profile.preferredModality || '',
    expectedSalary: profile.expectedSalary || '',
    cvHash: cvHash || '',
  };
  return sha256(JSON.stringify(relevant)).slice(0, 32);
}

/**
 * Construye el contexto del candidato (perfil + CV + datos derivados) para evaluar
 * compatibilidad, filtrar ofertas y redactar respuestas.
 */
export async function buildCandidateContext(profileInput?: UserProfile): Promise<CandidateContext> {
  const profile = profileInput && Object.keys(profileInput).length > 0 ? profileInput : await loadProfile();
  const { text: cvText, hash: cvHash } = await getCvTextCached(profile.cvPath);

  const skillsList = splitUserList(profile.skills);
  const keywordList = splitUserList(profile.keywords);
  const cvTechs = cvText ? extractTechnologies(cvText) : [];
  const allSkills = Array.from(new Set([...skillsList, ...cvTechs, ...keywordList])).slice(0, 150);

  const skillsText = [profile.skills || '', profile.keywords || '', cvTechs.join(' '), cvText || ''].join(' ');
  const skillTokens = new Set(tokenize(skillsText));

  const candidateTokens = new Set<string>([
    ...tokenize(profile.keywords || ''),
    ...tokenize(profile.skills || ''),
    ...tokenize(profile.preferences || ''),
    ...tokenize(cvText ? cvText.slice(0, 8000) : ''),
    ...skillTokens,
  ]);

  // Años de experiencia: perfil primero, luego CV
  const profileYears = parseExperienceYears(String(profile.yearsExperience || ''));
  let yearsExperience: number | null = null;
  if (profile.yearsExperience !== undefined && profile.yearsExperience !== null && String(profile.yearsExperience).trim() !== '') {
    const raw = String(profile.yearsExperience).toLowerCase();
    if (/\bsin experiencia\b|\b0\b|\bninguna\b/.test(raw)) yearsExperience = 0;
    else {
      const m = raw.match(/(\d{1,2})/);
      yearsExperience = m ? parseInt(m[1], 10) : profileYears.years;
    }
  }
  if (yearsExperience === null && cvText) yearsExperience = inferYearsFromCv(cvText);

  // Formación: perfil primero, luego CV
  let edu = parseEducationLevel(String(profile.education || ''));
  if (edu.level === 0 && cvText) edu = parseEducationLevel(cvText.slice(0, 8000));

  const locationText = [profile.commune, profile.location, profile.region].filter(Boolean).join(', ').trim();
  const mapped = mapRegionCommune(locationText);
  const region = profile.region || mapped.region || '';

  const modalityRaw = String(profile.preferredModality || '').trim();
  const preferredModality = modalityRaw || '';

  const expectedRaw = String(profile.expectedSalary || '').trim();
  let salary = parseChileanSalary(expectedRaw);
  if (salary.min === null && expectedRaw) {
    // Aceptar montos simples escritos por el usuario: "900.000", "900 mil", "1,2 millones", "$900000"
    const m = expectedRaw.match(/(\d{1,3}(?:[.,]\d{3})+|\d{3,})\s*(mil|millones?|k\b)?/i);
    if (m) {
      const suffix = (m[2] || '').toLowerCase();
      let value = parseInt(m[1].replace(/[.,]/g, ''), 10);
      if (/mil|k/.test(suffix)) value *= 1000;
      else if (/millon/.test(suffix)) value *= 1000000;
      else if (value < 50000) value *= 1000;
      if (Number.isFinite(value) && value >= 100000 && value <= 100000000) {
        salary = { min: value, max: value, label: `$${value.toLocaleString('es-CL')} CLP` };
      }
    }
  }
  const prefsText = [profile.preferences || '', profile.aiInstructions || ''].filter(Boolean).join('\n');
  const { positive, negative } = parsePreferences(prefsText);

  return {
    profile,
    profileHash: computeProfileHash(profile, cvHash),
    cvHash,
    cvText,
    skills: allSkills,
    skillTokens,
    candidateTokens,
    keywords: keywordList,
    yearsExperience,
    educationLevel: edu.level,
    educationLabel: edu.label || String(profile.education || ''),
    locationText,
    region,
    preferredModality,
    expectedSalaryMin: salary.min,
    expectedSalaryMax: salary.max,
    preferencesText: prefsText,
    positiveTokens: positive,
    negativeTokens: negative,
  };
}

/** Hash del perfil actual (para decidir cuándo recalcular compatibilidades). */
export async function getCurrentProfileHash(): Promise<{ profileHash: string; cvHash: string | null; profile: UserProfile }> {
  const profile = await loadProfile();
  const cvHash = computeCvHash(profile.cvPath);
  return { profileHash: computeProfileHash(profile, cvHash), cvHash, profile };
}
