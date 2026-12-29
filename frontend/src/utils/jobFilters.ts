/** Modelo de filtros de ofertas y su traducción a parámetros del backend. */

export interface JobFilters {
  q: string;
  company: string;
  title: string;
  platforms: string[];
  region: string;
  commune: string;
  modality: string[];
  salaryMin: string;
  salaryMax: string;
  contractType: string;
  workday: string;
  experienceMax: string;
  education: string;
  dateFrom: string;
  dateTo: string;
  minCompatibility: string;
  status: string[];
  favorite: boolean;
  unreviewed: boolean;
  hasSalary: boolean;
  includeExpired: boolean;
  includeDiscarded: boolean;
  aiStatus: string[];
  availability: string[];
}

export const EMPTY_FILTERS: JobFilters = {
  q: '', company: '', title: '', platforms: [], region: '', commune: '', modality: [],
  salaryMin: '', salaryMax: '', contractType: '', workday: '', experienceMax: '', education: '',
  dateFrom: '', dateTo: '', minCompatibility: '', status: [], favorite: false, unreviewed: false,
  hasSalary: false, includeExpired: false, includeDiscarded: false, aiStatus: [], availability: [],
};

export const PLATFORM_OPTIONS = [
  { value: 'Computrabajo', label: 'Computrabajo' },
  { value: 'Indeed', label: 'Indeed' },
  { value: 'Trabajando', label: 'Trabajando' },
  { value: 'Chiletrabajos', label: 'Chiletrabajos' },
  { value: 'GetOnBoard', label: 'GetOnBoard' },
];

export const MODALITY_OPTIONS = [
  { value: 'Remoto', label: 'Remoto' },
  { value: 'Híbrido', label: 'Híbrido' },
  { value: 'Presencial', label: 'Presencial' },
  { value: 'No especificada', label: 'No especificada' },
];

export const CONTRACT_OPTIONS = ['Indefinido', 'Plazo fijo', 'Por obra', 'Honorarios'];
export const WORKDAY_OPTIONS = ['Jornada completa', 'Media jornada', 'Turnos'];
export const AVAILABILITY_OPTIONS = [
  { value: 'activa', label: 'Activa' },
  { value: 'posiblemente vencida', label: 'Posiblemente vencida' },
  { value: 'vencida', label: 'Vencida' },
  { value: 'no verificable', label: 'No verificable' },
];
export const AI_STATUS_OPTIONS = [
  'Pendiente de análisis', 'En análisis', 'Aprobada', 'Descartada', 'Error temporal',
  'Pendiente de reintento', 'Evaluada localmente',
];
export const SORT_OPTIONS = [
  { value: 'priority', label: 'Prioridad de postulación' },
  { value: 'relevance', label: 'Relevancia (compatibilidad + preferencias)' },
  { value: 'compatibility', label: 'Mayor compatibilidad' },
  { value: 'date', label: 'Más recientes' },
  { value: 'published', label: 'Publicación más reciente' },
  { value: 'salary', label: 'Mayor sueldo' },
];

/** Convierte filtros activos a parámetros de consulta para GET /api/jobs. */
export function filtersToParams(filters: JobFilters, page: number, limit: number, sort: string): Record<string, unknown> {
  const params: Record<string, unknown> = { page, limit, sort };
  const add = (key: keyof JobFilters) => {
    const v = filters[key];
    if (Array.isArray(v)) { if (v.length) params[key] = v; }
    else if (typeof v === 'boolean') { if (v) params[key] = '1'; }
    else if (typeof v === 'string' && v.trim()) params[key] = v.trim();
  };
  (['q', 'company', 'title', 'region', 'commune', 'salaryMin', 'salaryMax', 'contractType', 'workday',
    'experienceMax', 'education', 'dateFrom', 'dateTo', 'minCompatibility', 'favorite', 'unreviewed',
    'hasSalary', 'includeExpired', 'includeDiscarded'] as Array<keyof JobFilters>).forEach(add);
  if (filters.platforms.length) params.platform = filters.platforms;
  if (filters.modality.length) params.modality = filters.modality;
  if (filters.status.length) params.status = filters.status;
  if (filters.aiStatus.length) params.aiStatus = filters.aiStatus;
  if (filters.availability.length) params.availability = filters.availability;
  // Si el usuario incluye descartadas manualmente sin estado explícito, pedir status=Descartado
  if (filters.includeDiscarded && !filters.status.length) params.includeDiscarded = '1';
  return params;
}

/** Cuenta filtros activos para mostrar en la interfaz. */
export function countActiveFilters(filters: JobFilters): number {
  let count = 0;
  for (const value of Object.values(filters)) {
    if (Array.isArray(value)) { if (value.length) count++; }
    else if (typeof value === 'boolean') { if (value) count++; }
    else if (typeof value === 'string' && value.trim()) count++;
  }
  return count;
}

/** Lista de filtros activos como etiquetas legibles (para chips de resumen). */
export function activeFilterChips(filters: JobFilters): Array<{ key: keyof JobFilters; label: string }> {
  const chips: Array<{ key: keyof JobFilters; label: string }> = [];
  const add = (key: keyof JobFilters, label: string) => chips.push({ key, label });
  if (filters.q.trim()) add('q', `Texto: ${filters.q.trim()}`);
  if (filters.company.trim()) add('company', `Empresa: ${filters.company.trim()}`);
  if (filters.title.trim()) add('title', `Cargo: ${filters.title.trim()}`);
  if (filters.platforms.length) add('platforms', `Portal: ${filters.platforms.join(', ')}`);
  if (filters.region.trim()) add('region', `Región: ${filters.region.trim()}`);
  if (filters.commune.trim()) add('commune', `Comuna: ${filters.commune.trim()}`);
  if (filters.modality.length) add('modality', `Modalidad: ${filters.modality.join(', ')}`);
  if (filters.salaryMin.trim()) add('salaryMin', `Sueldo mín: ${filters.salaryMin.trim()}`);
  if (filters.salaryMax.trim()) add('salaryMax', `Sueldo máx: ${filters.salaryMax.trim()}`);
  if (filters.contractType) add('contractType', `Contrato: ${filters.contractType}`);
  if (filters.workday) add('workday', `Jornada: ${filters.workday}`);
  if (filters.experienceMax.trim()) add('experienceMax', `Experiencia máx: ${filters.experienceMax} años`);
  if (filters.education.trim()) add('education', `Formación: ${filters.education.trim()}`);
  if (filters.dateFrom) add('dateFrom', `Desde: ${filters.dateFrom}`);
  if (filters.dateTo) add('dateTo', `Hasta: ${filters.dateTo}`);
  if (filters.minCompatibility.trim()) add('minCompatibility', `Compatibilidad ≥ ${filters.minCompatibility}%`);
  if (filters.status.length) add('status', `Estado: ${filters.status.length} seleccionado(s)`);
  if (filters.aiStatus.length) add('aiStatus', `IA: ${filters.aiStatus.join(', ')}`);
  if (filters.availability.length) add('availability', `Disponibilidad: ${filters.availability.join(', ')}`);
  if (filters.favorite) add('favorite', 'Solo favoritas');
  if (filters.unreviewed) add('unreviewed', 'Sin revisar');
  if (filters.hasSalary) add('hasSalary', 'Con sueldo publicado');
  if (filters.includeExpired) add('includeExpired', 'Incluir vencidas');
  if (filters.includeDiscarded) add('includeDiscarded', 'Incluir descartadas');
  return chips;
}

/** Limpia el valor de un filtro (para quitar un chip). */
export function clearedFilter(key: keyof JobFilters): string | string[] | boolean {
  const v = EMPTY_FILTERS[key];
  return Array.isArray(v) ? [] : typeof v === 'boolean' ? false : '';
}
