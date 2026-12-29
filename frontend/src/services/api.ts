import axios from 'axios';
import type {
  ActivityResponse,
  AIStatsResponse,
  AnswersResponse,
  ApplicationPack,
  BotInfo,
  BotLogsResponse,
  HealthResponse,
  HistoryAnswer,
  JobDetailResponse,
  JobsResponse,
  KanbanResponse,
  OfferQuestionsResponse,
  PreferencesResponse,
  Profile,
  ProfileStatusResponse,
  SavedFilter,
  SettingsResponse,
  StatsResponse,
  TailoredCvResponse,
} from '../types';

/** URL base de la API (configurable con VITE_API_URL). */
export const API_BASE: string = ((import.meta.env.VITE_API_URL as string | undefined) || 'http://localhost:3000/api').replace(/\/$/, '');
/** Origen del backend (sin /api), usado para descargas de PDF. */
export const API_ORIGIN: string = API_BASE.replace(/\/api$/, '');
/** URL del stream SSE de actividad en tiempo real. */
export const EVENTS_URL = `${API_BASE}/events`;

const http = axios.create({ baseURL: API_BASE, timeout: 30000 });

/** Extrae un mensaje de error legible desde una respuesta Axios o Error. */
export function getErrorText(err: unknown, fallback = 'Ocurrió un error inesperado.'): string {
  const anyErr = err as any;
  const serverMsg = anyErr?.response?.data?.error;
  if (typeof serverMsg === 'string' && serverMsg.trim()) return serverMsg;
  if (anyErr?.code === 'ECONNABORTED') return 'La solicitud tardó demasiado. Inténtalo nuevamente.';
  if (anyErr?.message === 'Network Error' || anyErr?.code === 'ERR_NETWORK') return 'No se pudo conectar con el backend. Verifica que esté en ejecución.';
  if (typeof anyErr?.message === 'string' && anyErr.message.trim()) return anyErr.message;
  return fallback;
}

function buildParams(params: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length) out[key] = value.join(',');
    } else if (typeof value === 'boolean') {
      if (value) out[key] = '1';
    } else {
      out[key] = String(value);
    }
  }
  return out;
}

// --- Sistema / salud ---
export async function getHealth(): Promise<HealthResponse> {
  const res = await http.get('/health');
  return res.data;
}

// --- Perfil ---
export async function getProfile(): Promise<Profile> {
  const res = await http.get('/profile');
  return res.data;
}

export async function updateProfile(profile: Profile): Promise<{ status: string; profileChanged: boolean }> {
  const res = await http.post('/profile', profile);
  return res.data;
}

export async function uploadCV(file: File): Promise<{ cvPath: string; fileName: string }> {
  const formData = new FormData();
  formData.append('cv', file);
  const res = await http.post('/upload-cv', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 60000,
  });
  return res.data;
}

export async function getProfileStatus(): Promise<ProfileStatusResponse> {
  const res = await http.get('/profile/status');
  return res.data;
}

// --- Ofertas ---
export async function getJobs(params: Record<string, unknown> = {}): Promise<JobsResponse> {
  const res = await http.get('/jobs', { params: buildParams(params) });
  return res.data;
}

export async function getJob(id: number): Promise<JobDetailResponse> {
  const res = await http.get(`/jobs/${id}`);
  return res.data;
}

export async function patchJob(id: number, data: Record<string, unknown>): Promise<{ status: string; job: JobDetailResponse['job'] }> {
  const res = await http.patch(`/jobs/${id}`, data);
  return res.data;
}

export async function restoreJob(id: number): Promise<void> {
  await http.post(`/jobs/${id}/restore`);
}

export async function getKanban(pages: Record<string, number> = {}): Promise<KanbanResponse> {
  const res = await http.get('/kanban', { params: pages });
  return res.data;
}

// --- Filtros guardados ---
export async function getSavedFilters(): Promise<{ filters: SavedFilter[] }> {
  const res = await http.get('/filters/saved');
  return res.data;
}

export async function saveFilter(name: string, query: Record<string, unknown>): Promise<{ id: number }> {
  const res = await http.post('/filters/saved', { name, query });
  return res.data;
}

export async function deleteSavedFilter(id: number): Promise<void> {
  await http.delete(`/filters/saved/${id}`);
}

// --- Bots ---
export async function getBots(): Promise<{ bots: BotInfo[] }> {
  const res = await http.get('/bots');
  return res.data;
}

export async function getBotLogs(limit = 40): Promise<BotLogsResponse> {
  const res = await http.get('/bots/logs', { params: { limit } });
  return res.data;
}

export async function startBot(platform: string): Promise<{ status: string; platform: string; message?: string }> {
  const res = await http.post(`/bot/${platform}`);
  return res.data;
}

export async function startAllBots(): Promise<{ results: Array<{ platform: string; started: boolean; message: string }> }> {
  const res = await http.post('/bots/start-all');
  return res.data;
}

export async function stopAllBots(): Promise<{ stopped: string[] }> {
  const res = await http.post('/bots/stop-all');
  return res.data;
}

export async function stopBot(platform: string): Promise<{ status: string }> {
  const res = await http.post(`/bots/${platform}/stop`);
  return res.data;
}

export async function pauseBot(platform: string, paused: boolean): Promise<void> {
  await http.post(`/bots/${platform}/pause`, { paused });
}

export async function updateBotConfig(platform: string, config: Record<string, unknown>): Promise<{ config: BotInfo['config'] }> {
  const res = await http.put(`/bots/${platform}/config`, config);
  return res.data;
}

// --- Asistente / IA ---
export async function getOfferQuestions(job: { title?: string; company?: string; summary?: string; location?: string }): Promise<OfferQuestionsResponse> {
  const res = await http.post('/ai/offer-questions', job, { timeout: 60000 });
  return res.data;
}

export async function generateAnswers(params: {
  questions: string;
  jobContext?: string;
  extraInstructions?: string;
  profile?: Profile;
  jobId?: number;
  tone?: string;
  maxChars?: number | null;
  force?: boolean;
}): Promise<AnswersResponse> {
  const res = await http.post('/ai/answers', params, { timeout: 120000 });
  return res.data;
}

export async function generateApplicationPack(
  jobId: number,
  params: { tone?: string; maxChars?: number | null; topics?: string[]; extraInstructions?: string } = {}
): Promise<ApplicationPack> {
  const res = await http.post(`/jobs/${jobId}/assistant`, params, { timeout: 120000 });
  return res.data;
}

export async function getAssistantHistory(jobId: number): Promise<{ answers: HistoryAnswer[] }> {
  const res = await http.get(`/jobs/${jobId}/assistant/history`);
  return res.data;
}

export async function generateTailoredCv(jobId: number): Promise<TailoredCvResponse> {
  const res = await http.post(`/jobs/${jobId}/cv`, {}, { timeout: 120000 });
  return res.data;
}

export async function getAiStats(): Promise<AIStatsResponse> {
  const res = await http.get('/ai/stats');
  return res.data;
}

export async function retryPendingAi(limit = 5): Promise<{ processed: number; succeeded: number; failed: number }> {
  const res = await http.post('/ai/retry-pending', { limit }, { timeout: 120000 });
  return res.data;
}

// --- Preferencias ---
export async function getPreferences(): Promise<PreferencesResponse> {
  const res = await http.get('/preferences');
  return res.data;
}

export async function resetPreferences(): Promise<void> {
  await http.post('/preferences/reset');
}

// --- Notificaciones ---
export async function getNotifications(params: { unread?: boolean; limit?: number } = {}): Promise<{ notifications: import('../types').NotificationItem[]; unread: number }> {
  const res = await http.get('/notifications', { params: params.unread ? { unread: 1, limit: params.limit || 50 } : { limit: params.limit || 50 } });
  return res.data;
}

export async function getUnreadCount(): Promise<{ unread: number }> {
  const res = await http.get('/notifications/unread-count');
  return res.data;
}

export async function markNotificationRead(id: number): Promise<{ unread: number }> {
  const res = await http.post(`/notifications/${id}/read`);
  return res.data;
}

export async function markAllNotificationsRead(): Promise<{ unread: number; updated: number }> {
  const res = await http.post('/notifications/read-all');
  return res.data;
}

export async function generateNotifications(): Promise<{ created: number }> {
  const res = await http.post('/notifications/generate');
  return res.data;
}

// --- Estadísticas / actividad / configuración ---
export async function getStats(range: string): Promise<StatsResponse> {
  const res = await http.get('/stats', { params: { range } });
  return res.data;
}

export async function getActivity(): Promise<ActivityResponse> {
  const res = await http.get('/activity');
  return res.data;
}

export async function getSettings(): Promise<SettingsResponse> {
  const res = await http.get('/settings');
  return res.data;
}

export async function createBackup(): Promise<{ fileName: string }> {
  const res = await http.post('/backup');
  return res.data;
}

export async function checkExpiry(limit = 25, force = false): Promise<{ checked: number; active: number; possiblyExpired: number; expired: number; unverifiable: number }> {
  const res = await http.post('/jobs/check-expiry', { limit, force }, { timeout: 180000 });
  return res.data;
}

export type Draft = { id: number; title: string; company: string | null; score: number; downloadUrl: string };
export async function getDrafts(): Promise<Draft[]> {
  return (await http.post('/cv/shortlist', {}, { timeout: 30000 })).data;
}
