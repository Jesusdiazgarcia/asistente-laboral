import type { Job } from '../types';

/** Convierte un número a pesos chilenos legibles. */
export function formatClp(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '';
  return '$' + Math.round(amount).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Texto de sueldo de una oferta (publicado o rango min/max). */
export function salaryLabel(job: Pick<Job, 'salary_text' | 'salary_min' | 'salary_max'>): string | null {
  if (job.salary_text && job.salary_text.trim()) return job.salary_text.trim();
  if (job.salary_min && job.salary_max && job.salary_max !== job.salary_min) {
    return `${formatClp(job.salary_min)} - ${formatClp(job.salary_max)} CLP`;
  }
  if (job.salary_min) return `${formatClp(job.salary_min)} CLP`;
  return null;
}

/** Tiempo relativo en español (ej. "hace 2 h"). */
export function timeAgo(value: string | null | undefined): string {
  if (!value) return '—';
  const ms = parseDate(value);
  if (ms === null) return '—';
  const diff = Math.max(0, Date.now() - ms);
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'hace instantes';
  if (min < 60) return `hace ${min} min`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `hace ${days} d`;
  const months = Math.floor(days / 30);
  return `hace ${months} mes${months === 1 ? '' : 'es'}`;
}

/** Fecha/hora local legible en es-CL. */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const ms = parseDate(value);
  if (ms === null) return '—';
  return new Date(ms).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' });
}

/** Fecha corta legible. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const ms = parseDate(value);
  if (ms === null) return '—';
  return new Date(ms).toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Convierte fecha ISO o SQLite (UTC sin zona) a milisegundos. */
export function parseDate(value: string | null | undefined): number | null {
  if (!value) return null;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(value) ? value.replace(' ', 'T') + 'Z' : value;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : null;
}

/** Días transcurridos desde una fecha. */
export function daysSince(value: string | null | undefined): number {
  const ms = parseDate(value);
  if (ms === null) return 0;
  return Math.max(0, Math.floor((Date.now() - ms) / 86400000));
}

/** Duración legible (ms → "1 min 20 s"). */
export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '—';
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  const min = Math.floor(seconds / 60);
  const rem = seconds % 60;
  if (min < 60) return rem ? `${min} min ${rem} s` : `${min} min`;
  return `${Math.floor(min / 60)} h ${min % 60} min`;
}

/** Tamaño de archivo legible. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Estilos visuales según el color de compatibilidad. */
export function compatStyles(color: string | undefined): { text: string; bar: string; badge: string; ring: string } {
  switch (color) {
    case 'green':
    case 'lime':
      return {
        text: 'text-emerald-600 dark:text-emerald-400',
        bar: 'bg-emerald-500',
        badge: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300',
        ring: 'ring-emerald-500/30',
      };
    case 'yellow':
      return {
        text: 'text-amber-600 dark:text-amber-400',
        bar: 'bg-amber-500',
        badge: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300',
        ring: 'ring-amber-500/30',
      };
    case 'orange':
      return {
        text: 'text-orange-600 dark:text-orange-400',
        bar: 'bg-orange-500',
        badge: 'border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-800/70 dark:bg-orange-950/40 dark:text-orange-300',
        ring: 'ring-orange-500/30',
      };
    case 'red':
      return {
        text: 'text-red-600 dark:text-red-400',
        bar: 'bg-red-500',
        badge: 'border-red-200 bg-red-50 text-red-700 dark:border-red-800/70 dark:bg-red-950/40 dark:text-red-300',
        ring: 'ring-red-500/30',
      };
    default:
      return {
        text: 'text-muted',
        bar: 'bg-slate-400',
        badge: 'border-border bg-surface2 text-muted',
        ring: 'ring-slate-400/20',
      };
  }
}

/** Color de compatibilidad a partir de una puntuación. */
export function colorFromScore(score: number | null | undefined): 'green' | 'yellow' | 'orange' | 'red' | undefined {
  if (score === null || score === undefined) return undefined;
  if (score >= 75) return 'green';
  if (score >= 60) return 'yellow';
  if (score >= 40) return 'orange';
  return 'red';
}

export interface StatusMeta {
  value: string;
  label: string;
  badge: string;
}

export const STATUS_OPTIONS: StatusMeta[] = [
  { value: 'Pendiente', label: 'Nueva oferta', badge: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/40 dark:text-sky-300' },
  { value: 'Guardada', label: 'Guardada', badge: 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800/70 dark:bg-violet-950/40 dark:text-violet-300' },
  { value: 'PorPostular', label: 'Pendiente de postulación', badge: 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800/70 dark:bg-indigo-950/40 dark:text-indigo-300' },
  { value: 'Postulado', label: 'Postulada', badge: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800/70 dark:bg-blue-950/40 dark:text-blue-300' },
  { value: 'EnProceso', label: 'En proceso', badge: 'border-cyan-200 bg-cyan-50 text-cyan-700 dark:border-cyan-800/70 dark:bg-cyan-950/40 dark:text-cyan-300' },
  { value: 'Entrevista', label: 'Entrevista', badge: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300' },
  { value: 'OfertaRecibida', label: 'Oferta recibida', badge: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300' },
  { value: 'Rechazada', label: 'Rechazada', badge: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-300' },
  { value: 'Finalizada', label: 'Finalizada', badge: 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300' },
  { value: 'Descartado', label: 'Descartada', badge: 'border-slate-200 bg-slate-100 text-slate-500 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400' },
];

export const KANBAN_COLUMNS = STATUS_OPTIONS.filter((s) => s.value !== 'Descartado');

export function statusMeta(status: string | null | undefined): StatusMeta {
  return STATUS_OPTIONS.find((s) => s.value === status) || STATUS_OPTIONS[0];
}

export const APPLIED_STATUSES = ['Postulado', 'EnProceso', 'Entrevista', 'OfertaRecibida', 'Rechazada', 'Finalizada'];

/** Estilos de estado de IA. */
export function aiStatusBadge(status: string | null | undefined): { label: string; className: string } {
  switch (status) {
    case 'Pendiente de análisis':
      return { label: 'IA pendiente', className: 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300' };
    case 'En análisis':
      return { label: 'IA en análisis', className: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800/60 dark:bg-blue-950/40 dark:text-blue-300' };
    case 'Aprobada':
      return { label: 'Aprobada por IA', className: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300' };
    case 'Descartada':
      return { label: 'Descartada por IA', className: 'border-red-200 bg-red-50 text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300' };
    case 'Error temporal':
      return { label: 'Error temporal IA', className: 'border-red-200 bg-red-50 text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300' };
    case 'Pendiente de reintento':
      return { label: 'Reintento IA pendiente', className: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300' };
    case 'Evaluada localmente':
      return { label: 'Evaluada localmente', className: 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800/60 dark:bg-violet-950/40 dark:text-violet-300' };
    default:
      return { label: 'Sin estado IA', className: 'border-border bg-surface2 text-muted' };
  }
}

/** Paleta de badges por portal. */
export function platformBadge(platform: string): string {
  switch (platform.toLowerCase()) {
    case 'computrabajo':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300';
    case 'indeed':
      return 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800/60 dark:bg-indigo-950/40 dark:text-indigo-300';
    case 'trabajando':
      return 'border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700 dark:border-fuchsia-800/60 dark:bg-fuchsia-950/40 dark:text-fuchsia-300';
    case 'chiletrabajos':
      return 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800/60 dark:bg-sky-950/40 dark:text-sky-300';
    case 'getonboard':
      return 'border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-800/60 dark:bg-teal-950/40 dark:text-teal-300';
    default:
      return 'border-border bg-surface2 text-muted';
  }
}

/** Normaliza texto para búsquedas locales (sin tildes, minúsculas). */
export function normalizeText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

/** Concatena clases condicionales. */
export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}
