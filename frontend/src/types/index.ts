/** Tipos compartidos del frontend (reflejan las respuestas reales del backend). */

export interface Profile {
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
  [key: string]: string | undefined;
}

export interface BreakdownEntry {
  weight: number;
  score: number | null;
  reason: string;
}

export interface CompatibilityDetails {
  review?: { warnings: string[]; checks: string[]; conflict: boolean };
  score: number;
  classification: string;
  color: 'green' | 'lime' | 'yellow' | 'orange' | 'red';
  emoji: string;
  recommendation: string;
  confidence: 'Alta' | 'Media' | 'Baja';
  matchedRequirements: string[];
  missingRequirements: string[];
  matchedSkills: string[];
  missingSkills: string[];
  reasons: string[];
  breakdown: Record<string, BreakdownEntry>;
  method: 'local' | 'ai';
  disclaimer: string;
}

export interface Job {
  id: number;
  title: string;
  company: string | null;
  url: string;
  platform: string;
  location: string | null;
  status: string;
  created_at: string;
  discarded_at?: string | null;
  summary: string;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_text?: string | null;
  currency?: string | null;
  modality?: string | null;
  contract_type?: string | null;
  workday?: string | null;
  experience_text?: string | null;
  experience_years?: number | null;
  education?: string | null;
  published_at?: string | null;
  expires_at?: string | null;
  technologies: string[];
  benefits?: string | null;
  requirements_must: string[];
  requirements_nice: string[];
  source_job_id?: string | null;
  compatibility_score?: number | null;
  compatibility_class?: string | null;
  compatibility: CompatibilityDetails | null;
  ai_status?: string | null;
  ai_error?: string | null;
  ai_attempts?: number | null;
  ai_next_retry_at?: string | null;
  is_favorite: number;
  notes?: string | null;
  applied_at?: string | null;
  interview_at?: string | null;
  status_changed_at?: string | null;
  availability_status?: string | null;
  availability_checked_at?: string | null;
  availability_detail?: string | null;
  canonical_job_id?: number | null;
  is_duplicate: number;
  reviewed_at?: string | null;
  region?: string | null;
  commune?: string | null;
  opportunity?: { priority: number; fresh: number; pay: number; caution: number };
  previousPosting?: { id: number; published_at: string };
  preference_adjustment: number;
  preference_reasons: string[];
}

export interface JobsResponse {
  jobs: Job[];
  total: number;
  page: number;
  currentPage: number;
  totalPages: number;
  pageSize: number;
  sort: string;
}

export interface JobDetailResponse {
  job: Job;
  group: Array<{ id: number; platform: string; url: string; title: string; company: string | null; created_at: string }>;
  history: Array<{ id: number; from_status: string | null; to_status: string; note: string | null; created_at: string }>;
  answersHistory: HistoryAnswer[];
}

export interface HistoryAnswer {
  id: number;
  topic: string | null;
  question: string | null;
  answer: string;
  tone: string | null;
  method: string | null;
  created_at: string;
}

export interface AIInfo {
  provider: 'gemini' | 'openai';
  model: string;
  baseUrl: string;
  ready: boolean;
  available?: boolean;
  reason?: string | null;
  retryAt?: number | null;
}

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

export interface HealthResponse {
  status: string;
  geminiConfigured: boolean;
  ai: AIInfo;
  aiQuota: GeminiQuotaInfo;
}

export interface OfferQuestionsResponse {
  questions: string;
  source?: 'ai' | 'local';
  warning?: string;
}

export interface GeneratedAnswer {
  topic: string;
  label: string;
  question: string;
  answer: string;
  charCount: number;
  maxChars: number | null;
  truncated: boolean;
  insufficient: boolean;
  method: 'ai' | 'local' | 'reused' | string;
  reused?: boolean;
}

export interface ApplicationPack {
  answers: GeneratedAnswer[];
  tone: string;
  maxChars: number | null;
  method: 'ai' | 'local';
  warning?: string;
  candidateSummary: {
    name: string;
    matchedSkills: string[];
    missingSkills: string[];
    hasCv: boolean;
  };
}

export interface AnswersResponse {
  answers: Array<{ question: string; answer: string; reused: boolean; method: string; charCount: number; truncated: boolean }>;
  warning?: string;
}

export interface TailoredCvResponse {
  fileName: string;
  downloadUrl: string;
  keywords: string[];
  matchedKeywords: string[];
  missingKeywords: string[];
  sectionsOrder: string[];
  summary: string;
  originalCvUntouched: boolean;
  method: string;
}

export interface NotificationItem {
  id: number;
  type: string;
  title: string;
  message: string;
  priority: 'alta' | 'normal' | 'baja' | string;
  link?: string | null;
  read: number;
  created_at: string;
}

export interface BotRun {
  id: number;
  platform: string;
  started_at: string;
  finished_at: string | null;
  duration_ms: number | null;
  status: string;
  keyword: string | null;
  jobs_found: number;
  jobs_new: number;
  duplicates: number;
  discarded: number;
  errors: number;
  error_message: string | null;
}

export interface BotConfig {
  enabled: boolean;
  paused: boolean;
  frequency_hours: number;
  max_pages: number;
  max_duration_ms: number;
  keywords: string;
  next_run_at: string | null;
}

export interface BotInfo {
  key: string;
  name: string;
  label: string;
  needsBrowser: boolean;
  running: boolean;
  stopRequested: boolean;
  status: {
    platform: string;
    status: 'idle' | 'running' | 'done' | 'stopped' | 'error';
    keyword: string | null;
    jobs_found: number;
    last_error: string | null;
    started_at: string | null;
    finished_at: string | null;
    updated_at: string;
  };
  config: BotConfig;
  lastRun: BotRun | null;
  history: BotRun[];
}

export interface BotLogsResponse {
  logs: Array<{ id: number; job_url: string; platform: string; status: string; error_message: string | null; created_at: string }>;
  runs: BotRun[];
}

export interface ChartPoint {
  label: string;
  count: number;
}

export interface StatsResponse {
  range: string;
  generatedAt: string;
  kpis: {
    totalFound: number;
    totalActive: number;
    today: number;
    last24h: number;
    highCompatibility: number;
    excellentCompatibility: number;
    pending: number;
    discarded: number;
    applied: number;
    interviews: number;
    activeProcesses: number;
    favorites: number;
    expired: number;
    possiblyExpired: number;
    duplicates: number;
    averageCompatibility: number | null;
  };
  charts: {
    offersPerDay: ChartPoint[];
    applicationsPerWeek: ChartPoint[];
    byPlatform: ChartPoint[];
    byModality: ChartPoint[];
    byCompatibilityLevel: ChartPoint[];
    byLocation: ChartPoint[];
    salaryPublished: {
      count: number;
      min: number | null;
      max: number | null;
      average: number | null;
      buckets: ChartPoint[];
      recent: Array<{ id: number; title: string; company: string | null; salary_text: string; salary_min: number | null; salary_max: number | null }>;
    };
    topTechnologies: ChartPoint[];
    topMissingSkills: ChartPoint[];
    employers: ChartPoint[];
    portalResults: { platform: string; total: number; applied: number; interviews: number }[];
    salaryReferences: { role: string; count: number; median: number }[];
    peak: ChartPoint | null;
    byStatus: ChartPoint[];
  };
}

export interface KanbanCard {
  id: number;
  title: string;
  company: string | null;
  platform: string;
  compatibility_score: number | null;
  compatibility_class: string | null;
  location: string | null;
  modality: string | null;
  salary_text: string | null;
  published_at: string | null;
  created_at: string;
  status: string;
  status_changed_at: string;
  is_favorite: number;
  ai_status: string | null;
  interview_at: string | null;
  applied_at: string | null;
  notes: string | null;
}

export interface KanbanResponse {
  columns: Array<{ key: string; label: string; total: number; page: number; totalPages: number; jobs: KanbanCard[] }>;
  discarded: number;
}

export interface SavedFilter {
  id: number;
  name: string;
  query: Record<string, string>;
  created_at: string;
}

export interface ActivityResponse {
  statusChanges: Array<{ id: number; job_id: number; from_status: string | null; to_status: string; note: string | null; created_at: string; title: string | null; company: string | null }>;
  botRuns: BotRun[];
  recentJobs: Array<{ id: number; title: string; company: string | null; platform: string; location: string | null; compatibility_score: number | null; published_at: string | null; created_at: string }>;
  notifications: NotificationItem[];
}

export interface AIStatsResponse {
  today: { success: number; errors: number; cacheHits: number; skipped: number };
  period: { days: number; success: number; errors: number; cacheHits: number; skipped: number };
  byProvider: Array<{ provider: string; success: number; errors: number; cacheHits: number; skipped: number }>;
  byPurpose: Array<{ purpose: string; success: number; errors: number; cacheHits: number; skipped: number }>;
  daily: Array<{ date: string; success: number; errors: number; cacheHits: number }>;
  recentErrors: Array<{ id: number; provider: string; purpose: string | null; message: string; created_at: string }>;
  provider: string;
  model: string;
}

export interface PreferencesResponse {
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

export interface ProfileStatusResponse {
  cv: { exists: boolean; fileName: string | null; hash: string | null; chars: number; analyzed: boolean };
  detected: {
    skills: string[];
    yearsExperience: number | null;
    educationLabel: string | null;
    location: string | null;
    profileHash: string;
    cvHash: string | null;
  };
}

export interface SettingsResponse {
  backups: Array<{ name: string; size: number; createdAt: string }>;
  databaseFile: string;
  platforms: Array<{ key: string; name: string; label: string; needsBrowser: boolean }>;
  omittedPortals: Array<{ name: string; reason: string }>;
  limits: { maxCvMb: number; maxPagesPerBot: number; maxBatchAi: number };
  expiry: { intervalHours: number; lastCheck: Record<string, unknown> | null };
  aiProvider: string;
}
