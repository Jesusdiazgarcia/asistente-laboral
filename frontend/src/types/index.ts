/**
 * Representa el perfil del usuario para la búsqueda de empleo.
 */
export interface Profile {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  cvPath: string;
  expectedSalary: string;
  keywords: string;
  aiInstructions: string;
}

/**
 * Representa una oferta de empleo extraída por los bots.
 */
export interface Job {
  id: number;
  title: string;
  company: string;
  location: string;
  url: string;
  platform: 'Indeed' | 'Computrabajo' | 'Trabajando' | string;
  status: 'Pendiente' | 'Postulado' | 'Descartado' | string;
  summary?: string;
}

/**
 * Respuesta del endpoint que genera las preguntas de postulación de una oferta.
 */
export interface OfferQuestionsResponse {
  questions: string;
}

/**
 * Estado de la cuota diaria de la API de Gemini (por modelo).
 */
export interface GeminiQuotaInfo {
  dailyLimitPerModel: number;
  byModel: Record<string, number>;
  totalUsed: number;
  totalLimit: number;
  filterCalls: number;
  filterLimit: number;
  filterExhausted: boolean;
  exhausted: boolean;
  resetAt: number;
}

/**
 * Información del proveedor de IA activo (gemini u OpenAI-compatible).
 */
export interface AIInfo {
  provider: 'gemini' | 'openai';
  model: string;
  baseUrl: string;
  ready: boolean;
}

/**
 * Respuesta del health check del backend.
 */
export interface HealthResponse {
  status: string;
  geminiConfigured: boolean;
  ai?: AIInfo;
  aiQuota?: GeminiQuotaInfo;
}

/**
 * Respuesta generada por la IA para una pregunta de postulación.
 */
export interface ApplicationAnswer {
  question: string;
  answer: string;
}

/**
 * Respuesta del endpoint de generación de respuestas de postulación.
 */
export interface AIAnswersResponse {
  answers: ApplicationAnswer[];
}

/**
 * Respuesta paginada al obtener la lista de trabajos.
 */
export interface JobsResponse {
  jobs: Job[];
  total: number;
  totalPages: number;
  currentPage: number;
}
