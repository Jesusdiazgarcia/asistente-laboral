import axios from 'axios';
import type { Profile, JobsResponse, AIAnswersResponse, HealthResponse, OfferQuestionsResponse } from '../types';

const API_URL = 'http://localhost:3000/api';

/**
 * Obtiene el estado de salud del backend y si la IA está configurada.
 * @returns {Promise<HealthResponse>}
 */
export const getHealth = async (): Promise<HealthResponse> => {
  const res = await axios.get(`${API_URL}/health`);
  return res.data;
};

/**
 * Obtiene el perfil actual del usuario.
 * @returns {Promise<Profile>} Perfil del usuario.
 */
export const getProfile = async (): Promise<Profile> => {
  const res = await axios.get(`${API_URL}/profile`);
  return res.data;
};

/**
 * Guarda o actualiza el perfil del usuario.
 * @param {Profile} profile Datos del perfil.
 * @returns {Promise<void>}
 */
export const updateProfile = async (profile: Profile): Promise<void> => {
  await axios.post(`${API_URL}/profile`, profile);
};

/**
 * Sube el archivo PDF del Currículum Vitae.
 * @param {File} file Archivo del CV.
 * @returns {Promise<{cvPath: string}>} La ruta donde se guardó el CV.
 */
export const uploadCV = async (file: File): Promise<{ cvPath: string }> => {
  const formData = new FormData();
  formData.append('cv', file);

  const res = await axios.post(`${API_URL}/upload-cv`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  });
  return res.data;
};

/**
 * Obtiene las ofertas de empleo paginadas.
 * @param {number} page Número de página (por defecto 1).
 * @param {number} limit Cantidad de elementos por página (por defecto 20).
 * @returns {Promise<JobsResponse>} Lista de trabajos paginada.
 */
export const getJobs = async (page = 1, limit = 20): Promise<JobsResponse> => {
  const res = await axios.get(`${API_URL}/jobs?page=${page}&limit=${limit}`);
  return res.data;
};

/**
 * Actualiza el estado de una oferta (e.g. Postulado, Descartado).
 * @param {number} id ID del trabajo.
 * @param {string} status Nuevo estado del trabajo.
 * @returns {Promise<void>}
 */
export const updateJobStatus = async (id: number, status: string): Promise<void> => {
  await axios.put(`${API_URL}/jobs/${id}`, { status });
};

/**
 * Genera las preguntas típicas de postulación para una oferta concreta.
 * @param {object} job Datos de la oferta (título, empresa, resumen, ubicación).
 * @returns {Promise<{ questions: string }>} Lista numerada de preguntas.
 */
export const getOfferQuestions = async (job: {
  title?: string;
  company?: string;
  summary?: string;
  location?: string;
}): Promise<OfferQuestionsResponse> => {
  const res = await axios.post(`${API_URL}/ai/offer-questions`, job);
  return res.data;
};

/**
 * Inicia el scraper para una plataforma específica.
 * @param {string} platform Nombre de la plataforma (e.g., computrabajo, indeed).
 * @returns {Promise<void>}
 */
export const startBot = async (platform: string): Promise<void> => {
  await axios.post(`${API_URL}/bot/${platform}`);
};

/**
 * Genera respuestas personalizadas a las preguntas de una postulación usando IA.
 * @param {object} params Preguntas, contexto opcional y perfil del usuario.
 * @returns {Promise<{ answers: ApplicationAnswer[] }>} Respuestas generadas.
 */
export const generateApplicationAnswers = async (params: {
  questions: string;
  jobContext?: string;
  extraInstructions?: string;
  profile: Profile;
}): Promise<AIAnswersResponse> => {
  const res = await axios.post(`${API_URL}/ai/answers`, params);
  return res.data;
};
