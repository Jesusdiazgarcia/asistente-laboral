import { useCallback, useEffect, useRef, useState } from 'react';
import type { AnswersResponse, ApplicationPack, GeneratedAnswer, HistoryAnswer } from '../types';
import * as api from '../services/api';
import { useToast } from '../context/ToastContext';
import { Icon } from './icons';
import { cx, formatDateTime } from '../utils/format';

interface EditableAnswer extends GeneratedAnswer {
  edited?: boolean;
}

interface AssistantPanelProps {
  jobId: number;
  initialHistory: HistoryAnswer[];
}

const TONES = [
  { value: 'profesional', label: 'Profesional' },
  { value: 'cercano', label: 'Cercano' },
  { value: 'directo', label: 'Directo' },
];
const MAX_CHARS_OPTIONS = [
  { value: '300', label: '300 caracteres' },
  { value: '500', label: '500 caracteres' },
  { value: '800', label: '800 caracteres' },
  { value: '1200', label: '1200 caracteres' },
  { value: '', label: 'Sin límite' },
];

function topicLabel(topic: string | null): string {
  const key = topic || '';
  const known: Record<string, string> = {
    presentacion: 'Presentación profesional',
    carta: 'Carta de presentación',
    experiencia: 'Experiencia relevante',
    motivacion: 'Motivación',
    disponibilidad: 'Disponibilidad',
    pretension_salarial: 'Pretensión salarial',
    conocimientos: 'Conocimientos técnicos',
    preguntas_frecuentes: 'Preguntas frecuentes',
  };
  return known[key] || key || 'Respuesta';
}

/** Copia texto al portapapeles con respaldo para navegadores antiguos. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* intentar respaldo */ }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/** Asistente de postulación: paquete de 8 respuestas editables, copiables y regenerables. */
export function AssistantPanel({ jobId, initialHistory }: AssistantPanelProps) {
  const { toast } = useToast();
  const [tone, setTone] = useState('profesional');
  const [maxChars, setMaxChars] = useState('500');
  const [extraInstructions, setExtraInstructions] = useState('');
  const [answers, setAnswers] = useState<EditableAnswer[]>([]);
  const [meta, setMeta] = useState<{ method: string; warning?: string; summary?: ApplicationPack['candidateSummary'] } | null>(null);
  const [generating, setGenerating] = useState(false);
  const [busyTopic, setBusyTopic] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryAnswer[]>(initialHistory || []);
  const [showHistory, setShowHistory] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [questions, setQuestions] = useState('');
  const [custom, setCustom] = useState<AnswersResponse | null>(null);
  const [asking, setAsking] = useState(false);
  const startedRef = useRef(false);

  const loadHistory = useCallback(async () => {
    try {
      const res = await api.getAssistantHistory(jobId);
      setHistory(res.answers || []);
    } catch { /* historial no crítico */ }
  }, [jobId]);

  const generateAll = useCallback(async (forceTone?: string, forceChars?: string) => {
    setGenerating(true);
    setError(null);
    try {
      const chars = forceChars !== undefined ? forceChars : maxChars;
      const pack = await api.generateApplicationPack(jobId, {
        tone: forceTone ?? tone,
        maxChars: chars === '' ? null : Number(chars),
        extraInstructions: extraInstructions.trim() || undefined,
      });
      setAnswers(pack.answers.map((a) => ({ ...a })));
      setMeta({ method: pack.method, warning: pack.warning, summary: pack.candidateSummary });
      await loadHistory();
    } catch (err) {
      setError(api.getErrorText(err, 'No se pudo generar el paquete de respuestas.'));
    } finally {
      setGenerating(false);
    }
  }, [jobId, tone, maxChars, extraInstructions, loadHistory]);

  // Generar automáticamente el paquete al abrir la pestaña (una sola vez)
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    generateAll('profesional', '500');
  }, [generateAll]);

  const answerQuestions = async (force: boolean) => {
    if (questions.split(/\r?\n/).filter(line => line.trim()).length > 20) {
      toast('Puedes enviar hasta 20 preguntas por vez.', 'error');
      return;
    }
    setAsking(true);
    try {
      setCustom(await api.generateAnswers({
        jobId, questions, tone, maxChars: Number(maxChars) || null, extraInstructions, force,
      }));
      await loadHistory();
    } catch (err) {
      toast(api.getErrorText(err, 'No se pudieron responder las preguntas.'), 'error');
    } finally {
      setAsking(false);
    }
  };

  const regenerateTopic = async (topic: string) => {
    setBusyTopic(topic);
    setError(null);
    try {
      const pack = await api.generateApplicationPack(jobId, {
        tone,
        maxChars: maxChars === '' ? null : Number(maxChars),
        topics: [topic],
        extraInstructions: extraInstructions.trim() || undefined,
      });
      const fresh = pack.answers[0];
      if (fresh) {
        setAnswers((prev) => prev.map((a) => (a.topic === topic ? { ...fresh } : a)));
        setMeta((prev) => ({ method: pack.method, warning: pack.warning, summary: pack.candidateSummary || prev?.summary }));
        toast('Respuesta regenerada.', 'success');
      }
      await loadHistory();
    } catch (err) {
      toast(api.getErrorText(err, 'No se pudo regenerar la respuesta.'), 'error');
    } finally {
      setBusyTopic(null);
    }
  };

  const handleCopy = async (text: string, key: string) => {
    const ok = await copyText(text);
    if (ok) {
      setCopied(key);
      window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 1800);
      toast('Copiado al portapapeles.', 'success');
    } else {
      toast('No se pudo copiar. Selecciona el texto y cópialo manualmente.', 'error');
    }
  };

  const copyAll = async () => {
    const text = answers.map((a) => `## ${a.label}\n${a.answer}`).join('\n\n');
    await handleCopy(text, '__all__');
  };

  const updateAnswer = (topic: string, value: string) => {
    setAnswers((prev) => prev.map((a) => (a.topic === topic ? {
      ...a,
      answer: value,
      charCount: value.length,
      edited: true,
      truncated: false,
    } : a)));
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-primary/20 bg-primary/[0.04] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-sm font-semibold"><Icon name="sparkles" className="h-4 w-4 text-primary" />Paquete de postulación</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Respuestas listas para copiar en el formulario: presentación, carta, experiencia, motivación, disponibilidad, pretensión salarial, conocimientos y preguntas frecuentes. Se basan solo en tu perfil y CV; si falta información, lo indican.
            </p>
          </div>
          <button type="button" className="btn-secondary px-2.5 py-1.5 text-xs" onClick={copyAll} disabled={answers.length === 0}>
            <Icon name="copy" className="h-3.5 w-3.5" />Copiar todo
          </button>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="label" htmlFor="as-tone">Tono</label>
            <select id="as-tone" className="input" value={tone} onChange={(e) => setTone(e.target.value)}>
              {TONES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="as-chars">Límite de caracteres</label>
            <select id="as-chars" className="input" value={maxChars} onChange={(e) => setMaxChars(e.target.value)}>
              {MAX_CHARS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="as-extra">Indicaciones adicionales (opcional)</label>
            <input id="as-extra" className="input" placeholder="Ej: destacar experiencia en atención de clientes" value={extraInstructions} onChange={(e) => setExtraInstructions(e.target.value)} maxLength={600} />
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={() => generateAll()} disabled={generating}>
            <Icon name="refresh" className={cx('h-3.5 w-3.5', generating && 'animate-spin')} />
            {generating ? 'Generando…' : answers.length ? 'Regenerar paquete con estas opciones' : 'Generar paquete'}
          </button>
          {meta && (
            <span className={cx('badge', meta.method === 'ai' ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300' : 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800/60 dark:bg-violet-950/40 dark:text-violet-300')}>
              {meta.method === 'ai' ? 'Generado con IA' : 'Generado localmente'}
            </span>
          )}
          {meta?.summary && (
            <span className="text-[11px] text-muted">
              {meta.summary.name ? `${meta.summary.name} · ` : ''}{meta.summary.matchedSkills.length} habilidad(es) en común{meta.summary.hasCv ? ' · CV leído' : ' · sin CV cargado'}
            </span>
          )}
        </div>
        {meta?.warning && (
          <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
            <Icon name="warning" className="mt-0.5 h-3.5 w-3.5 shrink-0" />{meta.warning}
          </p>
        )}
        {error && (
          <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
            <Icon name="warning" className="mt-0.5 h-3.5 w-3.5 shrink-0" />{error}
          </p>
        )}
      </div>

      <section className="card space-y-3 p-4">
        <label className="label" htmlFor="application-questions">Preguntas del formulario</label>
        <textarea id="application-questions" className="input min-h-28" maxLength={6000}
          placeholder="Pega una pregunta por línea (hasta 20). Se usarán el tono y el límite indicados arriba."
          value={questions} disabled={asking} onChange={e => { setQuestions(e.target.value); setCustom(null); }} />
        <button type="button" className="btn-primary px-3 py-2 text-xs" disabled={asking || !questions.trim()}
          onClick={() => answerQuestions(!!custom)}>
          {asking ? 'Preparando respuestas…' : custom ? 'Volver a responder' : 'Responder preguntas'}
        </button>
        {custom?.warning && <p className="text-xs text-muted">{custom.warning}</p>}
        {custom?.answers.map((item, i) => (
          <div key={i} className="space-y-2 border-t border-border pt-3">
            <p className="text-sm font-medium">{item.question}</p>
            <p className="whitespace-pre-wrap text-sm">{item.answer}</p>
            <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={() => handleCopy(item.answer, 'custom-' + i)}>
              {copied === 'custom-' + i ? 'Copiado' : 'Copiar respuesta'} · {item.charCount} caracteres
            </button>
          </div>
        ))}
      </section>

      {generating && answers.length === 0 && (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => <div key={i} className="card space-y-2 p-4"><div className="skeleton h-4 w-1/3" /><div className="skeleton h-20 w-full" /></div>)}
        </div>
      )}

      {answers.map((a) => {
        const overLimit = a.maxChars !== null && a.maxChars !== undefined && a.answer.length > a.maxChars;
        return (
          <div key={a.topic} className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-surface2/60 px-4 py-2.5">
              <div>
                <p className="text-sm font-semibold">{a.label}</p>
                <p className="text-[11px] text-muted">{a.question}</p>
              </div>
              <span className="badge border-border bg-surface text-muted">
                {a.method === 'ai' ? 'IA' : a.method === 'reused' ? 'Reutilizada' : 'Local'}
              </span>
            </div>
            <div className="p-3">
              <textarea
                className="input min-h-[110px] resize-y leading-relaxed"
                value={a.answer}
                onChange={(e) => updateAnswer(a.topic, e.target.value)}
                aria-label={`Respuesta: ${a.label}`}
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className={cx('text-[11px]', overLimit ? 'font-semibold text-red-600 dark:text-red-400' : 'text-muted')}>
                  {a.answer.length} caracteres{a.maxChars ? ` / ${a.maxChars}` : ''}
                </span>
                {a.truncated && !a.edited && <span className="badge border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">Recortada al límite</span>}
                {a.insufficient && <span className="badge border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">Falta información en tu perfil</span>}
                {a.edited && <span className="badge border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800/60 dark:bg-sky-950/40 dark:text-sky-300">Editada</span>}
                <span className="flex-1" />
                <button type="button" className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => regenerateTopic(a.topic)} disabled={busyTopic === a.topic || generating}>
                  <Icon name="refresh" className={cx('h-3.5 w-3.5', busyTopic === a.topic && 'animate-spin')} />
                  {busyTopic === a.topic ? 'Regenerando…' : 'Regenerar'}
                </button>
                <button type="button" className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => handleCopy(a.answer, a.topic)}>
                  <Icon name={copied === a.topic ? 'check' : 'copy'} className="h-3.5 w-3.5" />
                  {copied === a.topic ? '¡Copiado!' : 'Copiar'}
                </button>
              </div>
            </div>
          </div>
        );
      })}

      {!generating && answers.length === 0 && !error && (
        <div className="card-pad text-center text-sm text-muted">
          <Icon name="sparkles" className="mx-auto mb-2 h-8 w-8 text-muted/50" />
          Presiona «Generar paquete» para crear las respuestas de postulación.
        </div>
      )}

      <div className="card">
        <button type="button" onClick={() => setShowHistory((s) => !s)} className="flex w-full items-center justify-between px-4 py-3 text-sm font-semibold" aria-expanded={showHistory}>
          <span className="flex items-center gap-2"><Icon name="clock" className="h-4 w-4 text-muted" />Historial de respuestas de esta oferta ({history.length})</span>
          <Icon name="chevronDown" className={cx('h-4 w-4 text-muted transition-transform', showHistory && 'rotate-180')} />
        </button>
        {showHistory && (
          <div className="max-h-96 space-y-2 overflow-y-auto border-t border-border/70 p-3">
            {history.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted">Aún no hay respuestas guardadas para esta oferta.</p>
            ) : history.map((h) => (
              <div key={h.id} className="rounded-lg border border-border bg-surface2/50 p-3">
                <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                  <span className="badge border-border bg-surface font-semibold text-fg">{topicLabel(h.topic)}</span>
                  <span>{formatDateTime(h.created_at)}</span>
                  {h.method && <span>· {h.method === 'ai' ? 'IA' : h.method === 'reused' ? 'Reutilizada' : 'Local'}</span>}
                  {h.tone && <span>· Tono {h.tone}</span>}
                  <span className="flex-1" />
                  <button type="button" className="btn-ghost px-2 py-1 text-[11px]" onClick={() => handleCopy(h.answer, `hist-${h.id}`)}>
                    <Icon name={copied === `hist-${h.id}` ? 'check' : 'copy'} className="h-3.5 w-3.5" />{copied === `hist-${h.id}` ? '¡Copiado!' : 'Copiar'}
                  </button>
                </div>
                <p className="whitespace-pre-wrap text-xs leading-relaxed text-fg/90">{h.answer}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {meta?.summary && meta.summary.missingSkills.length > 0 && (
        <p className="text-[11px] leading-relaxed text-muted">
          <span className="font-semibold">Habilidades que la oferta pide y no aparecen en tu perfil/CV:</span>{' '}
          {meta.summary.missingSkills.join(', ')}. No las inventamos en las respuestas; agrégalas a tu perfil solo si realmente las tienes.
        </p>
      )}
      <p className="text-[11px] text-muted">Revisa siempre la oferta original antes de postular. Ajusta las respuestas editables según tu experiencia real.</p>
    </div>
  );
}
