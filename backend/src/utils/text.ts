import crypto from 'crypto';

/** Stopwords en español usadas para similitud y extracción de palabras clave. */
const STOPWORDS = new Set([
  'a', 'al', 'algo', 'algunas', 'algunos', 'ante', 'antes', 'como', 'con', 'contra', 'cual',
  'cuando', 'de', 'del', 'desde', 'donde', 'durante', 'e', 'el', 'ella', 'ellas', 'ellos', 'en',
  'entre', 'era', 'erais', 'eran', 'eras', 'eres', 'es', 'esa', 'esas', 'ese', 'eso', 'esos',
  'esta', 'estaba', 'estado', 'estamos', 'estan', 'estar', 'estas', 'este', 'esto', 'estos',
  'estoy', 'fue', 'fueron', 'ha', 'han', 'has', 'hasta', 'hay', 'la', 'las', 'le', 'les', 'lo',
  'los', 'mas', 'me', 'mi', 'mis', 'mucho', 'muy', 'no', 'nos', 'o', 'os', 'otra', 'otras',
  'otro', 'otros', 'para', 'pero', 'poco', 'por', 'porque', 'que', 'quien', 'se', 'sea', 'ser',
  'si', 'sin', 'sobre', 'son', 'soy', 'su', 'sus', 'te', 'tiene', 'tienen', 'todo', 'todos',
  'tu', 'tus', 'un', 'una', 'uno', 'unos', 'y', 'ya', 'yo', 'the', 'and', 'or', 'of', 'to', 'in',
  'for', 'with', 'a', 'an', 'is', 'are', 'se', 'lo', 'le', 'sus', 'nuestro', 'nuestra',
]);

/** Quita tildes/diacríticos, pasa a minúsculas y normaliza separadores. */
export function normalizeText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9+#.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Texto normalizado para búsquedas tolerantes a mayúsculas y tildes. */
export function buildSearchText(...parts: Array<string | null | undefined>): string {
  return normalizeText(parts.filter(Boolean).join(' ')).slice(0, 2000);
}

/** Convierte una palabra o frase en tokens sin stopwords. */
export function tokenize(value: unknown, minLength = 3): string[] {
  const norm = normalizeText(value);
  if (!norm) return [];
  const tokens = norm
    .split(' ')
    .map((t) => t.replace(/^[.+#]+|[.+#]+$/g, ''))
    .filter((t) => t.length >= minLength && !STOPWORDS.has(t));
  return tokens;
}

/** Similitud de Jaccard entre dos conjuntos de tokens. */
export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) {
    if (b.has(x)) inter++;
  }
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

/** Extrae entidades HTML comunes y etiquetas, devolviendo texto plano legible. */
export function stripHtml(html: unknown): string {
  if (typeof html !== 'string') return '';
  const named: Record<string, string> = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', aacute: 'á', eacute: 'é',
    iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', Aacute: 'Á', Eacute: 'É', Iacute: 'Í',
    Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', hellip: '…', mdash: '—', ndash: '–', bull: '•',
    laquo: '«', raquo: '»', iexcl: '¡', iquest: '¿', ordm: 'º', ordf: 'ª', copy: '©',
  };
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\s*\/\s*(p|div|li|h[1-6]|tr)\s*>/gi, '\n')
    .replace(/<\s*li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      try { return String.fromCodePoint(parseInt(hex, 16)); } catch { return ' '; }
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      try { return String.fromCodePoint(parseInt(dec, 10)); } catch { return ' '; }
    })
    .replace(/&([a-zA-Z]+);/g, (m, name) => named[name] ?? m)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Recorta un texto a un máximo de caracteres. */
export function truncate(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  return text.length > max ? text.slice(0, max) : text;
}

/** JSON.parse seguro con valor por defecto. */
export function safeJsonParse<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

/** Hash SHA-256 en hexadecimal. */
export function sha256(value: string | Buffer): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/** Fecha/hora local actual en formato ISO. */
export function nowIso(): string {
  return new Date().toISOString();
}

/** Fecha/hora en formato SQLite (UTC 'YYYY-MM-DD HH:MM:SS'). */
export function nowSql(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

/** Convierte una fecha ISO/SQLite a milisegundos, o null si es inválida. */
export function toMs(value: string | null | undefined): number | null {
  if (!value) return null;
  // SQLite CURRENT_TIMESTAMP no trae zona horaria: se asume UTC.
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(value)
    ? value.replace(' ', 'T') + 'Z'
    : value;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : null;
}

/** Formatea un número como monto CLP legible (sin decimales). */
export function formatClp(amount: number): string {
  return '$' + Math.round(amount).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
