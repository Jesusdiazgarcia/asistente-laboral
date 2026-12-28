import { useState, useEffect } from 'react';
import type { ApplicationAnswer, Profile } from '../types';
import { generateApplicationAnswers } from '../services/api';

interface ApplicationAssistantProps {
  profile: Profile;
  /**
   * Precarga opcional desde una oferta seleccionada (preguntas + contexto).
   * Cuando cambia, el asistente rellena los campos automáticamente.
   */
  prefill?: { questions?: string; jobContext?: string } | null;
  /** Mensaje de error opcional cuando falló la generación automática de preguntas. */
  prefillError?: string;
}

/**
 * Asistente de IA para responder las preguntas de un formulario de postulación.
 * Usa el perfil del usuario (y el contexto de la oferta) para generar respuestas
 * personalizadas con Gemini.
 */
export default function ApplicationAssistant({ profile, prefill, prefillError }: ApplicationAssistantProps) {
  const [questions, setQuestions] = useState('');
  const [jobContext, setJobContext] = useState('');
  const [extraInstructions, setExtraInstructions] = useState('');
  const [answers, setAnswers] = useState<ApplicationAnswer[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  // Cuando el usuario elige una oferta desde la bandeja, precargar preguntas y contexto
  useEffect(() => {
    if (!prefill) return;
    if (prefill.questions !== undefined) {
      setQuestions(prefill.questions);
    }
    if (prefill.jobContext !== undefined) {
      setJobContext(prefill.jobContext);
    }
    setAnswers(null);
    setError(prefillError || '');
  }, [prefill, prefillError]);

  /**
   * Llama a la API para generar las respuestas con la IA.
   */
  const handleGenerate = async () => {
    if (!questions.trim()) {
      setError('Escribe al menos una pregunta del formulario de postulación.');
      return;
    }

    setLoading(true);
    setError('');
    setAnswers(null);
    try {
      const res = await generateApplicationAnswers({
        questions,
        jobContext,
        extraInstructions,
        profile,
      });
      setAnswers(res.answers);
    } catch (err: any) {
      setError(err?.response?.data?.error || err?.message || 'Error al generar las respuestas.');
    } finally {
      setLoading(false);
    }
  };

  /**
   * Copia un texto al portapapeles y muestra feedback visual.
   */
  const copyText = async (text: string, index: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIndex(index);
      setTimeout(() => setCopiedIndex(null), 2000);
    } catch {
      setError('No se pudo copiar el texto.');
    }
  };

  const copyAll = async () => {
    if (!answers) return;
    const allText = answers
      .map((a, i) => (a.question ? `${i + 1}. ${a.question}\n${a.answer}` : a.answer))
      .join('\n\n');
    await copyText(allText, -1);
  };

  const inputClass =
    'mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 focus:outline-none focus:ring-blue-500 focus:border-blue-500 sm:text-sm';
  const labelClass = 'block text-sm font-medium text-gray-700';

  return (
    <div className="bg-white shadow rounded-lg p-6 transition-all hover:shadow-md">
      <div className="flex items-start justify-between gap-4 mb-2">
        <div>
          <h2 className="text-xl font-medium text-gray-900">🤖 Asistente de Postulación con IA</h2>
          <p className="mt-1 text-sm text-gray-600 max-w-2xl">
            Pega las preguntas del formulario de la oferta y la IA redactará respuestas
            personalizadas basadas en tu perfil y en tu currículum (PDF). Recuerda guardar tu perfil antes de usarlo.
          </p>
          {profile.cvPath ? (
            <p className="mt-1 text-xs text-emerald-600 font-medium">
              📄 La IA leerá tu CV:{' '}
              <span className="font-mono bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                {profile.cvPath.split(/[\\/]/).pop()}
              </span>
            </p>
          ) : (
            <p className="mt-1 text-xs text-amber-600 font-medium">
              💡 Sube tu CV en "Tu Perfil" para que las respuestas se basen en tu experiencia real.
            </p>
          )}
        </div>
        <span className="hidden sm:inline-flex items-center px-3 py-1 text-xs font-bold rounded-full border bg-violet-50 text-violet-700 border-violet-200 shadow-sm">
          ✨ Gemini
        </span>
      </div>

      <div className="grid grid-cols-1 gap-y-6 gap-x-4 sm:grid-cols-2 mt-4">
        <div className="sm:col-span-2">
          <label className={labelClass}>Preguntas del formulario *</label>
          <textarea
            rows={5}
            value={questions}
            onChange={(e) => setQuestions(e.target.value)}
            placeholder={'Pega aquí las preguntas de la postulación (una por línea o como aparezcan):\n1. ¿Cuál es tu experiencia laboral?\n2. ¿Por qué quieres trabajar con nosotros?\n3. ¿Cuál es tu pretensión salarial?'}
            className={`${inputClass} resize-y`}
          />
        </div>
        <div>
          <label className={labelClass}>Contexto de la oferta (opcional)</label>
          <textarea
            rows={4}
            value={jobContext}
            onChange={(e) => setJobContext(e.target.value)}
            placeholder={'Pega la descripción de la oferta para que las respuestas se adapten a ella...'}
            className={`${inputClass} resize-y`}
          />
        </div>
        <div>
          <label className={labelClass}>Instrucciones adicionales (opcional)</label>
          <textarea
            rows={4}
            value={extraInstructions}
            onChange={(e) => setExtraInstructions(e.target.value)}
            placeholder={'Ej: "Menciona que estoy disponible para empezar de inmediato"...'}
            className={`${inputClass} resize-y`}
          />
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-4">
        <button
          onClick={handleGenerate}
          disabled={loading}
          className="inline-flex items-center gap-2 bg-violet-600 border border-transparent rounded-md shadow-sm py-2 px-4 text-sm font-medium text-white hover:bg-violet-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-violet-500 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {loading ? (
            <>
              <svg className="animate-spin h-4 w-4 text-white" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              Generando respuestas...
            </>
          ) : (
            <>✨ Generar respuestas</>
          )}
        </button>
        {answers && answers.length > 0 && (
          <button
            onClick={copyAll}
            className="inline-flex items-center gap-2 bg-gray-100 border border-gray-300 rounded-md shadow-sm py-2 px-4 text-sm font-medium text-gray-700 hover:bg-gray-200 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-gray-400 transition-colors"
          >
            {copiedIndex === -1 ? '✓ ¡Copiado!' : '📋 Copiar todo'}
          </button>
        )}
      </div>

      {error && (
        <div className="mt-4 rounded-lg bg-red-50 border border-red-200 px-4 py-3">
          <p className="text-sm text-red-700 font-medium">{error}</p>
          {error.includes('GEMINI_API_KEY') && (
            <p className="mt-1 text-xs text-red-500">
              Edita el archivo <code className="font-mono bg-red-100 px-1 rounded">backend/.env</code> y coloca tu
              API Key de Google AI Studio.
            </p>
          )}
        </div>
      )}

      {answers && answers.length > 0 && (
        <div className="mt-6 space-y-4">
          <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">
            Respuestas sugeridas ({answers.length})
          </h3>
          {answers.map((a, i) => (
            <div
              key={i}
              className="group rounded-lg border border-gray-200 bg-gray-50 p-4 hover:border-violet-300 hover:bg-violet-50/40 transition-colors"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="shrink-0 flex items-center justify-center w-6 h-6 rounded-full bg-violet-100 text-violet-700 text-xs font-bold">
                    {i + 1}
                  </span>
                  {a.question && (
                    <p className="text-sm font-semibold text-gray-800">{a.question}</p>
                  )}
                </div>
                <button
                  onClick={() => copyText(a.answer, i)}
                  className="shrink-0 text-xs bg-white text-gray-600 hover:text-violet-700 hover:border-violet-300 font-medium px-3 py-1.5 rounded-md border border-gray-300 transition-colors"
                >
                  {copiedIndex === i ? '✓ Copiado' : '📋 Copiar'}
                </button>
              </div>
              <p className="mt-2 pl-8 text-sm text-gray-700 whitespace-pre-wrap leading-relaxed">{a.answer}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
