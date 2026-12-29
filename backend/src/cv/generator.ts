import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import type { JobRecord, UserProfile } from '../types';
import { buildCandidateContext, candidateHasSkill } from '../candidate';
import { analyzeCompatibilityLocal } from '../compatibility';
import { extractKeywords, extractTechnologies, jobTechnologies } from '../bot/jobParser';
import { normalizeText, tokenize } from '../utils/text';
import { safeFileName } from '../utils/security';

const GENERATED_DIR = process.env.GENERATED_CV_DIR || path.join(__dirname, '../../uploads/cv-generated');
const MAX_AGE_DAYS = 30;

/** Asegura la carpeta de CV generados (nunca se toca el CV original). */
function ensureDir(): void {
  if (!fs.existsSync(GENERATED_DIR)) fs.mkdirSync(GENERATED_DIR, { recursive: true });
}

/** Limpia PDFs generados antiguos para no acumular archivos temporales. */
export function cleanupGeneratedCvs(): number {
  ensureDir();
  let removed = 0;
  try {
    const cutoff = Date.now() - MAX_AGE_DAYS * 86400000;
    for (const file of fs.readdirSync(GENERATED_DIR)) {
      if (!file.endsWith('.pdf')) continue;
      const full = path.join(GENERATED_DIR, file);
      const stat = fs.statSync(full);
      if (stat.mtimeMs < cutoff) {
        fs.unlinkSync(full);
        removed++;
      }
    }
  } catch {
    // limpieza no crítica
  }
  return removed;
}

/** Devuelve la ruta segura de un CV generado (evita path traversal). */
export function resolveGeneratedCv(fileName: string): string | null {
  if (!/^[A-Za-z0-9._-]+\.pdf$/.test(fileName)) return null;
  const full = path.resolve(GENERATED_DIR, fileName);
  const base = path.resolve(GENERATED_DIR) + path.sep;
  if (!full.startsWith(base)) return null;
  if (!fs.existsSync(full)) return null;
  return full;
}

interface CvSection {
  title: string;
  lines: string[];
}

const SECTION_PATTERNS: Array<{ re: RegExp; canonical: string; priority: number }> = [
  { re: /^(resumen|perfil(?:\s+profesional)?|sobre m[ií]|objetivo(?:\s+profesional)?)\b/i, canonical: 'Resumen profesional', priority: 1 },
  { re: /^(habilidades|conocimientos|competencias|skills|tecnolog[ií]as)\b/i, canonical: 'Habilidades y conocimientos', priority: 2 },
  { re: /^(experiencia(?:\s+laboral)?|experiencia\s+profesional)\b/i, canonical: 'Experiencia laboral', priority: 3 },
  { re: /^(formaci[oó]n|educaci[oó]n|estudios|antecedentes\s+acad[eé]micos)\b/i, canonical: 'Formación académica', priority: 4 },
  { re: /^(certificaciones|cursos|capacitaci[oó]n)\b/i, canonical: 'Certificaciones y cursos', priority: 5 },
  { re: /^(idiomas)\b/i, canonical: 'Idiomas', priority: 6 },
  { re: /^(datos personales|informaci[oó]n personal)\b/i, canonical: 'Datos personales', priority: 7 },
  { re: /^(referencias)\b/i, canonical: 'Referencias', priority: 8 },
];

function matchHeading(line: string): { canonical: string; priority: number } | null {
  const clean = line.replace(/^[•\-*#\s]+/, '').replace(/[:.]+$/, '').trim();
  if (!clean || clean.length > 60) return null;
  for (const p of SECTION_PATTERNS) {
    if (p.re.test(clean)) return { canonical: p.canonical, priority: p.priority };
  }
  return null;
}

/** Divide el texto del CV en secciones usando encabezados reconocibles. */
function parseCvSections(cvText: string): { header: string[]; sections: CvSection[] } {
  const lines = cvText.replace(/\r/g, '').split('\n').map((l) => l.trim());
  const header: string[] = [];
  const sections: CvSection[] = [];
  let current: CvSection | null = null;

  for (const line of lines) {
    if (!line) {
      if (current) current.lines.push('');
      continue;
    }
    const heading = matchHeading(line);
    if (heading) {
      const existing = sections.find((s) => s.title === heading.canonical);
      if (existing) {
        current = existing;
      } else {
        current = { title: heading.canonical, lines: [] };
        sections.push(current);
      }
      continue;
    }
    if (current) current.lines.push(line);
    else header.push(line);
  }
  return { header, sections };
}

function scoreText(text: string, keywordSet: Set<string>): number {
  const tokens = tokenize(text, 3);
  if (!tokens.length) return 0;
  let hits = 0;
  for (const t of tokens) if (keywordSet.has(t)) hits++;
  return hits;
}

/** Reordena líneas de habilidades para destacar primero las que coinciden con la oferta. */
function prioritizeSkills(lines: string[], keywordSet: Set<string>): string[] {
  const items: string[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    // Si la línea es una lista separada por comas/pipes, conservar cada ítem como línea
    if (/(,|\||;)/.test(line) && line.split(/[,|;]/).length > 2) {
      for (const part of line.split(/[,|;]/)) {
        const item = part.trim();
        if (item) items.push(item);
      }
    } else {
      items.push(line.trim());
    }
  }
  return items
    .map((item, idx) => ({ item, idx, score: scoreText(item, keywordSet) }))
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .map((x) => x.item);
}

/** Reordena bloques de experiencia según su afinidad con la oferta. */
function prioritizeExperience(lines: string[], keywordSet: Set<string>): string[] {
  const blocks: string[][] = [];
  let current: string[] = [];
  for (const line of lines) {
    if (!line.trim()) {
      if (current.length) { blocks.push(current); current = []; }
      continue;
    }
    // Nueva entrada si la línea parece fecha/cargo de inicio y ya hay contenido
    if (current.length >= 2 && /^(19|20)\d{2}\b|\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\s+(19|20)\d{2}/i.test(line)) {
      blocks.push(current);
      current = [line];
      continue;
    }
    current.push(line);
  }
  if (current.length) blocks.push(current);
  if (!blocks.length) return lines.filter((l) => l.trim());
  const scored = blocks.map((block, idx) => ({ block, idx, score: scoreText(block.join(' '), keywordSet) }));
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return scored.flatMap((b) => b.block).map((l) => l.trim()).filter(Boolean);
}

/** Construye un resumen profesional verídico seleccionando solo oraciones/renglones existentes. */
function buildTailoredSummary(sections: CvSection[], keywordSet: Set<string>, profile: UserProfile, years: number | null, education: string): string {
  const summarySection = sections.find((s) => s.title === 'Resumen profesional');
  const sentences: string[] = [];
  if (summarySection) {
    for (const line of summarySection.lines) {
      for (const sentence of line.split(/(?<=[.!?])\s+/)) {
        const s = sentence.trim();
        if (s.length >= 20) sentences.push(s);
      }
    }
  }
  if (sentences.length > 0) {
    const ranked = sentences
      .map((s, idx) => ({ s, idx, score: scoreText(s, keywordSet) }))
      .sort((a, b) => b.score - a.score || a.idx - b.idx)
      .slice(0, 4)
      .sort((a, b) => a.idx - b.idx)
      .map((x) => x.s);
    return ranked.join(' ').slice(0, 700);
  }
  // Sin resumen en el CV: construir solo con datos reales del perfil/CV
  const parts: string[] = [];
  const name = [profile.firstName, profile.lastName].filter(Boolean).join(' ').trim();
  if (name) parts.push(`${name}.`);
  if (education) parts.push(`Formación: ${education}.`);
  if (years !== null) parts.push(`Experiencia declarada: ${years} año(s).`);
  const skills = (profile.skills || '').split(/[,;\n|]+/).map((s) => s.trim()).filter(Boolean).slice(0, 10);
  if (skills.length) parts.push(`Habilidades: ${skills.join(', ')}.`);
  return parts.join(' ').slice(0, 700);
}

function extractContactFromCv(cvText: string): { email: string; phone: string } {
  return {
    email: cvText.match(/[\w.+-]+@[\w-]+\.[\w.-]+/)?.[0] || '',
    phone: cvText.match(/(?:\+?56\s?)?(?:9\s?\d{4}\s?\d{4}|\d{2}\s?\d{3}\s?\d{4})/)?.[0]?.trim() || '',
  };
}

function renderPdf(filePath: string, content: {
  name: string;
  contact: string;
  title: string;
  keywordsLine: string;
  summary: string;
  sections: Array<{ title: string; lines: string[] }>;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      ensureDir();
      const doc = new PDFDocument({ size: 'A4', margins: { top: 48, bottom: 48, left: 52, right: 52 }, info: { Title: `CV ${content.name}`.trim(), Author: content.name || 'Candidato' } });
      const stream = fs.createWriteStream(filePath);
      stream.on('finish', () => resolve());
      stream.on('error', (err) => reject(err));
      doc.pipe(stream);

      const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
      doc.font('Helvetica-Bold').fontSize(20).fillColor('#111111').text(content.name || 'Currículum Vitae', { width });
      if (content.contact) {
        doc.moveDown(0.2);
        doc.font('Helvetica').fontSize(9.5).fillColor('#444444').text(content.contact, { width });
      }
      doc.moveDown(0.3);
      doc.font('Helvetica').fontSize(9.5).fillColor('#555555').text(content.title, { width });

      const addSection = (title: string, lines: string[]) => {
        if (!lines.length) return;
        doc.moveDown(0.8);
        doc.font('Helvetica-Bold').fontSize(11.5).fillColor('#111111').text(title.toUpperCase(), { width });
        doc.moveDown(0.25);
        doc.font('Helvetica').fontSize(10).fillColor('#1f1f1f');
        lines.forEach((line) => {
          if (!line.trim()) { doc.moveDown(0.25); return; }
          const clean = line.replace(/^[\s•▪◦*\-]+/, '').trim();
          if (!clean) return;
          doc.text(clean, { width, align: 'left', lineGap: 2 });
          doc.moveDown(0.18);
        });
      };

      addSection('Resumen profesional', content.summary ? [content.summary] : []);
      addSection('Palabras clave relevantes', content.keywordsLine ? [content.keywordsLine] : []);
      for (const section of content.sections) addSection(section.title, section.lines);

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

export interface TailoredCvResult {
  fileName: string;
  downloadUrl: string;
  keywords: string[];
  matchedKeywords: string[];
  missingKeywords: string[];
  sectionsOrder: string[];
  summary: string;
  originalCvUntouched: true;
  method: 'local';
}

/**
 * Genera una versión del CV adaptada a la oferta, localmente y sin IA.
 * - Nunca modifica ni sobrescribe el CV original.
 * - Solo reorganiza y destaca información verídica existente en CV/perfil.
 * - PDF de una columna, texto seleccionable, sin gráficos (compatible con ATS).
 */
export async function generateTailoredCv(job: JobRecord, profileOverride?: UserProfile): Promise<TailoredCvResult> {
  const ctx = await buildCandidateContext(profileOverride);
  const p = ctx.profile;
  const cvText = ctx.cvText || '';

  if (!cvText && !p.skills && !p.education && !p.yearsExperience && !p.keywords) {
    throw new Error('No hay CV ni datos suficientes en el perfil para generar una versión personalizada.');
  }

  // 1. Palabras clave de la oferta
  const jobTechs = jobTechnologies(job);
  const textKeywords = extractKeywords(`${job.title || ''}\n${job.summary || ''}`, 30);
  const titleTokens = tokenize(job.title || '', 3);
  const keywords = Array.from(new Set([
    ...jobTechs,
    ...extractTechnologies(job.summary || ''),
    ...titleTokens,
    ...textKeywords.filter((k) => k.length >= 4),
  ])).slice(0, 30);
  const keywordSet = new Set(keywords.flatMap((k) => normalizeText(k).split(' ')).filter((t) => t.length >= 3));

  const matchedKeywords = jobTechs.filter((t) => candidateHasSkill(t, ctx));
  const missingKeywords = jobTechs.filter((t) => !candidateHasSkill(t, ctx));

  // 2. Analizar y reorganizar el CV existente
  const parsed = cvText ? parseCvSections(cvText) : { header: [], sections: [] };
  const sections: CvSection[] = parsed.sections.map((section) => ({ ...section, lines: [...section.lines] }));

  const ensureSection = (title: string, priority: number): CvSection => {
    let section = sections.find((s) => s.title === title);
    if (!section) {
      section = { title, lines: [] };
      sections.push(section);
      (section as any).__priority = priority;
    }
    return section;
  };

  // Habilidades: si el CV no tiene sección, usar solo habilidades reales del perfil
  const profileSkills = (p.skills || '').split(/[,;\n|]+/).map((s) => s.trim()).filter(Boolean);
  if (profileSkills.length > 0) {
    const skillsSection = ensureSection('Habilidades y conocimientos', 2);
    for (const skill of profileSkills) {
      if (!skillsSection.lines.some((l) => normalizeText(l).includes(normalizeText(skill)))) {
        skillsSection.lines.push(skill);
      }
    }
  }
  // Experiencia: si el CV no tiene sección, usar declaración del perfil solo si existe
  if (p.yearsExperience && String(p.yearsExperience).trim()) {
    const expSection = ensureSection('Experiencia laboral', 3);
    if (expSection.lines.filter((l) => l.trim()).length === 0) {
      expSection.lines.push(`Experiencia declarada en el perfil: ${String(p.yearsExperience).trim()}`);
    }
  }
  if (p.education && String(p.education).trim() && !sections.some((s) => s.title === 'Formación académica')) {
    ensureSection('Formación académica', 4).lines.push(String(p.education).trim());
  }

  // 3. Reordenar según relevancia
  const priorityOf = (title: string) => SECTION_PATTERNS.find((p) => p.canonical === title)?.priority ?? 9;
  const ordered = [...sections].sort((a, b) => priorityOf(a.title) - priorityOf(b.title));

  const finalSections = ordered.map((section) => {
    let lines = section.lines.filter((l) => l.trim().length > 0 || l === '');
    if (section.title === 'Habilidades y conocimientos') lines = prioritizeSkills(lines, keywordSet);
    else if (section.title === 'Experiencia laboral') lines = prioritizeExperience(lines, keywordSet);
    return { title: section.title, lines };
  }).filter((s) => s.lines.some((l) => l.trim()));

  // 4. Encabezado y resumen
  const cvContact = extractContactFromCv(cvText);
  const name = [p.firstName, p.lastName].filter(Boolean).join(' ').trim()
    || (parsed.header.find((l) => /^[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+){1,3}$/.test(l)) || 'Currículum Vitae');
  const email = p.email || cvContact.email;
  const phone = p.phone || cvContact.phone;
  const location = ctx.locationText;
  const contact = [email, phone, location].filter(Boolean).join(' · ');
  const summary = buildTailoredSummary(sections, keywordSet, p, ctx.yearsExperience, ctx.educationLabel);
  const keywordsLine = matchedKeywords.length
    ? matchedKeywords.join(', ')
    : (profileSkills.length ? profileSkills.slice(0, 10).join(', ') : '');

  // Si el CV no tenía secciones reconocibles (texto plano), conservar todo el contenido original
  if (finalSections.length === 0 && cvText.trim()) {
    finalSections.push({ title: 'Contenido del CV', lines: cvText.split(/\n+/).map((l) => l.trim()).filter(Boolean) });
  }

  // 5. Nombre de archivo único (nunca sobrescribe el original ni otros CV)
  const companySlug = safeFileName(job.company || 'empresa').slice(0, 24);
  const roleSlug = safeFileName(job.title || 'cargo').slice(0, 28);
  const fileName = `CV-${safeFileName(name || 'candidato').slice(0, 24)}-${companySlug}-${roleSlug}-${Date.now()}.pdf`;
  const filePath = path.join(GENERATED_DIR, fileName);

  await renderPdf(filePath, {
    name,
    contact,
    title: `CV adaptado para: ${job.title || 'Cargo'}${job.company ? ` — ${job.company}` : ''}`,
    keywordsLine,
    summary,
    sections: finalSections,
  });

  cleanupGeneratedCvs();

  return {
    fileName,
    downloadUrl: `/api/cv/generated/${encodeURIComponent(fileName)}`,
    keywords,
    matchedKeywords,
    missingKeywords,
    sectionsOrder: finalSections.map((s) => s.title),
    summary,
    originalCvUntouched: true,
    method: 'local',
  };
}

void analyzeCompatibilityLocal;
