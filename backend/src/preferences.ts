import { getDb, getAppSetting, setAppSetting } from './db';
import { normalizeText, tokenize, safeJsonParse, nowIso } from './utils/text';
import { jobTechnologies } from './bot/jobParser';
import type { JobRecord } from './types';

export type PreferenceAction =
  | 'favorite'
  | 'unfavorite'
  | 'saved'
  | 'applied'
  | 'interview'
  | 'offer'
  | 'discarded'
  | 'restored';

/** Pesos por acción del usuario (positivos = interés, negativos = rechazo). */
const ACTION_WEIGHTS: Record<PreferenceAction, number> = {
  favorite: 2,
  unfavorite: -2,
  saved: 1.5,
  applied: 3,
  interview: 3.5,
  offer: 4,
  discarded: -1.5,
  restored: 1,
};

interface PrefEventMeta {
  company: string;
  titleTokens: string[];
  modality: string;
  techs: string[];
  salaryMid: number | null;
  location: string;
}

export interface LearnedPreferences {
  updatedAt: string | null;
  events: number;
  companies: Record<string, number>;
  tokens: Record<string, number>;
  modalities: Record<string, number>;
  techs: Record<string, number>;
  locations: Record<string, number>;
  avgSalaryMid: number | null;
  positiveCount: number;
  negativeCount: number;
}

const EMPTY_PREFS: LearnedPreferences = {
  updatedAt: null,
  events: 0,
  companies: {},
  tokens: {},
  modalities: {},
  techs: {},
  locations: {},
  avgSalaryMid: null,
  positiveCount: 0,
  negativeCount: 0,
};

function jobMeta(job: Partial<JobRecord>): PrefEventMeta {
  const min = job.salary_min ?? null;
  const max = job.salary_max ?? min;
  const salaryMid = min !== null && max !== null ? (min + max) / 2 : null;
  const location = String(job.location || '').split(/[,/|·–-]/)[0].trim();
  return {
    company: String(job.company || '').toLowerCase().trim(),
    titleTokens: Array.from(new Set(tokenize(job.title || '', 3))).slice(0, 10),
    modality: normalizeText(job.modality || ''),
    techs: jobTechnologies(job).map((t) => normalizeText(t)).filter(Boolean).slice(0, 12),
    salaryMid,
    location: normalizeText(location),
  };
}

/** Recalcula el perfil de preferencias aprendido localmente a partir de los eventos. */
async function recomputePreferences(): Promise<LearnedPreferences> {
  const db = getDb();
  const events: Array<{ action: string; meta: string | null }> = await db.all(
    'SELECT action, meta FROM preference_events ORDER BY id DESC LIMIT 800'
  );
  const companies: Record<string, number> = {};
  const tokens: Record<string, number> = {};
  const modalities: Record<string, number> = {};
  const techs: Record<string, number> = {};
  const locations: Record<string, number> = {};
  let salaryWeighted = 0;
  let salaryWeight = 0;
  let positiveCount = 0;
  let negativeCount = 0;

  const add = (map: Record<string, number>, key: string, value: number) => {
    if (!key) return;
    map[key] = (map[key] || 0) + value;
  };

  for (const ev of events) {
    const weight = ACTION_WEIGHTS[ev.action as PreferenceAction];
    if (!weight) continue;
    if (weight > 0) positiveCount++; else negativeCount++;
    const meta = safeJsonParse<PrefEventMeta | null>(ev.meta, null);
    if (meta) {
      add(companies, meta.company, weight * 1.0);
      add(modalities, meta.modality, weight * 0.8);
      add(locations, meta.location, weight * 0.4);
      for (const t of meta.titleTokens || []) add(tokens, t, weight * 0.5);
      for (const t of meta.techs || []) add(techs, t, weight * 0.6);
      if (meta.salaryMid && weight > 0) {
        salaryWeighted += meta.salaryMid * weight;
        salaryWeight += weight;
      }
    }
    void weight;
  }

  // Normalizar a rango [-1, 1] respecto al mayor valor absoluto
  const normalize = (map: Record<string, number>): Record<string, number> => {
    const maxAbs = Math.max(1, ...Object.values(map).map((v) => Math.abs(v)));
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(map)) {
      if (Math.abs(v) >= 0.25) out[k] = Math.round((v / maxAbs) * 100) / 100;
    }
    return out;
  };

  const prefs: LearnedPreferences = {
    updatedAt: nowIso(),
    events: events.length,
    companies: normalize(companies),
    tokens: normalize(tokens),
    modalities: normalize(modalities),
    techs: normalize(techs),
    locations: normalize(locations),
    avgSalaryMid: salaryWeight > 0 ? Math.round(salaryWeighted / salaryWeight) : null,
    positiveCount,
    negativeCount,
  };
  await setAppSetting('learned_preferences', JSON.stringify(prefs));
  return prefs;
}

/** Registra una interacción del usuario (sin descartar ofertas automáticamente). */
export async function recordPreferenceEvent(jobId: number, action: PreferenceAction): Promise<void> {
  try {
    const db = getDb();
    const job = await db.get('SELECT * FROM job_offers WHERE id = ?', [jobId]);
    if (!job) return;
    await db.run(
      'INSERT INTO preference_events (job_id, action, meta, created_at) VALUES (?, ?, ?, ?)',
      [jobId, action, JSON.stringify(jobMeta(job)), nowIso()]
    );
    // Limitar historial a 1000 eventos
    await db.run('DELETE FROM preference_events WHERE id NOT IN (SELECT id FROM preference_events ORDER BY id DESC LIMIT 1000)');
    await recomputePreferences();
  } catch (err: any) {
    console.error('[Preferencias] No se pudo registrar el evento:', err?.message || err);
  }
}

/** Devuelve el perfil de preferencias aprendido (separado de la compatibilidad profesional). */
export async function getPreferences(): Promise<LearnedPreferences> {
  const raw = await getAppSetting('learned_preferences');
  return safeJsonParse<LearnedPreferences>(raw, EMPTY_PREFS);
}

/** Reinicia el aprendizaje: borra eventos y perfil aprendido. */
export async function resetPreferences(): Promise<void> {
  const db = getDb();
  await db.run('DELETE FROM preference_events');
  await setAppSetting('learned_preferences', JSON.stringify(EMPTY_PREFS));
}

/**
 * Calcula un ajuste pequeño de orden (-4 a +4 puntos) según preferencias aprendidas.
 * No modifica la puntuación de compatibilidad: se devuelve por separado.
 * Con pocas interacciones el efecto es nulo o mínimo.
 */
export function computePreferenceBoost(
  job: Partial<JobRecord>,
  prefs: LearnedPreferences
): { boost: number; reasons: string[] } {
  if (!prefs || prefs.events < 3) return { boost: 0, reasons: [] };
  const meta = jobMeta(job);
  const reasons: string[] = [];
  const parts: Array<{ value: number; weight: number; label: string }> = [];

  const companyScore = prefs.companies?.[meta.company] ?? 0;
  if (companyScore !== 0) {
    parts.push({ value: companyScore, weight: 0.3, label: companyScore > 0 ? 'Empresa que te interesa' : 'Empresa que descartaste antes' });
  }
  const techScores = (meta.techs || []).map((t) => prefs.techs?.[t] ?? 0).filter((v) => v !== 0);
  if (techScores.length) {
    const avg = techScores.reduce((a, b) => a + b, 0) / techScores.length;
    parts.push({ value: avg, weight: 0.3, label: avg > 0 ? 'Tecnologías afines a tu historial' : 'Tecnologías que sueles descartar' });
  }
  const modalityScore = meta.modality ? (prefs.modalities?.[meta.modality] ?? 0) : 0;
  if (modalityScore !== 0) {
    parts.push({ value: modalityScore, weight: 0.15, label: modalityScore > 0 ? 'Modalidad preferida según tu historial' : 'Modalidad que sueles descartar' });
  }
  const titleScores = (meta.titleTokens || []).map((t) => prefs.tokens?.[t] ?? 0).filter((v) => v !== 0);
  if (titleScores.length) {
    const avg = titleScores.reduce((a, b) => a + b, 0) / titleScores.length;
    parts.push({ value: avg, weight: 0.15, label: avg > 0 ? 'Cargos similares a los que postulas' : 'Cargos que sueles descartar' });
  }
  if (meta.salaryMid && prefs.avgSalaryMid) {
    const ratio = meta.salaryMid / prefs.avgSalaryMid;
    const proximity = ratio >= 0.85 && ratio <= 1.15 ? 0.6 : ratio >= 0.7 && ratio <= 1.3 ? 0.2 : -0.2;
    parts.push({ value: proximity, weight: 0.1, label: proximity > 0 ? 'Rango salarial habitual en tu historial' : 'Sueldo lejos de tu historial' });
  }
  if (!parts.length) return { boost: 0, reasons: [] };

  const totalWeight = parts.reduce((a, p) => a + p.weight, 0);
  const score = parts.reduce((a, p) => a + p.value * p.weight, 0) / totalWeight;
  // Escala gradual: pocas interacciones => efecto pequeño; tope ±4 puntos
  const confidence = Math.min(1, Math.log10(prefs.events + 1) / 1.3);
  const boost = Math.max(-4, Math.min(4, Math.round(score * 4 * confidence * 10) / 10));
  parts
    .filter((p) => Math.abs(p.value) > 0.2)
    .sort((a, b) => Math.abs(b.value * b.weight) - Math.abs(a.value * a.weight))
    .slice(0, 3)
    .forEach((p) => reasons.push(p.label));
  return { boost, reasons };
}
