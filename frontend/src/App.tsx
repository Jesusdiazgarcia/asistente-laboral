import { useEffect, useRef, useState } from 'react';
import * as api from './services/api';
import type { Job, GeminiQuotaInfo, AIInfo } from './types';

import ProfileForm from './components/ProfileForm';
import SearchSettings from './components/SearchSettings';
import ApplicationAssistant from './components/ApplicationAssistant';
import BotControls from './components/BotControls';
import BotStatusPanel from './components/BotStatusPanel';
import JobList from './components/JobList';

import { useProfile } from './hooks/useProfile';
import { useJobs } from './hooks/useJobs';
import { useBots } from './hooks/useBots';

import './App.css';

/**
 * Componente principal de la aplicación.
 * Orquesta la renderización del Layout y gestiona el estado a nivel superior
 * delegando la lógica a Custom Hooks y la UI a Componentes Específicos.
 */
export default function App() {
  const { profile, setProfile, status: profileStatus, uploading, saveProfile, handleFileUpload } = useProfile();
  const { botStatus, startAllBots, startSingleBot } = useBots();
  const { jobs, currentPage, totalPages, totalJobs, statusMsg, setCurrentPage, updateStatus } = useJobs();
  const [aiInfo, setAiInfo] = useState<AIInfo | null>(null);
  const [aiQuota, setAiQuota] = useState<GeminiQuotaInfo | null>(null);
  const [assistantPrefill, setAssistantPrefill] = useState<{ questions?: string; jobContext?: string } | null>(null);
  const [assistantPrefillError, setAssistantPrefillError] = useState<string>('');
  const [assistantLoadingId, setAssistantLoadingId] = useState<number | null>(null);
  const assistantRequestSeq = useRef(0);

  // Consulta el proveedor de IA activo y el estado de la cuota de Gemini.
  // Se refresca cada 60s para detectar el reinicio de cuota (medianoche PT) sin recargar.
  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      api.getHealth()
        .then((h) => {
          if (cancelled) return;
          setAiInfo(h.ai || (h.geminiConfigured !== undefined
            ? { provider: 'gemini', model: 'Gemini', baseUrl: '', ready: h.geminiConfigured }
            : null));
          setAiQuota(h.aiQuota || null);
        })
        .catch(() => {
          if (cancelled) return;
          setAiInfo(null);
          setAiQuota(null);
        });
    };
    refresh();
    const interval = setInterval(refresh, 60_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  /**
   * Genera las preguntas de postulación para una oferta y precarga el asistente.
   * @param {Job} job Oferta seleccionada desde la bandeja.
   */
  const handleAskAssistant = async (job: Job) => {
    // Contador de secuencia: evita que una respuesta tardía de una oferta anterior
    // pise la precarga de la oferta más reciente que el usuario eligió.
    const seq = ++assistantRequestSeq.current;
    setAssistantLoadingId(job.id);
    try {
      const res = await api.getOfferQuestions({
        title: job.title,
        company: job.company,
        summary: job.summary || '',
        location: job.location,
      });
      if (seq !== assistantRequestSeq.current) return;
      setAssistantPrefill({ questions: res.questions, jobContext: job.summary || '' });
      setAssistantPrefillError('');
    } catch (err: any) {
      console.error('Error generando preguntas:', err);
      if (seq !== assistantRequestSeq.current) return;
      // Si falla la generación, precargar solo el contexto (no tocar lo escrito a mano)
      setAssistantPrefill({ jobContext: job.summary || '' });
      setAssistantPrefillError(err?.response?.data?.error || 'No se pudieron generar las preguntas automáticamente. Escríbelas manualmente.');
    } finally {
      if (seq === assistantRequestSeq.current) {
        setAssistantLoadingId(null);
        // Llevar al usuario hasta el asistente
        setTimeout(() => {
          document.getElementById('assistant-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);
      }
    }
  };

  return (
    <div className="min-h-screen bg-gray-100 py-8 px-4 sm:px-6 lg:px-8 font-sans selection:bg-indigo-100 selection:text-indigo-900">
      <div className="max-w-5xl mx-auto space-y-8">
        
        {/* Header de la Aplicación */}
        <header className="mb-10 text-center sm:text-left flex flex-col sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-4xl font-extrabold text-gray-900 tracking-tight">
              Job <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-indigo-600">Scraper & Reviewer</span>
            </h1>
            <p className="mt-2 text-base text-gray-600 max-w-2xl">
              Configura tu perfil, extrae ofertas en tiempo real y decide a cuáles postular con ayuda de Inteligencia Artificial.
            </p>
            <p className="mt-1 text-xs text-gray-400 font-medium">
              Las ofertas descartadas se eliminarán automáticamente de la base de datos después de 1 hora.
            </p>
            {aiInfo && (
              <span
                title={aiInfo.baseUrl ? `Proveedor: ${aiInfo.baseUrl}` : undefined}
                className={"inline-block mt-2 text-xs font-semibold px-2.5 py-1 rounded-full border " + (aiInfo.ready
                  ? (aiInfo.provider === 'gemini' ? 'bg-indigo-50 text-indigo-700 border-indigo-200' : 'bg-green-50 text-green-700 border-green-200')
                  : 'bg-red-50 text-red-700 border-red-200')}
              >
                {aiInfo.ready ? '⚡' : '⚠️'} IA activa: {aiInfo.provider === 'gemini' ? 'Gemini' : aiInfo.model}
                {aiInfo.provider === 'gemini' && aiInfo.ready ? ' (cuota diaria por modelo)' : ''}
              </span>
            )}
          </div>
        </header>

        {/* Advertencia si la IA no está configurada */}
        {aiInfo && !aiInfo.ready && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 px-4 py-3 flex items-start gap-3">
            <span className="text-xl">⚠️</span>
            <div>
              <p className="text-sm font-semibold text-amber-800">IA no configurada: filtro y asistente desactivados</p>
              <p className="text-sm text-amber-700 mt-0.5">
                {aiInfo.provider === 'gemini' ? (
                  <>Falta configurar <code className="font-mono bg-amber-100 px-1 rounded">GEMINI_API_KEY</code> en{' '}
                  <code className="font-mono bg-amber-100 px-1 rounded">backend/.env</code>, o cambia{' '}
                  <code className="font-mono bg-amber-100 px-1 rounded">AI_PROVIDER=openai</code> para usar un
                  proveedor gratuito (Groq: 1.000 peticiones/día sin tarjeta, u Ollama local sin límites).</>
                ) : (
                  <>Falta configurar <code className="font-mono bg-amber-100 px-1 rounded">AI_BASE_URL</code>,{' '}
                  <code className="font-mono bg-amber-100 px-1 rounded">AI_API_KEY</code> y{' '}
                  <code className="font-mono bg-amber-100 px-1 rounded">AI_MODEL</code> en{' '}
                  <code className="font-mono bg-amber-100 px-1 rounded">backend/.env</code> (ej. Groq:{' '}
                  <code className="font-mono bg-amber-100 px-1 rounded">https://api.groq.com/openai/v1</code>).</>
                )}
              </p>
            </div>
          </div>
        )}

        {/* Advertencia si la cuota diaria de Gemini está agotada (solo aplica con Gemini) */}
        {aiInfo?.provider === 'gemini' && aiInfo.ready && aiQuota?.exhausted && (
          <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 flex items-start gap-3">
            <span className="text-xl">⛔</span>
            <div>
              <p className="text-sm font-semibold text-red-800">Cuota diaria de Gemini agotada</p>
              <p className="text-sm text-red-700 mt-0.5">
                El filtro IA guardará las ofertas nuevas sin filtrar y el asistente de postulación quedará
                pausado hasta la medianoche (hora del Pacífico). Puedes solicitar más cuota gratis en{' '}
                <a className="underline" href="https://aistudio.google.com" target="_blank" rel="noreferrer">AI Studio</a>{' '}
                o configurar modelos adicionales en <code className="font-mono bg-red-100 px-1 rounded">backend/.env</code>.
              </p>
            </div>
          </div>
        )}

        {/* Advertencia si queda poca cuota diaria (solo aplica con Gemini) */}
        {aiInfo?.provider === 'gemini' && aiInfo.ready && aiQuota && !aiQuota.exhausted && aiQuota.totalLimit > 0 && aiQuota.totalUsed >= aiQuota.totalLimit * 0.8 && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 px-4 py-3 flex items-start gap-3">
            <span className="text-xl">⚠️</span>
            <div>
              <p className="text-sm font-semibold text-amber-800">
                Queda poca cuota de IA hoy: {aiQuota.totalLimit - aiQuota.totalUsed} de {aiQuota.totalLimit} llamadas
              </p>
              <p className="text-sm text-amber-700 mt-0.5">
                El filtro automático de los bots tiene un tope propio ({aiQuota.filterCalls}/{aiQuota.filterLimit}); al
                alcanzarlo, las ofertas se guardan sin filtrar para reservar cuota para el asistente.
              </p>
            </div>
          </div>
        )}

        {/* Sección del Perfil */}
        <ProfileForm 
          profile={profile} 
          setProfile={setProfile} 
          onSave={saveProfile} 
          status={profileStatus} 
          uploading={uploading} 
          onFileUpload={handleFileUpload} 
        />

        {/* Sección de Configuración de Búsqueda */}
        <SearchSettings 
          profile={profile} 
          setProfile={setProfile} 
          onSave={saveProfile} 
          status={profileStatus} 
        />

        {/* Asistente de IA para responder preguntas de postulación */}
        <div id="assistant-section">
          <ApplicationAssistant profile={profile} prefill={assistantPrefill} prefillError={assistantPrefillError} />
        </div>

        {/* Controles de Bots */}
        <div>
          <BotControls 
            onStartAll={startAllBots} 
            onStartSingle={startSingleBot} 
          />
          {botStatus && (
            <div className="mt-4 p-4 rounded-lg bg-blue-50 border border-blue-100 flex items-start">
              <span className="text-xl mr-3">ℹ️</span>
              <p className="text-sm text-blue-800 font-medium">{botStatus}</p>
            </div>
          )}
        </div>

        {/* Monitor de estado de bots en tiempo real */}
        <BotStatusPanel />

        {/* Notificaciones globales de Jobs */}
        {statusMsg && (
          <div className="fixed bottom-4 right-4 bg-gray-900 text-white px-6 py-3 rounded-xl shadow-2xl flex items-center gap-3 animate-bounce z-50">
            <span>✨</span>
            <span className="text-sm font-medium">{statusMsg}</span>
          </div>
        )}

        {/* Lista de Trabajos (Bandeja) */}
        <JobList 
          jobs={jobs} 
          totalJobs={totalJobs} 
          currentPage={currentPage} 
          totalPages={totalPages} 
          onPageChange={setCurrentPage} 
          onUpdateStatus={updateStatus} 
          onAskAssistant={handleAskAssistant} 
          assistantLoadingId={assistantLoadingId} 
        />
        
        {/* Footer simple */}
        <footer className="mt-16 pt-8 border-t border-gray-200 text-center text-sm text-gray-500">
          <p>© {new Date().getFullYear()} Job Scraper & Reviewer. Todos los derechos reservados.</p>
        </footer>

      </div>
    </div>
  );
}
