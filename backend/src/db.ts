import sqlite3 from 'sqlite3';
import { open, Database } from 'sqlite';
import path from 'path';
import fs from 'fs';
import { buildSearchText, normalizeText } from './utils/text';

/**
 * Instancia global de la base de datos SQLite.
 * Se usa una sola conexión con WAL + busy_timeout para evitar bloqueos.
 */
let db: Database<sqlite3.Database, sqlite3.Statement>;
let activeDbPath = '';

const SCHEMA_VERSION = 2;

function defaultDbPath(): string {
  return path.join(__dirname, '../../database.sqlite');
}

/** Ruta activa de la base de datos (DATABASE_PATH permite bases temporales en pruebas). */
export function getDbPath(): string {
  return activeDbPath || process.env.DATABASE_PATH || defaultDbPath();
}

/**
 * Crea un respaldo local consistente de la base de datos en la carpeta `backups/`.
 * Usa VACUUM INTO (incluye cambios en WAL) y mantiene solo los últimos respaldos.
 */
export async function createBackup(kind: 'migration' | 'auto' | 'manual' = 'manual'): Promise<string | null> {
  try {
    const dbPath = getDbPath();
    if (!db || !fs.existsSync(dbPath)) return null;
    const dir = path.join(path.dirname(dbPath), 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
    const target = path.join(dir, `database-${kind}-${stamp}.sqlite`);
    try {
      await db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    } catch {
      fs.copyFileSync(dbPath, target);
    }
    // Limpieza: conservar los últimos 12 respaldos por tipo
    const files = fs.readdirSync(dir)
      .filter((f) => f.startsWith(`database-${kind}-`) && f.endsWith('.sqlite'))
      .sort()
      .reverse();
    for (const old of files.slice(12)) {
      try { fs.unlinkSync(path.join(dir, old)); } catch { /* ignorar */ }
    }
    return target;
  } catch (err: any) {
    console.error('[DB] No se pudo crear el respaldo local:', err?.message || err);
    return null;
  }
}

/** Lista los respaldos locales disponibles (más recientes primero). */
export function listBackups(): Array<{ name: string; size: number; createdAt: string }> {
  try {
    const dir = path.join(path.dirname(getDbPath()), 'backups');
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir)
      .filter((f) => f.endsWith('.sqlite'))
      .map((name) => {
        const stat = fs.statSync(path.join(dir, name));
        return { name, size: stat.size, createdAt: stat.mtime.toISOString() };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 30);
  } catch {
    return [];
  }
}

async function tableExists(name: string): Promise<boolean> {
  const row = await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [name]);
  return !!row;
}

/** Añade una columna solo si no existe (migración compatible con bases existentes). */
async function ensureColumn(table: string, column: string, definition: string): Promise<void> {
  const info = await db.all(`PRAGMA table_info(${table})`);
  if (!info.some((c: any) => c.name === column)) {
    await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

async function getSetting(key: string): Promise<string | null> {
  const row = await db.get('SELECT value FROM app_settings WHERE key = ?', [key]);
  return row?.value ?? null;
}

async function setSetting(key: string, value: string): Promise<void> {
  await db.run(
    'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, value]
  );
}

/**
 * Inicializa la conexión SQLite, crea tablas e índices y aplica migraciones no destructivas.
 * Antes de tocar una base existente genera un respaldo local.
 *
 * @param dbPath Ruta opcional (por defecto DATABASE_PATH o database.sqlite en la raíz).
 */
export async function initDb(dbPath?: string): Promise<void> {
  activeDbPath = dbPath || process.env.DATABASE_PATH || defaultDbPath();
  const isExistingFile = fs.existsSync(activeDbPath) && fs.statSync(activeDbPath).size > 0;

  db = await open({ filename: activeDbPath, driver: sqlite3.Database });

  // WAL mejora la concurrencia lectura/escritura; busy_timeout evita SQLITE_BUSY.
  await db.exec('PRAGMA journal_mode = WAL;');
  await db.exec('PRAGMA busy_timeout = 8000;');
  await db.exec('PRAGMA synchronous = NORMAL;');
  await db.exec('PRAGMA foreign_keys = ON;');

  const hadJobOffers = await tableExists('job_offers');
  if (isExistingFile && hadJobOffers) {
    const backup = await createBackup('migration');
    if (backup) console.log(`[DB] Respaldo local previo a migración creado: ${backup}`);
  }

  await db.exec(`
    CREATE TABLE IF NOT EXISTS user_profile (
      id INTEGER PRIMARY KEY,
      data TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS application_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_url TEXT NOT NULL,
      platform TEXT NOT NULL,
      status TEXT NOT NULL,
      error_message TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS job_offers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      company TEXT,
      url TEXT NOT NULL UNIQUE,
      platform TEXT NOT NULL,
      location TEXT DEFAULT 'Sin especificar',
      status TEXT DEFAULT 'Pendiente',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      discarded_at DATETIME,
      summary TEXT,
      salary_min INTEGER,
      salary_max INTEGER,
      salary_text TEXT,
      currency TEXT DEFAULT 'CLP',
      modality TEXT,
      contract_type TEXT,
      workday TEXT,
      experience_text TEXT,
      experience_years INTEGER,
      education TEXT,
      published_at TEXT,
      expires_at TEXT,
      technologies TEXT,
      benefits TEXT,
      requirements_must TEXT,
      requirements_nice TEXT,
      source_job_id TEXT,
      compatibility_score REAL,
      compatibility_class TEXT,
      compatibility_details TEXT,
      compatibility_updated_at TEXT,
      compatibility_profile_hash TEXT,
      compatibility_cv_hash TEXT,
      ai_status TEXT,
      ai_error TEXT,
      ai_attempts INTEGER DEFAULT 0,
      ai_last_attempt_at TEXT,
      ai_next_retry_at TEXT,
      is_favorite INTEGER DEFAULT 0,
      notes TEXT,
      applied_at TEXT,
      interview_at TEXT,
      status_changed_at TEXT,
      availability_status TEXT DEFAULT 'No verificable',
      availability_checked_at TEXT,
      availability_detail TEXT,
      duplicate_group_id INTEGER,
      canonical_job_id INTEGER,
      is_duplicate INTEGER DEFAULT 0,
      search_norm TEXT,
      reviewed_at TEXT,
      region TEXT,
      commune TEXT,
      raw_extra TEXT
    );
    CREATE TABLE IF NOT EXISTS bot_status (
      platform TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'idle',
      keyword TEXT,
      jobs_found INTEGER DEFAULT 0,
      last_error TEXT,
      started_at DATETIME,
      finished_at DATETIME,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS job_status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER NOT NULL,
      from_status TEXT,
      to_status TEXT NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS bot_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      platform TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      duration_ms INTEGER,
      status TEXT NOT NULL,
      keyword TEXT,
      jobs_found INTEGER DEFAULT 0,
      jobs_new INTEGER DEFAULT 0,
      duplicates INTEGER DEFAULT 0,
      discarded INTEGER DEFAULT 0,
      errors INTEGER DEFAULT 0,
      error_message TEXT
    );
    CREATE TABLE IF NOT EXISTS bot_config (
      platform TEXT PRIMARY KEY,
      enabled INTEGER DEFAULT 1,
      paused INTEGER DEFAULT 0,
      frequency_hours INTEGER DEFAULT 4,
      max_pages INTEGER DEFAULT 3,
      max_duration_ms INTEGER DEFAULT 1200000,
      keywords TEXT,
      next_run_at TEXT,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS ai_cache (
      cache_key TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      response TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ai_stats (
      provider TEXT NOT NULL,
      date TEXT NOT NULL,
      purpose TEXT NOT NULL,
      success INTEGER DEFAULT 0,
      errors INTEGER DEFAULT 0,
      cache_hits INTEGER DEFAULT 0,
      skipped INTEGER DEFAULT 0,
      PRIMARY KEY (provider, date, purpose)
    );
    CREATE TABLE IF NOT EXISTS ai_errors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      purpose TEXT,
      message TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      priority TEXT DEFAULT 'normal',
      link TEXT,
      dedupe_key TEXT UNIQUE,
      read INTEGER DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS saved_filters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      query TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS application_answers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER,
      question_key TEXT,
      topic TEXT,
      question TEXT,
      answer TEXT NOT NULL,
      tone TEXT,
      method TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS preference_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER,
      action TEXT NOT NULL,
      meta TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS job_duplicates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      canonical_job_id INTEGER NOT NULL,
      duplicate_job_id INTEGER NOT NULL UNIQUE,
      confidence REAL NOT NULL,
      reasons TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );
  `);

  // Migraciones de columnas para bases creadas con versiones anteriores
  const jobColumns: Array<[string, string]> = [
    ['discarded_at', 'DATETIME'],
    ['location', "TEXT DEFAULT 'Sin especificar'"],
    ['summary', 'TEXT'],
    ['salary_min', 'INTEGER'], ['salary_max', 'INTEGER'], ['salary_text', 'TEXT'],
    ['currency', "TEXT DEFAULT 'CLP'"], ['modality', 'TEXT'], ['contract_type', 'TEXT'],
    ['workday', 'TEXT'], ['experience_text', 'TEXT'], ['experience_years', 'INTEGER'],
    ['education', 'TEXT'], ['published_at', 'TEXT'], ['expires_at', 'TEXT'],
    ['technologies', 'TEXT'], ['benefits', 'TEXT'], ['requirements_must', 'TEXT'],
    ['requirements_nice', 'TEXT'], ['source_job_id', 'TEXT'],
    ['compatibility_score', 'REAL'], ['compatibility_class', 'TEXT'],
    ['compatibility_details', 'TEXT'], ['compatibility_updated_at', 'TEXT'],
    ['compatibility_profile_hash', 'TEXT'], ['compatibility_cv_hash', 'TEXT'],
    ['ai_status', 'TEXT'], ['ai_error', 'TEXT'], ['ai_attempts', 'INTEGER DEFAULT 0'],
    ['ai_last_attempt_at', 'TEXT'], ['ai_next_retry_at', 'TEXT'],
    ['is_favorite', 'INTEGER DEFAULT 0'], ['notes', 'TEXT'],
    ['applied_at', 'TEXT'], ['interview_at', 'TEXT'], ['status_changed_at', 'TEXT'],
    ['availability_status', "TEXT DEFAULT 'No verificable'"], ['availability_checked_at', 'TEXT'],
    ['availability_detail', 'TEXT'], ['duplicate_group_id', 'INTEGER'],
    ['canonical_job_id', 'INTEGER'], ['is_duplicate', 'INTEGER DEFAULT 0'],
    ['search_norm', 'TEXT'], ['reviewed_at', 'TEXT'], ['region', 'TEXT'],
    ['commune', 'TEXT'], ['raw_extra', 'TEXT'],
  ];
  for (const [column, definition] of jobColumns) {
    await ensureColumn('job_offers', column, definition);
  }

  // Índices que benefician filtros, ordenamientos y dashboard
  await db.exec(`
    CREATE INDEX IF NOT EXISTS idx_jobs_status ON job_offers(status);
    CREATE INDEX IF NOT EXISTS idx_jobs_platform ON job_offers(platform);
    CREATE INDEX IF NOT EXISTS idx_jobs_created ON job_offers(created_at);
    CREATE INDEX IF NOT EXISTS idx_jobs_score ON job_offers(compatibility_score);
    CREATE INDEX IF NOT EXISTS idx_jobs_ai_status ON job_offers(ai_status);
    CREATE INDEX IF NOT EXISTS idx_jobs_availability ON job_offers(availability_status);
    CREATE INDEX IF NOT EXISTS idx_jobs_canonical ON job_offers(canonical_job_id);
    CREATE INDEX IF NOT EXISTS idx_jobs_duplicate ON job_offers(is_duplicate);
    CREATE INDEX IF NOT EXISTS idx_jobs_published ON job_offers(published_at);
    CREATE INDEX IF NOT EXISTS idx_jobs_favorite ON job_offers(is_favorite);
    CREATE INDEX IF NOT EXISTS idx_jobs_company ON job_offers(company);
    CREATE INDEX IF NOT EXISTS idx_jobs_status_changed ON job_offers(status_changed_at);
    CREATE INDEX IF NOT EXISTS idx_jobs_applied ON job_offers(applied_at);
    CREATE INDEX IF NOT EXISTS idx_history_job ON job_status_history(job_id);
    CREATE INDEX IF NOT EXISTS idx_logs_platform ON application_logs(platform, created_at);
    CREATE INDEX IF NOT EXISTS idx_notifications_read ON notifications(read, created_at);
    CREATE INDEX IF NOT EXISTS idx_answers_job ON application_answers(job_id);
    CREATE INDEX IF NOT EXISTS idx_runs_platform ON bot_runs(platform, started_at);
    CREATE INDEX IF NOT EXISTS idx_ai_cache_created ON ai_cache(created_at);
    CREATE INDEX IF NOT EXISTS idx_pref_events_created ON preference_events(created_at);
  `);

  // Configuración inicial de bots (conserva la programación de 4 horas)
  const defaultBots: Array<[string, number, number, number, number]> = [
    // platform, enabled, frequency_hours, max_pages, max_duration_ms
    ['Computrabajo', 1, 4, 3, 1200000],
    ['Indeed', 1, 4, 2, 1200000],
    ['Trabajando', 1, 4, 2, 1200000],
    ['Chiletrabajos', 1, 6, 2, 900000],
    ['GetOnBoard', 1, 6, 2, 600000],
  ];
  for (const [platform, enabled, freq, maxPages, maxDuration] of defaultBots) {
    await db.run(
      `INSERT OR IGNORE INTO bot_config (platform, enabled, paused, frequency_hours, max_pages, max_duration_ms, updated_at)
       VALUES (?, ?, 0, ?, ?, ?, ?)`,
      [platform, enabled, freq, maxPages, maxDuration, new Date().toISOString()]
    );
  }

  // Migración de datos compatible (sin borrar información)
  const schemaVersion = parseInt((await getSetting('schema_version')) || '0', 10);
  const needsDataMigration = schemaVersion < SCHEMA_VERSION;

  if (needsDataMigration) {
    // Clasificación de estado de IA para ofertas previas (no se pierde nada)
    await db.run(
      `UPDATE job_offers SET ai_status = CASE
         WHEN status = 'Descartado' THEN 'Descartada'
         ELSE 'Evaluada localmente' END
       WHERE ai_status IS NULL OR ai_status = ''`
    );
    await db.run(
      `UPDATE job_offers SET availability_status = 'No verificable'
       WHERE availability_status IS NULL OR availability_status = ''`
    );
    await db.run(
      `UPDATE job_offers SET status_changed_at = COALESCE(discarded_at, created_at, ?)
       WHERE status_changed_at IS NULL`,
      [new Date().toISOString()]
    );
    await db.run(
      `UPDATE job_offers SET applied_at = status_changed_at
       WHERE applied_at IS NULL AND status IN ('Postulado','EnProceso','Entrevista','OfertaRecibida','Rechazada','Finalizada')`
    );
    await db.run(`UPDATE job_offers SET is_duplicate = 0 WHERE is_duplicate IS NULL`);
    await db.run(`UPDATE job_offers SET is_favorite = 0 WHERE is_favorite IS NULL`);
    await db.run(`UPDATE job_offers SET ai_attempts = 0 WHERE ai_attempts IS NULL`);
  }

  // Rellenar search_norm donde falte (búsqueda tolerante a tildes) y analizar campos faltantes
  const missingSearch = await db.all(
    `SELECT id, title, company, location, summary FROM job_offers
     WHERE search_norm IS NULL OR search_norm = '' LIMIT 500`
  );
  for (const row of missingSearch) {
    await db.run('UPDATE job_offers SET search_norm = ? WHERE id = ?', [
      buildSearchText(row.title, row.company, row.location, row.summary),
      row.id,
    ]);
  }

  // Última pasada: asegurar que no queden ofertas "Descartado" con eliminación pendiente
  await setSetting('schema_version', String(SCHEMA_VERSION));

  console.log(`Database initialized (${activeDbPath})`);
}

/** Obtiene la instancia activa de la base de datos SQLite. */
export function getDb(): Database<sqlite3.Database, sqlite3.Statement> {
  if (!db) {
    throw new Error('Database not initialized');
  }
  return db;
}

/** Cierra la conexión activa (usado en pruebas y apagado controlado). */
export async function closeDb(): Promise<void> {
  if (db) {
    try { await db.close(); } catch { /* ya cerrada */ }
    db = undefined as any;
  }
}

/** Lee una configuración persistente (app_settings). */
export async function getAppSetting(key: string): Promise<string | null> {
  if (!db) return null;
  return getSetting(key);
}

/** Guarda una configuración persistente (app_settings). */
export async function setAppSetting(key: string, value: string): Promise<void> {
  if (!db) return;
  await setSetting(key, value);
}

/** Registra un evento o error del bot en application_logs. */
export async function logApplicationEvent(jobUrl: string, platform: string, status: string, errorMessage: string = '') {
  try {
    const database = getDb();
    await database.run(
      'INSERT INTO application_logs (job_url, platform, status, error_message) VALUES (?, ?, ?, ?)',
      [String(jobUrl).slice(0, 300), String(platform).slice(0, 60), String(status).slice(0, 60), String(errorMessage).slice(0, 1000)]
    );
  } catch (err) {
    console.error('No se pudo registrar el evento de aplicación:', err);
  }
}

/** Normaliza un texto para búsqueda (re-export usado por jobStorage). */
export function normalizeForSearch(value: unknown): string {
  return normalizeText(value);
}
