import { useState } from 'react';
import type { TailoredCvResponse } from '../types';
import * as api from '../services/api';
import { API_ORIGIN } from '../services/api';
import { useToast } from '../context/ToastContext';
import { Icon } from './icons';
import { cx } from '../utils/format';

interface TailoredCvPanelProps {
  jobId: number;
  cvAvailable: boolean | null;
}

/** Generador local de CV personalizado en PDF (ATS) sin modificar el CV original. */
export function TailoredCvPanel({ jobId, cvAvailable }: TailoredCvPanelProps) {
  const { toast } = useToast();
  const [result, setResult] = useState<TailoredCvResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generate = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.generateTailoredCv(jobId);
      setResult(res);
      toast('CV personalizado generado.', 'success');
    } catch (err) {
      setError(api.getErrorText(err, 'No se pudo generar el CV personalizado.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-primary/20 bg-primary/[0.04] p-4">
        <p className="flex items-center gap-1.5 text-sm font-semibold"><Icon name="file" className="h-4 w-4 text-primary" />CV personalizado para esta oferta</p>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          Genera un PDF nuevo y optimizado para filtros ATS (texto seleccionable, una columna, secciones ordenadas por relevancia y palabras clave de la oferta). Usa tu perfil y tu CV actual, y <strong>nunca sobrescribe tu CV original</strong>. El archivo queda en <code className="rounded bg-surface2 px-1">uploads/cv-generated/</code> y se limpia a los 30 días.
        </p>
        {cvAvailable === false && (
          <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
            <Icon name="warning" className="mt-0.5 h-3.5 w-3.5 shrink-0" />No hay un CV cargado en tu perfil. Se generará solo con los datos del perfil; para un mejor resultado sube tu CV en «Mi perfil».
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={generate} disabled={loading}>
            <Icon name="sparkles" className={cx('h-3.5 w-3.5', loading && 'animate-pulse')} />
            {loading ? 'Generando PDF…' : result ? 'Generar nueva versión' : 'Generar CV en PDF'}
          </button>
          {result && (
            <a href={`${API_ORIGIN}${result.downloadUrl}`} target="_blank" rel="noopener noreferrer" className="btn-secondary px-3 py-1.5 text-xs">
              <Icon name="download" className="h-3.5 w-3.5" />Descargar PDF
            </a>
          )}
        </div>
        {error && (
          <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
            <Icon name="warning" className="mt-0.5 h-3.5 w-3.5 shrink-0" />{error}
          </p>
        )}
      </div>

      {result && (
        <div className="space-y-4 animate-fade-in">
          <div className="card-pad">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold">Archivo generado</p>
              <span className="badge border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                <Icon name="shield" className="h-3.5 w-3.5" />CV original intacto
              </span>
            </div>
            <p className="mt-1 break-all text-xs text-muted">{result.fileName}</p>
            <div className="mt-3">
              <p className="label">Resumen profesional adaptado</p>
              <p className="whitespace-pre-wrap rounded-lg bg-surface2 p-3 text-xs leading-relaxed">{result.summary}</p>
            </div>
            <div className="mt-3">
              <p className="label">Orden de secciones</p>
              <div className="flex flex-wrap gap-1.5">
                {result.sectionsOrder.map((s, i) => (
                  <span key={i} className="rounded-md border border-border bg-surface2 px-2 py-0.5 text-[11px] text-muted">{i + 1}. {s}</span>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="card-pad">
              <p className="label">Palabras clave de la oferta incluidas ({result.matchedKeywords.length})</p>
              <div className="flex flex-wrap gap-1.5">
                {result.matchedKeywords.length === 0 ? <span className="text-xs text-muted">Sin coincidencias detectadas.</span> : result.matchedKeywords.map((k) => (
                  <span key={k} className="badge border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300">{k}</span>
                ))}
              </div>
            </div>
            <div className="card-pad">
              <p className="label">Palabras clave que no están en tu perfil ({result.missingKeywords.length})</p>
              <div className="flex flex-wrap gap-1.5">
                {result.missingKeywords.length === 0 ? <span className="text-xs text-muted">No faltan palabras clave relevantes.</span> : result.missingKeywords.map((k) => (
                  <span key={k} className={cx('badge border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300')}>{k}</span>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-muted">No se agregan automáticamente: confirma que realmente las dominas antes de incluirlas.</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
