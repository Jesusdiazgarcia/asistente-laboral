import sqlite3 from 'sqlite3';
import { open, Database } from 'sqlite';
import path from 'path';

/**
 * Instancia global de la base de datos de SQLite.
 */
let db: Database<sqlite3.Database, sqlite3.Statement>;

/**
 * Inicializa la conexión a la base de datos SQLite y crea las tablas necesarias
 * si aún no existen en el archivo `database.sqlite` ubicado en la raíz del proyecto.
 * También realiza migraciones menores (como añadir columnas faltantes).
 * 
 * @returns {Promise<void>} Una promesa que se resuelve cuando la base de datos está lista.
 */
export async function initDb(): Promise<void> {
  // Abre o crea el archivo de la base de datos
  db = await open({
    filename: path.join(__dirname, '../../database.sqlite'),
    driver: sqlite3.Database
  });

  // Activa Write-Ahead Logging (WAL) para mejorar la concurrencia
  await db.exec('PRAGMA journal_mode = WAL;');

  // Creación de las tablas principales del sistema
  await db.exec(`
    -- Almacena el perfil del usuario (JSON serializado)
    CREATE TABLE IF NOT EXISTS user_profile (
      id INTEGER PRIMARY KEY,
      data TEXT NOT NULL
    );
    -- Registra los logs de ejecución o errores de los bots
    CREATE TABLE IF NOT EXISTS application_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_url TEXT NOT NULL,
      platform TEXT NOT NULL,
      status TEXT NOT NULL,
      error_message TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    -- Almacena las ofertas de trabajo scrapeadas
    CREATE TABLE IF NOT EXISTS job_offers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      company TEXT,
      url TEXT NOT NULL UNIQUE,
      platform TEXT NOT NULL,
      location TEXT DEFAULT 'Sin especificar',
      status TEXT DEFAULT 'Pendiente',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      discarded_at DATETIME
    );
    -- Almacena el estado en tiempo real de cada bot (una fila por plataforma)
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
  `);

  // Migración: Asegurarse de que exista la columna 'discarded_at'
  const tableInfo = await db.all('PRAGMA table_info(job_offers)');
  const hasDiscardedAt = tableInfo.some((column: any) => column.name === 'discarded_at');
  if (!hasDiscardedAt) {
    await db.exec('ALTER TABLE job_offers ADD COLUMN discarded_at DATETIME');
  }

  // Migración: Asegurarse de que exista la columna 'location'
  const hasLocation = tableInfo.some((column: any) => column.name === 'location');
  if (!hasLocation) {
    await db.exec("ALTER TABLE job_offers ADD COLUMN location TEXT DEFAULT 'Sin especificar'");
  }

  // Migración: Asegurarse de que exista la columna 'summary' (resumen/descripción de la oferta)
  const hasSummary = tableInfo.some((column: any) => column.name === 'summary');
  if (!hasSummary) {
    await db.exec('ALTER TABLE job_offers ADD COLUMN summary TEXT');
  }

  console.log('Database initialized');
}

/**
 * Obtiene la instancia activa de la base de datos SQLite.
 * Debe ser llamada después de que `initDb` se haya resuelto con éxito.
 * 
 * @throws {Error} Si se intenta obtener la base de datos antes de ser inicializada.
 * @returns {Database<sqlite3.Database, sqlite3.Statement>} La instancia de la base de datos.
 */
export function getDb(): Database<sqlite3.Database, sqlite3.Statement> {
  if (!db) {
    throw new Error('Database not initialized');
  }
  return db;
}

/**
 * Registra un evento o error del bot en la tabla application_logs.
 * 
 * @param {string} jobUrl La URL del trabajo o palabra clave relacionada.
 * @param {string} platform La plataforma (Ej. Computrabajo, Indeed).
 * @param {string} status El estado (Ej. 'Error', 'Info').
 * @param {string} errorMessage El mensaje a registrar.
 */
export async function logApplicationEvent(jobUrl: string, platform: string, status: string, errorMessage: string = '') {
  try {
    const database = getDb();
    await database.run(
      'INSERT INTO application_logs (job_url, platform, status, error_message) VALUES (?, ?, ?, ?)',
      [jobUrl, platform, status, errorMessage]
    );
  } catch (err) {
    console.error('No se pudo registrar el evento de aplicación:', err);
  }
}
