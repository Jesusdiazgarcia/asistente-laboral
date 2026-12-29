import { useEffect, useRef, useState } from 'react';
import type { Profile } from '../types';
import * as api from '../services/api';
import { useProfile } from '../hooks/useProfile';
import { useToast } from '../context/ToastContext';
import { Icon } from '../components/icons';
import { cx, formatDate } from '../utils/format';

const MODALITY_OPTIONS = ['', 'Remoto', 'Híbrido', 'Presencial', 'Indiferente'];

/** Formulario de perfil, carga de CV y datos detectados automáticamente. */
export function ProfilePage() {
  const { toast } = useToast();
  const { profile, status, loading, error, refresh, save, uploadCv } = useProfile();
  const [form, setForm] = useState<Profile>({});
  const [initial, setInitial] = useState('{}');
  const [saving, setSaving] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (profile) {
      setForm(profile);
      setInitial(JSON.stringify(profile));
    }
  }, [profile]);

  const dirty = JSON.stringify(form) !== initial;
  const set = (key: keyof Profile, value: string) => setForm((prev) => ({ ...prev, [key]: value }));

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await save(form);
      setInitial(JSON.stringify(form));
      toast(res.profileChanged
        ? 'Perfil guardado. La compatibilidad de las ofertas se está recalculando.'
        : 'Perfil guardado. No hubo cambios que afecten la compatibilidad.', 'success');
    } catch (err) {
      toast(api.getErrorText(err, 'No se pudo guardar el perfil.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUpload = async () => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast('El archivo supera el límite de 10 MB.', 'error');
      return;
    }
    if (!/\.(pdf|docx?|txt)$/i.test(file.name)) {
      toast('Formato no permitido. Usa PDF, DOC, DOCX o TXT.', 'error');
      return;
    }
    setUploading(true);
    try {
      const res = await uploadCv(file);
      toast(`CV «${res.fileName}» subido y analizado. Tu CV original no se modifica.`, 'success');
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      toast(api.getErrorText(err, 'No se pudo subir el CV.'), 'error');
    } finally {
      setUploading(false);
    }
  };

  if (loading && !profile) {
    return (
      <div className="space-y-4">
        <div className="skeleton h-20 w-full" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="skeleton h-96 lg:col-span-2" /><div className="skeleton h-96" />
        </div>
      </div>
    );
  }

  if (error && !profile) {
    return (
      <div className="card-pad text-center">
        <Icon name="warning" className="mx-auto mb-2 h-8 w-8 text-red-500" />
        <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        <button className="btn-secondary mt-3" onClick={() => refresh()}>Reintentar</button>
      </div>
    );
  }

  const cv = status?.cv;
  const detected = status?.detected;

  return (
    <div className="space-y-5">
      {/* Barra de estado */}
      <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Icon name="user" className="h-4 w-4 text-primary" />Perfil del candidato
            {dirty && <span className="badge border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">Cambios sin guardar</span>}
          </p>
          <p className="mt-1 text-xs text-muted">Estos datos se usan para la compatibilidad, los bots y las respuestas del asistente. No se inventan datos: si falta información, el asistente lo indica.</p>
        </div>
        <button type="button" className="btn-primary shrink-0" onClick={handleSave} disabled={saving || !dirty}>
          <Icon name="save" className="h-4 w-4" />{saving ? 'Guardando…' : 'Guardar cambios'}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          {/* Datos personales */}
          <section className="card-pad">
            <h2 className="mb-3 text-sm font-bold">Datos personales</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="p-first">Nombre</label>
                <input id="p-first" className="input" value={form.firstName || ''} onChange={(e) => set('firstName', e.target.value)} autoComplete="given-name" />
              </div>
              <div>
                <label className="label" htmlFor="p-last">Apellido</label>
                <input id="p-last" className="input" value={form.lastName || ''} onChange={(e) => set('lastName', e.target.value)} autoComplete="family-name" />
              </div>
              <div>
                <label className="label" htmlFor="p-email">Correo electrónico</label>
                <input id="p-email" type="email" className="input" value={form.email || ''} onChange={(e) => set('email', e.target.value)} autoComplete="email" />
              </div>
              <div>
                <label className="label" htmlFor="p-phone">Teléfono</label>
                <input id="p-phone" className="input" placeholder="Ej: +56 9 1234 5678" value={form.phone || ''} onChange={(e) => set('phone', e.target.value)} autoComplete="tel" />
              </div>
              <div>
                <label className="label" htmlFor="p-location">Ciudad / comuna</label>
                <input id="p-location" className="input" placeholder="Ej: Santiago, Ñuñoa" value={form.location || ''} onChange={(e) => set('location', e.target.value)} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label" htmlFor="p-region">Región</label>
                  <input id="p-region" className="input" placeholder="Ej: Metropolitana" value={form.region || ''} onChange={(e) => set('region', e.target.value)} />
                </div>
                <div>
                  <label className="label" htmlFor="p-commune">Comuna</label>
                  <input id="p-commune" className="input" placeholder="Ej: Ñuñoa" value={form.commune || ''} onChange={(e) => set('commune', e.target.value)} />
                </div>
              </div>
            </div>
          </section>

          {/* Perfil profesional */}
          <section className="card-pad space-y-3">
            <h2 className="text-sm font-bold">Perfil profesional y preferencias</h2>
            <div>
              <label className="label" htmlFor="p-keywords">Cargos y palabras clave de búsqueda</label>
              <textarea id="p-keywords" className="input min-h-[70px] resize-y" placeholder="Ej: desarrollador frontend, React, analista de datos" value={form.keywords || ''} onChange={(e) => set('keywords', e.target.value)} />
              <p className="mt-1 text-[11px] text-muted">Sepáralos con coma. Se usan para calcular compatibilidad y como búsqueda por defecto de los bots.</p>
            </div>
            <div>
              <label className="label" htmlFor="p-skills">Habilidades y tecnologías</label>
              <textarea id="p-skills" className="input min-h-[70px] resize-y" placeholder="Ej: React, TypeScript, SQL, Excel, atención al cliente" value={form.skills || ''} onChange={(e) => set('skills', e.target.value)} />
              <p className="mt-1 text-[11px] text-muted">Incluye solo habilidades reales. También se detectan automáticamente desde tu CV.</p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="label" htmlFor="p-years">Años de experiencia</label>
                <input id="p-years" type="number" min={0} max={60} className="input" placeholder="Ej: 3" value={form.yearsExperience || ''} onChange={(e) => set('yearsExperience', e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="p-education">Formación académica</label>
                <input id="p-education" className="input" placeholder="Ej: Ingeniería en Informática" value={form.education || ''} onChange={(e) => set('education', e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="p-modality">Modalidad preferida</label>
                <select id="p-modality" className="input" value={form.preferredModality || ''} onChange={(e) => set('preferredModality', e.target.value)}>
                  {MODALITY_OPTIONS.map((m) => <option key={m} value={m}>{m || 'Sin preferencia'}</option>)}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="p-salary">Pretensión salarial (CLP)</label>
                <input id="p-salary" className="input" placeholder="Ej: 1.200.000 líquidos" value={form.expectedSalary || ''} onChange={(e) => set('expectedSalary', e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="p-availability">Disponibilidad</label>
                <input id="p-availability" className="input" placeholder="Ej: inmediata, 30 días, jornada completa" value={form.availability || ''} onChange={(e) => set('availability', e.target.value)} />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="p-prefs">Preferencias laborales</label>
              <textarea id="p-prefs" className="input min-h-[70px] resize-y" placeholder="Ej: prefiero empresa grande, horario diurno, sin viajes frecuentes…" value={form.preferences || ''} onChange={(e) => set('preferences', e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="p-ai">Indicaciones para el asistente IA</label>
              <textarea id="p-ai" className="input min-h-[70px] resize-y" placeholder="Ej: tono cercano, destacar experiencia en atención de clientes…" value={form.aiInstructions || ''} onChange={(e) => set('aiInstructions', e.target.value)} />
              <p className="mt-1 text-[11px] text-muted">Solo guían el estilo de las respuestas. El asistente nunca debe inventar experiencia, estudios ni habilidades.</p>
            </div>
          </section>
        </div>

        {/* Columna CV y datos detectados */}
        <div className="space-y-5">
          <section className="card-pad">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-bold"><Icon name="file" className="h-4 w-4 text-primary" />Currículum (CV)</h2>
            {cv?.exists ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 text-xs dark:border-emerald-800/60 dark:bg-emerald-950/30">
                <p className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300"><Icon name="check" className="h-4 w-4" />CV cargado</p>
                <p className="mt-1 break-all font-medium">{cv.fileName || form.cvPath}</p>
                <p className="mt-1 text-[11px] text-muted">{cv.chars} caracteres de texto analizados{cv.analyzed ? ' · análisis en caché' : ''}</p>
                {cv.hash && <p className="mt-0.5 text-[10px] text-muted">Hash: {cv.hash.slice(0, 12)}…</p>}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted">
                <Icon name="file" className="mx-auto mb-1.5 h-7 w-7 text-muted/50" />
                No hay un CV cargado. Pégalo o descríbelo en tu perfil profesional para mejorar la compatibilidad y el asistente.
              </div>
            )}

            <div className="mt-3 space-y-2">
              <label className="label" htmlFor="cv-file">Subir nuevo CV</label>
              <input
                id="cv-file"
                ref={fileInputRef}
                type="file"
                accept=".pdf,.doc,.docx,.txt,application/pdf"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="block w-full cursor-pointer rounded-lg border border-border bg-surface text-xs text-muted file:mr-3 file:cursor-pointer file:rounded-l-lg file:border-0 file:bg-primary/10 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-primary hover:file:bg-primary/20"
              />
              <p className="text-[11px] text-muted">PDF recomendado (hasta 10 MB; también DOC, DOCX o TXT). Se valida que el archivo sea un documento real.</p>
              <button type="button" className="btn-primary w-full px-3 py-1.5 text-xs" onClick={handleUpload} disabled={!file || uploading}>
                <Icon name="file" className="h-3.5 w-3.5" />{uploading ? 'Subiendo y analizando…' : file ? `Subir «${file.name.slice(0, 28)}${file.name.length > 28 ? '…' : ''}»` : 'Selecciona un archivo'}
              </button>
            </div>
            <p className="mt-3 rounded-lg bg-surface2 px-3 py-2 text-[11px] leading-relaxed text-muted">
              Tu CV se guarda localmente. Los CV personalizados se crean en archivos nuevos y nunca sobrescriben el original.
            </p>
          </section>

          <section className="card-pad">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-bold"><Icon name="sparkles" className="h-4 w-4 text-primary" />Datos detectados automáticamente</h2>
            {detected && status ? (
              <div className="space-y-3 text-xs">
                <div>
                  <p className="label">Habilidades detectadas (perfil + CV)</p>
                  {detected.skills.length ? (
                    <div className="flex flex-wrap gap-1.5">
                      {detected.skills.map((s) => <span key={s} className="rounded-md border border-border bg-surface2 px-2 py-0.5 text-[11px]">{s}</span>)}
                    </div>
                  ) : <p className="text-muted">Sin habilidades detectadas todavía. Agrégalas en tu perfil o sube tu CV.</p>}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-lg bg-surface2 px-3 py-2">
                    <p className="text-[10px] font-semibold uppercase text-muted">Experiencia</p>
                    <p className="font-medium">{detected.yearsExperience !== null ? `${detected.yearsExperience} año(s)` : 'No detectada'}</p>
                  </div>
                  <div className="rounded-lg bg-surface2 px-3 py-2">
                    <p className="text-[10px] font-semibold uppercase text-muted">Formación</p>
                    <p className="truncate font-medium" title={detected.educationLabel || ''}>{detected.educationLabel || 'No detectada'}</p>
                  </div>
                  <div className="col-span-2 rounded-lg bg-surface2 px-3 py-2">
                    <p className="text-[10px] font-semibold uppercase text-muted">Ubicación</p>
                    <p className="font-medium">{detected.location || form.location || 'No detectada'}</p>
                  </div>
                </div>
                <p className="text-[11px] text-muted">
                  <Icon name="info" className="mr-1 inline h-3.5 w-3.5" />Estos datos se derivan de tu perfil y CV. Si algo no corresponde, corrígelo en el formulario: el sistema prioriza lo que tú declaras.
                </p>
              </div>
            ) : <p className="text-xs text-muted">Aún no hay datos detectados.</p>}
          </section>

          <p className={cx('text-[11px] text-muted')}>Última carga de estado: {formatDate(new Date().toISOString())}. Los cambios de perfil recalculan la compatibilidad de las ofertas activas.</p>
        </div>
      </div>
    </div>
  );
}
