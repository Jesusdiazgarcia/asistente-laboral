import { useState } from 'react';
import type { Job } from '../types';

interface JobItemProps {
  job: Job;
  onUpdateStatus: (id: number, status: string) => void;
  onAskAssistant: (job: Job) => void;
  assistantLoadingId: number | null;
}

/**
 * Componente que representa un único trabajo en la lista.
 * Muestra el diseño mejorado visualmente con estado y tags.
 */
export default function JobItem({ job, onUpdateStatus, onAskAssistant, assistantLoadingId }: JobItemProps) {
  const [showSummary, setShowSummary] = useState(false);
  const getPlatformStyle = (platform: string) => {
    switch (platform.toLowerCase()) {
      case 'indeed':
        return 'bg-indigo-100 text-indigo-700 border-indigo-200';
      case 'computrabajo':
        return 'bg-green-100 text-green-700 border-green-200';
      case 'trabajando':
      default:
        return 'bg-purple-100 text-purple-700 border-purple-200';
    }
  };

  const getStatusStyle = (status: string) => {
    switch (status.toLowerCase()) {
      case 'pendiente':
        return 'bg-yellow-100 text-yellow-800 border-yellow-200';
      case 'postulado':
        return 'bg-emerald-100 text-emerald-800 border-emerald-200';
      case 'descartado':
        return 'bg-red-100 text-red-800 border-red-200';
      default:
        return 'bg-gray-100 text-gray-500 border-gray-200';
    }
  };

  return (
    <div className="group relative bg-white border border-gray-200 rounded-xl p-5 hover:shadow-lg transition-all duration-300 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 overflow-hidden">
      {/* Decorative side bar based on status */}
      <div className={`absolute left-0 top-0 bottom-0 w-1 ${
        job.status.toLowerCase() === 'pendiente' ? 'bg-yellow-400' :
        job.status.toLowerCase() === 'postulado' ? 'bg-emerald-500' : 'bg-gray-300'
      }`}></div>

      <div className="flex-1 min-w-0 space-y-3 pl-2">
        <div className="flex items-center gap-3 flex-wrap">
          <span className={`shrink-0 px-3 py-1 text-xs font-bold rounded-full border ${getPlatformStyle(job.platform)} shadow-sm flex items-center`}>
            🤖 {job.platform}
          </span>
          <span className={`shrink-0 px-3 py-1 text-xs font-semibold rounded-full border ${getStatusStyle(job.status)} shadow-sm`}>
            {job.status}
          </span>
        </div>
        
        <h3 className="text-lg font-bold text-gray-900 group-hover:text-blue-600 transition-colors line-clamp-2">
          {job.title}
        </h3>
        
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-gray-600">
          <span className="flex items-center">
            <svg className="w-4 h-4 mr-1.5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" /></svg>
            <span className="font-medium">{job.company || 'Empresa no especificada'}</span>
          </span>
          <span className="flex items-center">
            <svg className="w-4 h-4 mr-1.5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
            {job.location || 'Ubicación no especificada'}
          </span>
        </div>
        
        <a href={job.url} target="_blank" rel="noreferrer" className="inline-block text-xs text-blue-500 hover:text-blue-700 truncate max-w-full bg-blue-50 px-2 py-1 rounded">
          {job.url}
        </a>

        {job.summary && (
          <div className="pt-1">
            <button
              onClick={() => setShowSummary(!showSummary)}
              className="text-xs font-semibold text-blue-500 hover:text-blue-700 transition-colors"
            >
              {showSummary ? '▲ Ocultar resumen' : '▼ Ver resumen'}
            </button>
            {showSummary && (
              <p className="mt-1 text-sm text-gray-600 whitespace-pre-wrap leading-relaxed max-h-48 overflow-y-auto">
                {job.summary}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="flex sm:flex-col items-center sm:items-end gap-3 shrink-0 pt-1 justify-center">
        <a
          href={job.url}
          target="_blank"
          rel="noreferrer"
          className="text-sm bg-blue-50 text-blue-600 hover:bg-blue-100 hover:text-blue-800 font-medium whitespace-nowrap px-4 py-2 rounded-lg transition-colors border border-blue-200"
        >
          Ver oferta →
        </a>
        <button
          onClick={() => onAskAssistant(job)}
          disabled={assistantLoadingId === job.id}
          className="text-sm bg-violet-50 text-violet-600 hover:bg-violet-100 hover:text-violet-800 font-medium whitespace-nowrap px-4 py-2 rounded-lg transition-colors border border-violet-200 disabled:opacity-60 disabled:cursor-wait w-full text-center"
        >
          {assistantLoadingId === job.id ? 'Generando preguntas...' : '✍️ Asistente'}
        </button>
        
        {job.status === 'Pendiente' && (
          <div className="flex sm:flex-col gap-2 w-full">
            <button
              onClick={() => onUpdateStatus(job.id, 'Postulado')}
              className="text-sm bg-emerald-50 text-emerald-600 hover:bg-emerald-100 hover:text-emerald-800 font-medium whitespace-nowrap px-4 py-2 rounded-lg transition-colors border border-emerald-200 flex-1 text-center"
            >
              ✔ Postular
            </button>
            <button
              onClick={() => onUpdateStatus(job.id, 'Descartado')}
              className="text-sm bg-red-50 text-red-600 hover:bg-red-100 hover:text-red-800 font-medium whitespace-nowrap px-4 py-2 rounded-lg transition-colors border border-red-200 flex-1 text-center"
            >
              ✕ Descartar
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
