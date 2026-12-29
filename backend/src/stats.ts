import { relatedRoles } from './opportunities';
import { getDb } from './db';
import { detectTechnologies } from './bot/jobStorage';
import { jobTechnologies } from './bot/jobParser';
import { safeJsonParse, toMs } from './utils/text';
import type { CompatibilityDetails } from './types';

export type StatsRange = 'today' | '7d' | '30d' | '90d' | 'all';

const VALID_RANGES: StatsRange[] = ['today', '7d', '30d', '90d', 'all'];

export function parseStatsRange(value: unknown): StatsRange {
  return VALID_RANGES.includes(value as StatsRange) ? (value as StatsRange) : '30d';
}

function startOfToday(now: Date): Date {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d;
}

function rangeStart(range: StatsRange, now: Date): Date | null {
  if (range === 'all') return null;
  if (range === 'today') return startOfToday(now);
  const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
  return new Date(now.getTime() - days * 86400000);
}

function dayKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function weekStartKey(ms: number): string {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  const day = (d.getDay() + 6) % 7; // lunes = 0
  d.setDate(d.getDate() - day);
  return dayKey(d.getTime());
}

function countMapToArray(map: Map<string, number>, limit = 0): Array<{ label: string; count: number }> {
  const arr = Array.from(map.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  return limit > 0 ? arr.slice(0, limit) : arr;
}

/**
 * Estadísticas reales del dashboard a partir de la base de datos SQLite.
 * No usa datos ficticios ni porcentajes inventados.
 */
export async function getDashboardStats(range: StatsRange) {
  const db = getDb();
  const now = new Date();
  const start = rangeStart(range, now);
  const todayStart = startOfToday(now);
  const last24h = new Date(now.getTime() - 86400000);

  const rows: any[] = await db.all(
    `SELECT id, title, company, platform, location, status, created_at, published_at, applied_at, status_changed_at,
            interview_at, modality, compatibility_score, compatibility_class, compatibility_details,
            salary_min, salary_max, salary_text, technologies, summary, is_duplicate, availability_status,
            is_favorite
     FROM job_offers`
  );

  const inRange = (row: any): boolean => {
    if (!start) return true;
    const ms = toMs(row.created_at);
    return ms !== null && ms >= start.getTime();
  };
  const appliedStatuses = new Set(['Postulado', 'EnProceso', 'Entrevista', 'OfertaRecibida', 'Rechazada', 'Finalizada']);
  const activeProcessStatuses = new Set(['Postulado', 'EnProceso', 'Entrevista', 'OfertaRecibida']);
  const isDuplicate = (row: any) => Number(row.is_duplicate || 0) === 1;
  // --- KPIs ---
  const scoped = rows.filter(inRange);
  const scopePrimary = scoped.filter((r) => !isDuplicate(r));
  const active = scopePrimary.filter(r => r.status !== 'Descartado' && r.availability_status !== 'Vencida');
  const scores = scopePrimary.filter(r => r.compatibility_score != null).map((r) => Number(r.compatibility_score)).filter((n) => Number.isFinite(n));
  const appliedInRange = rows.filter((r) => {
    const ms = toMs(r.applied_at) ?? (appliedStatuses.has(r.status) ? toMs(r.status_changed_at) : null);
    if (ms === null) return false;
    return !start || ms >= start.getTime();
  });

  const kpis = {
    totalFound: scoped.length,
    totalActive: active.length,
    today: rows.filter((r) => (toMs(r.created_at) ?? 0) >= todayStart.getTime()).length,
    last24h: rows.filter((r) => (toMs(r.created_at) ?? 0) >= last24h.getTime()).length,
    highCompatibility: active.filter((r) => Number(r.compatibility_score) >= 75).length,
    excellentCompatibility: active.filter((r) => Number(r.compatibility_score) >= 90).length,
    pending: active.filter((r) => r.status === 'Pendiente').length,
    discarded: scoped.filter((r) => r.status === 'Descartado').length,
    applied: appliedInRange.length,
    interviews: scoped.filter((r) => r.status === 'Entrevista' || (r.interview_at && r.status !== 'Descartado')).length,
    activeProcesses: scopePrimary.filter((r) => activeProcessStatuses.has(r.status)).length,
    favorites: scopePrimary.filter((r) => Number(r.is_favorite) === 1).length,
    expired: scoped.filter((r) => r.availability_status === 'Vencida').length,
    possiblyExpired: scoped.filter((r) => r.availability_status === 'Posiblemente vencida').length,
    duplicates: scoped.filter(isDuplicate).length,
    averageCompatibility: scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : null,
  };

  // --- Ofertas encontradas por día ---
  const offersPerDayMap = new Map<string, number>();
  let dayCount: number;
  if (range === 'today') dayCount = 1;
  else if (range === '7d') dayCount = 7;
  else if (range === '30d') dayCount = 30;
  else if (range === '90d') dayCount = 90;
  else dayCount = 30;
  if (range !== 'all') {
    for (let i = dayCount - 1; i >= 0; i--) {
      const d = new Date(todayStart.getTime() - i * 86400000);
      offersPerDayMap.set(dayKey(d.getTime()), 0);
    }
  }
  for (const row of scoped) {
    const ms = toMs(row.created_at);
    if (ms === null) continue;
    const key = dayKey(ms);
    if (range === 'all' && !offersPerDayMap.has(key)) offersPerDayMap.set(key, 0);
    offersPerDayMap.set(key, (offersPerDayMap.get(key) || 0) + 1);
  }
  const offersPerDay = Array.from(offersPerDayMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([label, count]) => ({ label, count }));

  // --- Postulaciones por semana (últimas 8 semanas del rango) ---
  const applicationsPerWeekMap = new Map<string, number>();
  const weeksToShow = 8;
  for (let i = weeksToShow - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 7 * 86400000);
    applicationsPerWeekMap.set(weekStartKey(d.getTime()), 0);
  }
  for (const row of appliedInRange) {
    const ms = toMs(row.applied_at) ?? toMs(row.status_changed_at);
    if (ms === null) continue;
    const key = weekStartKey(ms);
    if (range === 'all' && !applicationsPerWeekMap.has(key)) applicationsPerWeekMap.set(key, 0);
    applicationsPerWeekMap.set(key, (applicationsPerWeekMap.get(key) || 0) + 1);
  }
  const applicationsPerWeek = Array.from(applicationsPerWeekMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([key, count]) => {
      const d = new Date(`${key}T12:00:00`);
      return { label: `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`, count };
    });

  // --- Distribuciones ---
  const platformMap = new Map<string, number>();
  const modalityMap = new Map<string, number>();
  const locationMap = new Map<string, number>();
  const techMap = new Map<string, number>();
  const missingSkillMap = new Map<string, number>();
  const compatBuckets: Record<string, number> = {
    'Excelente (90-100)': 0,
    'Alta (75-89)': 0,
    'Media (60-74)': 0,
    'Baja (40-59)': 0,
    'Muy baja (0-39)': 0,
    'Sin evaluar': 0,
  };

  for (const row of scoped) {
    if (isDuplicate(row)) continue;
    platformMap.set(row.platform || 'Otro', (platformMap.get(row.platform || 'Otro') || 0) + 1);
    modalityMap.set(row.modality || 'No especificada', (modalityMap.get(row.modality || 'No especificada') || 0) + 1);
    const loc = String(row.location || 'Sin especificar').split(/[,/|·–-]/)[0].trim() || 'Sin especificar';
    const locLabel = /sin especificar|no especificada/i.test(loc) ? 'Sin especificar' : loc;
    locationMap.set(locLabel, (locationMap.get(locLabel) || 0) + 1);

    const techs = jobTechnologies(row).length ? jobTechnologies(row) : detectTechnologies(row.title || '', row.summary || '');
    for (const tech of new Set(techs)) techMap.set(tech, (techMap.get(tech) || 0) + 1);

    const score = Number(row.compatibility_score);
    if (row.compatibility_score == null || !Number.isFinite(score)) compatBuckets['Sin evaluar']++;
    else if (score >= 90) compatBuckets['Excelente (90-100)']++;
    else if (score >= 75) compatBuckets['Alta (75-89)']++;
    else if (score >= 60) compatBuckets['Media (60-74)']++;
    else if (score >= 40) compatBuckets['Baja (40-59)']++;
    else compatBuckets['Muy baja (0-39)']++;

    const details = safeJsonParse<Partial<CompatibilityDetails>>(row.compatibility_details, {});
    if (Array.isArray(details.missingSkills)) {
      for (const skill of new Set(details.missingSkills)) {
        if (typeof skill === 'string' && skill.trim()) missingSkillMap.set(skill, (missingSkillMap.get(skill) || 0) + 1);
      }
    }
  }

  const byCompatibilityLevel = Object.entries(compatBuckets).map(([label, count]) => ({ label, count }));

  // --- Sueldos publicados ---
  const salaryRows = scoped.filter((r) => !isDuplicate(r) && (r.salary_min || r.salary_max));
  const salaryValues = salaryRows.map((r) => {
    const min = Number(r.salary_min || r.salary_max || 0);
    const max = Number(r.salary_max || r.salary_min || min);
    return (min + max) / 2;
  }).filter((n) => Number.isFinite(n) && n > 0);
  const salaryBucketsDef: Array<[string, number, number]> = [
    ['Menos de $500.000', 0, 500000],
    ['$500.000 - $800.000', 500000, 800000],
    ['$800.000 - $1.200.000', 800000, 1200000],
    ['$1.200.000 - $2.000.000', 1200000, 2000000],
    ['Más de $2.000.000', 2000000, Infinity],
  ];
  const salaryBuckets = salaryBucketsDef.map(([label, min, max]) => ({
    label,
    count: salaryValues.filter((v) => v >= min && v < max).length,
  }));
  const salaryPublished = {
    count: salaryRows.length,
    min: salaryValues.length ? Math.min(...salaryValues) : null,
    max: salaryValues.length ? Math.max(...salaryValues) : null,
    average: salaryValues.length ? Math.round(salaryValues.reduce((a, b) => a + b, 0) / salaryValues.length) : null,
    buckets: salaryBuckets,
    recent: salaryRows
      .sort((a, b) => (toMs(b.created_at) || 0) - (toMs(a.created_at) || 0))
      .slice(0, 10)
      .map((r) => ({
        id: r.id,
        title: r.title,
        company: r.company,
        salary_text: r.salary_text || (r.salary_min ? `$${Number(r.salary_min).toLocaleString('es-CL')}${r.salary_max && r.salary_max !== r.salary_min ? ` - $${Number(r.salary_max).toLocaleString('es-CL')}` : ''} CLP` : ''),
        salary_min: r.salary_min,
        salary_max: r.salary_max,
      })),
  };

  // --- Postulaciones por estado ---
  const employers = new Map<string, number>();
  const portals = new Map<string, { platform: string; total: number; applied: number; interviews: number }>();
  const payByRole = new Map<string, number[]>();
  const periods = new Map<string, number>();
  const publicationDays = new Set<string>();
  const formatter = new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', hour: '2-digit', hourCycle: 'h23' });
  for (const row of scopePrimary) {
    const company = String(row.company || '').trim();
    if (company && !/confidencial|oculta|empresa en get on board|sin especificar|no informad|reservad|desconocid/i.test(company))
      employers.set(company, (employers.get(company) || 0) + 1);
    const p = portals.get(row.platform) || { platform: row.platform, total: 0, applied: 0, interviews: 0 };
    p.total++;
    if (row.applied_at || appliedStatuses.has(row.status)) p.applied++;
    if (row.interview_at || row.status === 'Entrevista') p.interviews++;
    portals.set(row.platform, p);

    const role = relatedRoles(row.title)[0]?.[0];
    const lo = row.salary_min ?? row.salary_max;
    const hi = row.salary_max ?? lo;
    if (role && lo > 0 && hi >= lo && !/por hora|diari[oa]|semanal|usd|uf\b/i.test(row.salary_text || '')) {
      const list = payByRole.get(role) || [];
      list.push((lo + hi) / 2);
      payByRole.set(role, list);
    }
    const published = toMs(row.published_at);
    if (published && published <= now.getTime()) {
      const hour = Number(formatter.format(new Date(published)));
      // Los portales con fecha sin hora suelen indicar medianoche o mediodía.
      if (new Date(published).getUTCMinutes() === 0 && new Date(published).getUTCSeconds() === 0) continue;
      const startHour = Math.floor(hour / 3) * 3;
      const label = String(startHour).padStart(2, '0') + ':00–' + String(startHour + 3).padStart(2,'0') + ':00';
      periods.set(label, (periods.get(label) || 0) + 1);
      publicationDays.add(dayKey(published));
    }
  }
  const salaryReferences = [...payByRole.entries()].filter(([,v]) => v.length >= 5).map(([role, values]) => {
    values.sort((a,b) => a-b);
    const mid = Math.floor(values.length / 2);
    return { role, count: values.length, median: Math.round((values[mid] + values[Math.floor((values.length-1)/2)]) / 2) };
  }).sort((a,b) => b.count - a.count);
  const statusMap = new Map<string, number>();
  for (const row of scoped) statusMap.set(row.status || 'Pendiente', (statusMap.get(row.status || 'Pendiente') || 0) + 1);


  return {
    range,
    generatedAt: new Date().toISOString(),
    kpis,
    charts: {
      offersPerDay,
      applicationsPerWeek,
      byPlatform: countMapToArray(platformMap),
      employers: countMapToArray(employers, 8),
      portalResults: [...portals.values()].sort((a,b) => b.interviews - a.interviews || b.applied - a.applied),
      salaryReferences,
      peak: publicationDays.size >= 3 && [...periods.values()].reduce((a,b) => a+b, 0) >= 15 ? countMapToArray(periods)[0] : null,
      byModality: countMapToArray(modalityMap),
      byCompatibilityLevel,
      byLocation: countMapToArray(locationMap, 12),
      salaryPublished,
      topTechnologies: countMapToArray(techMap, 15),
      topMissingSkills: countMapToArray(missingSkillMap, 12),
      byStatus: countMapToArray(statusMap),
    },
  };
}

export type DashboardStats = Awaited<ReturnType<typeof getDashboardStats>>;
