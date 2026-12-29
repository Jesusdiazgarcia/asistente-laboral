import { roleReason, reviewOffer } from './opportunities';
import {
  CRITERIA_LABELS,
  CRITERIA_WEIGHTS,
  type BreakdownEntry,
  type CandidateContext,
  type CompatibilityBreakdown,
  type CompatibilityColor,
  type CompatibilityConfidence,
  type CompatibilityDetails,
  type CriterionKey,
  type JobRecord,
} from './types';
import {
  extractRequirements,
  extractTechnologies,
  jobRequirements,
  jobTechnologies,
  mapRegionCommune,
  parseEducationLevel,
  parseExperienceYears,
  parseModality,
  parsePublishedDate,
} from './bot/jobParser';
import { candidateHasSkill } from './candidate';
import { jaccard, normalizeText, tokenize, truncate, safeJsonParse, formatClp } from './utils/text';

export const DISCLAIMER = 'La puntuación representa compatibilidad estimada con el puesto, nunca una probabilidad garantizada de contratación.';
const CRITERIA_ORDER: CriterionKey[] = ['skills', 'experience', 'role', 'education', 'location', 'modality', 'salary', 'preferences'];

/** Evaluación cruda de la IA o local para cada criterio (0..1 o null si no aplica). */
export interface AIAssessment {
  approved: boolean | null;
  scores: Partial<Record<CriterionKey, number | null>>;
  reasons: Partial<Record<CriterionKey, string>>;
  matchedSkills: string[];
  missingSkills: string[];
  matchedRequirements: string[];
  missingRequirements: string[];
  recommendation: string;
  confidence: CompatibilityConfidence | null;
}

/** Clasificación visual según puntuación 0-100. */
export function classifyScore(score: number): {
  classification: string;
  color: CompatibilityColor;
  emoji: string;
  recommendation: string;
} {
  const s = Math.max(0, Math.min(100, Math.round(score)));
  if (s >= 90) {
    return {
      classification: 'Excelente compatibilidad',
      color: 'green',
      emoji: '🟢',
      recommendation: 'Postular con prioridad: el perfil calza muy bien con los requisitos.',
    };
  }
  if (s >= 75) {
    return {
      classification: 'Alta compatibilidad',
      color: 'green',
      emoji: '🟢',
      recommendation: 'Postular con prioridad: cumples la mayor parte de lo solicitado.',
    };
  }
  if (s >= 60) {
    return {
      classification: 'Compatibilidad media',
      color: 'yellow',
      emoji: '🟡',
      recommendation: 'Postular si te interesa el cargo; refuerza en tu presentación los requisitos faltantes.',
    };
  }
  if (s >= 40) {
    return {
      classification: 'Compatibilidad baja',
      color: 'orange',
      emoji: '🟠',
      recommendation: 'Revisar con atención antes de postular: hay requisitos importantes por cubrir.',
    };
  }
  return {
    classification: 'Muy baja compatibilidad',
    color: 'red',
    emoji: '🔴',
    recommendation: 'Postula solo si cumples requisitos clave que no aparecen en tu perfil.',
  };
}

/** Calcula la puntuación 0-100 normalizando las ponderaciones de los criterios con información. */
export function computeBreakdownScore(breakdown: CompatibilityBreakdown): number {
  let weighted = 0;
  let totalWeight = 0;
  for (const key of CRITERIA_ORDER) {
    const entry = breakdown[key];
    if (!entry || entry.score === null || !Number.isFinite(entry.score)) continue;
    const clamped = Math.max(0, Math.min(1, entry.score));
    weighted += clamped * entry.weight;
    totalWeight += entry.weight;
  }
  if (totalWeight <= 0) return 0;
  return Math.round((weighted / totalWeight) * 100);
}

function getJobText(job: Partial<JobRecord>): string {
  return `${job.title || ''}\n${job.summary || ''}`;
}

function getJobModality(job: Partial<JobRecord>): string | null {
  return job.modality || parseModality(getJobText(job));
}

function getJobPublished(job: Partial<JobRecord>): string | null {
  return job.published_at || parsePublishedDate(job.summary || '');
}

function uniqStrings(values: string[], max = 12): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const clean = truncate(value, 180);
    const key = normalizeText(clean);
    if (!clean || !key || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= max) break;
  }
  return out;
}

/** Análisis local de compatibilidad (sin IA). Usa perfil, CV y texto de la oferta. */
export function analyzeCompatibilityLocal(job: Partial<JobRecord>, ctx: CandidateContext): CompatibilityDetails {
  const text = getJobText(job);
  const textNorm = normalizeText(text);
  const titleTokens = new Set(tokenize(job.title || ''));
  const jobTechs = jobTechnologies(job).length ? jobTechnologies(job) : extractTechnologies(text);
  const reqs = {
    must: jobRequirements(job.requirements_must).length ? jobRequirements(job.requirements_must) : extractRequirements(job.summary || '').must,
    nice: jobRequirements(job.requirements_nice).length ? jobRequirements(job.requirements_nice) : extractRequirements(job.summary || '').nice,
  };
  const hasCandidateSkills = ctx.skills.length > 0;

  // --- 1. Habilidades técnicas (30) ---
  const matchedSkills: string[] = [];
  const missingSkills: string[] = [];
  let skillsEntry: BreakdownEntry;
  if (jobTechs.length > 0) {
    for (const tech of jobTechs) {
      if (candidateHasSkill(tech, ctx)) matchedSkills.push(tech);
      else missingSkills.push(tech);
    }
    if (!hasCandidateSkills) {
      skillsEntry = { weight: CRITERIA_WEIGHTS.skills, score: null, reason: 'Sin habilidades declaradas en el perfil ni CV.' };
    } else {
      const ratio = matchedSkills.length / jobTechs.length;
      skillsEntry = {
        weight: CRITERIA_WEIGHTS.skills,
        score: ratio,
        reason: `Coinciden ${matchedSkills.length} de ${jobTechs.length} tecnologías/habilidades solicitadas.`,
      };
    }
  } else if (text.trim()) {
    // Sin tecnologías reconocibles: comparar palabras del cargo con vocabulario del candidato
    if (!hasCandidateSkills || titleTokens.size === 0) {
      skillsEntry = { weight: CRITERIA_WEIGHTS.skills, score: null, reason: 'La oferta no detalla habilidades técnicas y el perfil no tiene suficiente información.' };
    } else {
      let hits = 0;
      for (const t of titleTokens) if (ctx.skillTokens.has(t)) hits++;
      const roleOverlap = hits / titleTokens.size;
      if (roleOverlap > 0) {
        skillsEntry = { weight: CRITERIA_WEIGHTS.skills, score: Math.min(1, roleOverlap), reason: `El cargo comparte ${hits} de ${titleTokens.size} términos con tu perfil.` };
      } else if (textNorm.length > 0 && ctx.skillTokens.size > 0) {
        const jobTokens = new Set(tokenize(text).slice(0, 80));
        const overlap = jaccard(jobTokens, ctx.skillTokens);
        const score = Math.min(0.6, overlap * 2.5);
        skillsEntry = { weight: CRITERIA_WEIGHTS.skills, score, reason: 'La oferta no especifica tecnologías; se comparó el texto general con tu perfil.' };
        for (const t of jobTokens) {
          if (ctx.skillTokens.has(t) && matchedSkills.length < 8) matchedSkills.push(t);
        }
      } else {
        skillsEntry = { weight: CRITERIA_WEIGHTS.skills, score: null, reason: 'Sin información suficiente para evaluar habilidades.' };
      }
    }
  } else {
    skillsEntry = { weight: CRITERIA_WEIGHTS.skills, score: null, reason: 'La oferta no tiene descripción para evaluar habilidades.' };
  }

  // --- 2. Experiencia laboral (20) ---
  const expParsed = parseExperienceYears(job.experience_text || job.summary || '');
  const requiredYears = job.experience_years ?? expParsed.years;
  let experienceEntry: BreakdownEntry;
  if (ctx.yearsExperience === null && requiredYears === null) {
    experienceEntry = { weight: CRITERIA_WEIGHTS.experience, score: null, reason: 'No se informa experiencia requerida ni años en tu perfil/CV.' };
  } else if (requiredYears === null) {
    if (ctx.yearsExperience !== null && ctx.yearsExperience > 0) {
      experienceEntry = { weight: CRITERIA_WEIGHTS.experience, score: 0.75, reason: `La oferta no especifica años de experiencia; tu perfil declara ${ctx.yearsExperience} año(s).` };
    } else {
      experienceEntry = { weight: CRITERIA_WEIGHTS.experience, score: null, reason: 'La oferta no especifica experiencia requerida.' };
    }
  } else if (ctx.yearsExperience === null) {
    experienceEntry = { weight: CRITERIA_WEIGHTS.experience, score: 0.35, reason: `La oferta solicita ${requiredYears} año(s) de experiencia y no hay años declarados en tu perfil/CV.` };
  } else if (requiredYears === 0) {
    experienceEntry = { weight: CRITERIA_WEIGHTS.experience, score: 1, reason: 'La oferta no exige experiencia previa.' };
  } else if (ctx.yearsExperience >= requiredYears) {
    experienceEntry = { weight: CRITERIA_WEIGHTS.experience, score: 1, reason: `Tu experiencia (${ctx.yearsExperience} año(s)) cubre los ${requiredYears} año(s) solicitados.` };
  } else {
    const ratio = ctx.yearsExperience / requiredYears;
    experienceEntry = { weight: CRITERIA_WEIGHTS.experience, score: Math.max(0.1, ratio), reason: `La oferta solicita ${requiredYears} año(s) y tu perfil declara ${ctx.yearsExperience}.` };
  }

  // --- 3. Compatibilidad con el cargo (15) ---
  let roleEntry: BreakdownEntry;
  if (titleTokens.size === 0) {
    roleEntry = { weight: CRITERIA_WEIGHTS.role, score: null, reason: 'Sin título de cargo para comparar.' };
  } else if (ctx.candidateTokens.size === 0) {
    roleEntry = { weight: CRITERIA_WEIGHTS.role, score: null, reason: 'Sin palabras clave ni CV para comparar el cargo.' };
  } else {
    let hits = 0;
    for (const t of titleTokens) if (ctx.candidateTokens.has(t)) hits++;
    const score = hits / titleTokens.size;
    roleEntry = {
      weight: CRITERIA_WEIGHTS.role,
      score,
      reason: hits > 0
        ? `El título del cargo coincide en ${hits} de ${titleTokens.size} términos con tu perfil (${Array.from(titleTokens).filter((t) => ctx.candidateTokens.has(t)).slice(0, 4).join(', ')}).`
        : 'El título del cargo no coincide con tus palabras clave ni experiencia del CV.',
    };
  }

  const affinity = roleReason(job.title || '', ctx);
  if (affinity && (roleEntry.score ?? 0) < 0.72) {
    roleEntry = { weight: CRITERIA_WEIGHTS.role, score: 0.72, reason: affinity };
  }

  // --- 4. Formación académica (10) ---
  const eduReq = parseEducationLevel(job.education || job.summary || '');
  const requiredLevel = eduReq.level;
  let educationEntry: BreakdownEntry;
  if (requiredLevel === 0) {
    educationEntry = { weight: CRITERIA_WEIGHTS.education, score: null, reason: 'La oferta no especifica formación académica requerida.' };
  } else if (ctx.educationLevel === 0) {
    educationEntry = { weight: CRITERIA_WEIGHTS.education, score: 0, reason: `La oferta pide ${eduReq.label || 'formación'} y no hay formación declarada en tu perfil/CV.` };
  } else if (ctx.educationLevel >= requiredLevel) {
    educationEntry = { weight: CRITERIA_WEIGHTS.education, score: 1, reason: `Tu formación (${ctx.educationLabel}) cumple el requisito (${eduReq.label}).` };
  } else {
    educationEntry = { weight: CRITERIA_WEIGHTS.education, score: 0.4, reason: `La oferta pide ${eduReq.label} y tu perfil indica ${ctx.educationLabel}.` };
  }

  // --- 5. Ubicación (10) ---
  const jobModality = getJobModality(job);
  const jobLocation = job.location || '';
  const jobLocNorm = normalizeText(jobLocation);
  const jobGeo = mapRegionCommune(jobLocation);
  let locationEntry: BreakdownEntry;
  if (jobModality === 'Remoto' || /\bremoto\b|\bteletrabajo\b/.test(textNorm)) {
    locationEntry = { weight: CRITERIA_WEIGHTS.location, score: 1, reason: 'La oferta es remota: la ubicación no es una barrera.' };
  } else if (!jobLocation || /sin especificar|no especificada|confidencial/.test(jobLocNorm)) {
    locationEntry = { weight: CRITERIA_WEIGHTS.location, score: null, reason: 'La oferta no especifica ubicación.' };
  } else if (!ctx.locationText) {
    locationEntry = { weight: CRITERIA_WEIGHTS.location, score: null, reason: 'No has indicado tu ubicación en el perfil.' };
  } else {
    const candLocNorm = normalizeText(ctx.locationText);
    const candTokens = new Set(tokenize(ctx.locationText));
    const jobTokens = new Set(tokenize(`${jobLocation} ${jobGeo.region || ''} ${jobGeo.commune || ''}`));
    const sameRegion = !!ctx.region && !!jobGeo.region && normalizeText(ctx.region) === normalizeText(jobGeo.region);
    let overlap = false;
    for (const t of candTokens) if (jobTokens.has(t)) overlap = true;
    if (overlap || (ctx.region && candLocNorm === normalizeText(ctx.region) && jobGeo.region && normalizeText(ctx.region) === normalizeText(jobGeo.region))) {
      locationEntry = { weight: CRITERIA_WEIGHTS.location, score: 1, reason: `Ubicación compatible: oferta en ${jobLocation} y tu ubicación en ${ctx.locationText}.` };
    } else if (sameRegion) {
      locationEntry = { weight: CRITERIA_WEIGHTS.location, score: 0.7, reason: `Misma región (${ctx.region}), distinta comuna: oferta en ${jobLocation}.` };
    } else {
      locationEntry = { weight: CRITERIA_WEIGHTS.location, score: 0, reason: `La oferta está en ${jobLocation} y tu ubicación es ${ctx.locationText}.` };
    }
  }

  // --- 6. Modalidad (5) ---
  let modalityEntry: BreakdownEntry;
  if (!ctx.preferredModality) {
    modalityEntry = { weight: CRITERIA_WEIGHTS.modality, score: null, reason: 'No indicaste modalidad preferida en tu perfil.' };
  } else if (!jobModality) {
    modalityEntry = { weight: CRITERIA_WEIGHTS.modality, score: null, reason: 'La oferta no especifica modalidad.' };
  } else if (/indiferente|cualquiera|flexible/i.test(ctx.preferredModality)) {
    modalityEntry = { weight: CRITERIA_WEIGHTS.modality, score: 1, reason: `Sin preferencia estricta de modalidad; la oferta es ${jobModality}.` };
  } else {
    const prefNorm = normalizeText(ctx.preferredModality);
    const jobModNorm = normalizeText(jobModality);
    const match = prefNorm === jobModNorm || prefNorm.includes(jobModNorm) || jobModNorm.includes(prefNorm);
    modalityEntry = {
      weight: CRITERIA_WEIGHTS.modality,
      score: match ? 1 : 0,
      reason: match ? `Modalidad ${jobModality} coincide con tu preferencia.` : `Prefieres ${ctx.preferredModality} y la oferta es ${jobModality}.`,
    };
  }

  // --- 7. Compatibilidad salarial (5) ---
  let salaryEntry: BreakdownEntry;
  const jobSalaryMin = job.salary_min ?? null;
  const jobSalaryMax = job.salary_max ?? jobSalaryMin;
  if (jobSalaryMin === null && jobSalaryMax === null) {
    // Oferta sin sueldo publicado: se excluye del cálculo (no resta puntos)
    salaryEntry = { weight: CRITERIA_WEIGHTS.salary, score: null, reason: 'La oferta no publica sueldo; el criterio no descuenta puntos.' };
  } else if (ctx.expectedSalaryMin === null) {
    salaryEntry = { weight: CRITERIA_WEIGHTS.salary, score: null, reason: 'No indicaste pretensión salarial numérica en tu perfil.' };
  } else {
    const expMin = ctx.expectedSalaryMin;
    const expMax = ctx.expectedSalaryMax ?? expMin;
    const jobMin = jobSalaryMin ?? jobSalaryMax ?? 0;
    const jobMax = jobSalaryMax ?? jobMin;
    const jobMid = (jobMin + jobMax) / 2;
    let score: number;
    let reason: string;
    if (jobMax >= expMin && jobMin <= expMax) {
      score = 1;
      reason = `Rango ofrecido (${formatClp(jobMin)} - ${formatClp(jobMax)}) se cruza con tu expectativa (${formatClp(expMin)} - ${formatClp(expMax)}).`;
    } else if (jobMax >= expMin * 0.85) {
      score = 0.7;
      reason = `El tope ofrecido (${formatClp(jobMax)}) está cerca de tu expectativa mínima (${formatClp(expMin)}).`;
    } else if (jobMid >= expMin) {
      score = 0.6;
      reason = `El promedio ofrecido (${formatClp(Math.round(jobMid))}) se acerca a tu expectativa.`;
    } else {
      score = 0.15;
      reason = `El sueldo ofrecido (${formatClp(jobMin)} - ${formatClp(jobMax)}) está por debajo de tu expectativa (${formatClp(expMin)}).`;
    }
    salaryEntry = { weight: CRITERIA_WEIGHTS.salary, score, reason };
  }

  // --- 8. Preferencias personales (5) ---
  let preferencesEntry: BreakdownEntry;
  if (ctx.positiveTokens.size === 0 && ctx.negativeTokens.size === 0) {
    preferencesEntry = { weight: CRITERIA_WEIGHTS.preferences, score: null, reason: 'No definiste preferencias personales ni instrucciones.' };
  } else {
    const jobTokens = new Set(tokenize(`${job.title || ''} ${job.summary || ''}`));
    const negHits: string[] = [];
    for (const t of ctx.negativeTokens) if (jobTokens.has(t)) negHits.push(t);
    let posHits = 0;
    for (const t of ctx.positiveTokens) if (jobTokens.has(t)) posHits++;
    if (negHits.length > 0) {
      preferencesEntry = { weight: CRITERIA_WEIGHTS.preferences, score: 0, reason: `La oferta menciona algo que pediste evitar: ${negHits.slice(0, 4).join(', ')}.` };
    } else if (ctx.positiveTokens.size > 0) {
      const ratio = Math.min(1, posHits / Math.min(4, ctx.positiveTokens.size));
      preferencesEntry = {
        weight: CRITERIA_WEIGHTS.preferences,
        score: 0.5 + 0.5 * ratio,
        reason: posHits > 0 ? `Coincide con ${posHits} preferencia(s) declarada(s).` : 'Sin choques con tus preferencias; no se detectaron coincidencias directas.',
      };
    } else {
      preferencesEntry = { weight: CRITERIA_WEIGHTS.preferences, score: 0.6, reason: 'No se detectaron elementos que pediste evitar.' };
    }
  }

  const breakdown: CompatibilityBreakdown = {
    skills: skillsEntry,
    experience: experienceEntry,
    role: roleEntry,
    education: educationEntry,
    location: locationEntry,
    modality: modalityEntry,
    salary: salaryEntry,
    preferences: preferencesEntry,
  };

  // Requisitos cumplidos / faltantes (obligatorios y deseables)
  const matchedRequirements: string[] = [];
  const missingRequirements: string[] = [];
  for (const req of reqs.must) {
    const reqNorm = normalizeText(req);
    const reqTokens = tokenize(req);
    const reqTechs = extractTechnologies(req);
    let met = false;
    if (reqTokens.length > 0) {
      const hits = reqTokens.filter((t) => ctx.skillTokens.has(t)).length;
      met = hits / reqTokens.length >= 0.5;
    }
    if (reqTechs.length > 0 && !reqTechs.every((t) => candidateHasSkill(t, ctx))) met = false;
    if (met) matchedRequirements.push(req);
    else missingRequirements.push(req);
    void reqNorm;
  }
  for (const req of reqs.nice) {
    const reqTokens = tokenize(req);
    const reqTechs = extractTechnologies(req);
    let met = reqTokens.length > 0 && reqTokens.filter((t) => ctx.skillTokens.has(t)).length / reqTokens.length >= 0.5;
    if (reqTechs.length > 0 && !reqTechs.every((t) => candidateHasSkill(t, ctx))) met = false;
    if (met) matchedRequirements.push(req);
  }

  // Motivos legibles
  const reasons: string[] = [];
  for (const key of CRITERIA_ORDER) {
    const entry = breakdown[key];
    if (entry.score !== null && entry.reason) reasons.push(`${CRITERIA_LABELS[key]}: ${entry.reason}`);
  }
  if (missingSkills.length > 0) reasons.push(`Habilidades faltantes: ${missingSkills.slice(0, 6).join(', ')}.`);

  // Confianza según cobertura de información
  const includedCount = CRITERIA_ORDER.filter((k) => breakdown[k].score !== null).length;
  const infoBoost = (ctx.cvText ? 1 : 0) + (ctx.profile.skills ? 1 : 0) + (ctx.profile.aiInstructions ? 1 : 0);
  const confidence: CompatibilityConfidence =
    includedCount >= 6 && infoBoost >= 2 ? 'Alta' : includedCount >= 4 || infoBoost >= 1 ? 'Media' : 'Baja';

  return finalizeDetails({
    review: reviewOffer(job, ctx),
    breakdown,
    matchedRequirements: uniqStrings(matchedRequirements),
    missingRequirements: uniqStrings(missingRequirements),
    matchedSkills: uniqStrings(matchedSkills, 15),
    missingSkills: uniqStrings(missingSkills, 15),
    reasons: uniqStrings(reasons, 12),
    confidence: (job.summary || '').trim().length < 100 ? 'Baja' : confidence,
    method: 'local',
    recommendationOverride: '',
  });
}

interface FinalizeInput {
  review?: CompatibilityDetails['review'];
  breakdown: CompatibilityBreakdown;
  matchedRequirements: string[];
  missingRequirements: string[];
  matchedSkills: string[];
  missingSkills: string[];
  reasons: string[];
  confidence: CompatibilityConfidence;
  method: 'local' | 'ai';
  recommendationOverride?: string;
}

/** Calcula puntuación, clasificación y recomendación a partir del desglose. */
export function finalizeDetails(input: FinalizeInput): CompatibilityDetails {
  const score = computeBreakdownScore(input.breakdown);
  const cls = classifyScore(score);
  let recommendation = truncate(input.recommendationOverride || cls.recommendation, 240);
  if (input.missingRequirements.length >= 2 && score < 60) {
    recommendation += ' Faltan requisitos declarados: ' + input.missingRequirements.slice(0, 2).map((r) => truncate(r, 70)).join('; ') + '.';
  }
  if (input.review?.conflict) recommendation = 'Revisa la experiencia mínima antes de postular.';
  if (input.review?.warnings.length) recommendation = 'Verifica el anuncio antes de compartir datos o realizar pagos.';
  return {
    review: input.review,
    score,
    classification: cls.classification,
    color: cls.color,
    emoji: cls.emoji,
    recommendation,
    confidence: input.confidence,
    matchedRequirements: input.matchedRequirements,
    missingRequirements: input.missingRequirements,
    matchedSkills: input.matchedSkills,
    missingSkills: input.missingSkills,
    reasons: input.reasons,
    breakdown: input.breakdown,
    method: input.method,
    disclaimer: DISCLAIMER,
  };
}

const SIGNAL_WORDS = new Set([
  'ofrecemos', 'buscamos', 'requisitos', 'deseable', 'empresa', 'cargo', 'puesto', 'funciones',
  'trabajo', 'jornada', 'sueldo', 'renta', 'beneficios', 'postula', 'experiencia', 'formacion',
]);

/** Valida y normaliza la evaluación de un criterio entregada por la IA. */
function validScore(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(1, value));
}

function cleanStringList(value: unknown, max = 12): string[] {
  if (!Array.isArray(value)) return [];
  return uniqStrings(value.filter((v) => typeof v === 'string').map((v) => truncate(v, 180)), max);
}

/**
 * Construye los detalles finales combinando la evaluación de la IA con el análisis local.
 * Si la IA omite un criterio, se conserva el valor local.
 */
export function compatibilityFromAI(job: Partial<JobRecord>, ctx: CandidateContext, ai: AIAssessment): CompatibilityDetails {
  const local = analyzeCompatibilityLocal(job, ctx);
  const breakdown = {} as CompatibilityBreakdown;
  for (const key of CRITERIA_ORDER) {
    const localEntry = local.breakdown[key];
    if (key === 'skills') {
      breakdown[key] = localEntry;
      continue;
    }
    const hasAiScore = Object.prototype.hasOwnProperty.call(ai.scores, key);
    const aiScore = hasAiScore ? validScore(ai.scores[key]) : localEntry.score;
    const rawReason = typeof ai.reasons?.[key] === 'string' ? truncate(ai.reasons![key] as string, 260) : '';
    breakdown[key] = {
      weight: CRITERIA_WEIGHTS[key],
      score: aiScore,
      reason: rawReason || localEntry.reason,
    };
  }

  const reasons: string[] = [];
  for (const key of CRITERIA_ORDER) {
    if (breakdown[key].score !== null) reasons.push(`${CRITERIA_LABELS[key]}: ${breakdown[key].reason}`);
  }

  const matchedSkills = uniqStrings([...cleanStringList(ai.matchedSkills, 15).filter(skill => candidateHasSkill(skill, ctx)), ...local.matchedSkills], 15);
  const missingSkills = uniqStrings([...cleanStringList(ai.missingSkills, 15), ...local.missingSkills], 15);
  const matchedRequirements = uniqStrings([...local.matchedRequirements], 12);
  const missingRequirements = uniqStrings([...cleanStringList(ai.missingRequirements, 12), ...local.missingRequirements], 12);
  const confidence: CompatibilityConfidence =
    ai.confidence === 'Alta' || ai.confidence === 'Media' || ai.confidence === 'Baja' ? ai.confidence : local.confidence;

  const result = finalizeDetails({
    review: local.review,
    breakdown,
    matchedRequirements,
    missingRequirements: missingRequirements.filter((r) => !matchedRequirements.some((m) => normalizeText(m) === normalizeText(r))),
    matchedSkills,
    missingSkills: missingSkills.filter((s) => !matchedSkills.some((m) => normalizeText(m) === normalizeText(s))),
    reasons: reasons.length ? uniqStrings(reasons, 12) : local.reasons,
    confidence: (job.summary || '').trim().length < 100 ? 'Baja' : confidence,
    method: 'ai',
    recommendationOverride: typeof ai.recommendation === 'string' ? ai.recommendation : '',
  });

  void SIGNAL_WORDS;
  void safeJsonParse;
  return result;
}
