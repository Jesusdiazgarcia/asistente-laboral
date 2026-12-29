/**
 * Tipos compartidos del backend del Asistente Laboral.
 */

export type AIStatus =
  | 'Pendiente de análisis'
  | 'En análisis'
  | 'Aprobada'
  | 'Descartada'
  | 'Error temporal'
  | 'Pendiente de reintento'
  | 'Evaluada localmente';

export type AvailabilityStatus = 'Activa' | 'Posiblemente vencida' | 'Vencida' | 'No verificable';

export type JobStatus =
  | 'Pendiente'
  | 'Guardada'
  | 'PorPostular'
  | 'Postulado'
  | 'EnProceso'
  | 'Entrevista'
  | 'OfertaRecibida'
  | 'Rechazada'
  | 'Finalizada'
  | 'Descartado';

export const JOB_STATUSES: JobStatus[] = [
  'Pendiente',
  'Guardada',
  'PorPostular',
  'Postulado',
  'EnProceso',
  'Entrevista',
  'OfertaRecibida',
  'Rechazada',
  'Finalizada',
  'Descartado',
];

/** Columnas permitidas y etiquetas visibles de estado. */
export const JOB_STATUS_LABELS: Record<string, string> = {
  Pendiente: 'Nuevas ofertas',
  Guardada: 'Guardadas',
  PorPostular: 'Pendientes de postulación',
  Postulado: 'Postuladas',
  EnProceso: 'En proceso',
  Entrevista: 'Entrevista',
  OfertaRecibida: 'Oferta recibida',
  Rechazada: 'Rechazadas',
  Finalizada: 'Finalizadas',
  Descartado: 'Descartada',
};

export interface UserProfile {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  cvPath?: string;
  expectedSalary?: string;
  keywords?: string;
  aiInstructions?: string;
  skills?: string;
  yearsExperience?: string;
  education?: string;
  region?: string;
  commune?: string;
  location?: string;
  preferredModality?: string;
  preferences?: string;
  availability?: string;
  [key: string]: any;
}

/** Registro completo de una oferta (fila de job_offers + campos calculados). */
export interface JobRecord {
  id: number;
  title: string;
  company: string | null;
  url: string;
  platform: string;
  location: string | null;
  status: JobStatus | string;
  created_at: string;
  discarded_at: string | null;
  summary: string | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_text: string | null;
  currency: string | null;
  modality: string | null;
  contract_type: string | null;
  workday: string | null;
  experience_text: string | null;
  experience_years: number | null;
  education: string | null;
  published_at: string | null;
  expires_at: string | null;
  technologies: string | null;
  benefits: string | null;
  requirements_must: string | null;
  requirements_nice: string | null;
  source_job_id: string | null;
  compatibility_score: number | null;
  compatibility_class: string | null;
  compatibility_details: string | null;
  compatibility_updated_at: string | null;
  compatibility_profile_hash: string | null;
  compatibility_cv_hash: string | null;
  ai_status: AIStatus | string | null;
  ai_error: string | null;
  ai_attempts: number | null;
  ai_last_attempt_at: string | null;
  ai_next_retry_at: string | null;
  is_favorite: number | null;
  notes: string | null;
  applied_at: string | null;
  interview_at: string | null;
  status_changed_at: string | null;
  availability_status: AvailabilityStatus | string | null;
  availability_checked_at: string | null;
  availability_detail: string | null;
  duplicate_group_id: number | null;
  canonical_job_id: number | null;
  is_duplicate: number | null;
  search_norm: string | null;
  reviewed_at: string | null;
  region: string | null;
  commune: string | null;
  raw_extra: string | null;
  [key: string]: any;
}

/** Oferta tal como la entrega un bot antes de guardarse. */
export interface JobOfferPayload {
  title: string;
  company: string;
  url: string;
  platform: string;
  location?: string;
  summary?: string;
  aiInstructions?: string;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_text?: string | null;
  modality?: string | null;
  contract_type?: string | null;
  workday?: string | null;
  experience_text?: string | null;
  experience_years?: number | null;
  education?: string | null;
  published_at?: string | null;
  expires_at?: string | null;
  technologies?: string[];
  benefits?: string[] | string | null;
  requirements_must?: string[];
  requirements_nice?: string[];
  source_job_id?: string | null;
  region?: string | null;
  commune?: string | null;
  raw_extra?: Record<string, any> | null;
}

export type CompatibilityMethod = 'local' | 'ai';
export type CompatibilityColor = 'green' | 'lime' | 'yellow' | 'orange' | 'red';
export type CompatibilityConfidence = 'Alta' | 'Media' | 'Baja';

export type CriterionKey =
  | 'skills'
  | 'experience'
  | 'role'
  | 'education'
  | 'location'
  | 'modality'
  | 'salary'
  | 'preferences';

export const CRITERIA_WEIGHTS: Record<CriterionKey, number> = {
  skills: 30,
  experience: 20,
  role: 15,
  education: 10,
  location: 10,
  modality: 5,
  salary: 5,
  preferences: 5,
};

export const CRITERIA_LABELS: Record<CriterionKey, string> = {
  skills: 'Habilidades técnicas',
  experience: 'Experiencia laboral',
  role: 'Compatibilidad con el cargo',
  education: 'Formación académica',
  location: 'Ubicación',
  modality: 'Modalidad de trabajo',
  salary: 'Compatibilidad salarial',
  preferences: 'Preferencias personales',
};

export interface BreakdownEntry {
  weight: number;
  /** Valor entre 0 y 1, o null si el criterio no aplica / falta información. */
  score: number | null;
  reason: string;
}

export interface CompatibilityBreakdown {
  skills: BreakdownEntry;
  experience: BreakdownEntry;
  role: BreakdownEntry;
  education: BreakdownEntry;
  location: BreakdownEntry;
  modality: BreakdownEntry;
  salary: BreakdownEntry;
  preferences: BreakdownEntry;
}

export interface CompatibilityDetails {
  review?: { warnings: string[]; checks: string[]; conflict: boolean };
  score: number;
  classification: string;
  color: CompatibilityColor;
  emoji: string;
  recommendation: string;
  confidence: CompatibilityConfidence;
  matchedRequirements: string[];
  missingRequirements: string[];
  matchedSkills: string[];
  missingSkills: string[];
  reasons: string[];
  breakdown: CompatibilityBreakdown;
  method: CompatibilityMethod;
  disclaimer: string;
}

/** Contexto del candidato (perfil + CV) usado por compatibilidad, filtro y asistente. */
export interface CandidateContext {
  profile: UserProfile;
  profileHash: string;
  cvHash: string | null;
  cvText: string | null;
  skills: string[];
  skillTokens: Set<string>;
  candidateTokens: Set<string>;
  keywords: string[];
  yearsExperience: number | null;
  educationLevel: number;
  educationLabel: string;
  locationText: string;
  region: string;
  preferredModality: string;
  expectedSalaryMin: number | null;
  expectedSalaryMax: number | null;
  preferencesText: string;
  positiveTokens: Set<string>;
  negativeTokens: Set<string>;
}

export interface PagedResult<T> {
  items: T[];
  total: number;
  page: number;
  totalPages: number;
}
