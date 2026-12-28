import type { Job } from '../types';
import JobItem from './JobItem';

interface JobListProps {
  jobs: Job[];
  totalJobs: number;
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  onUpdateStatus: (id: number, status: string) => void;
  onAskAssistant: (job: Job) => void;
  assistantLoadingId: number | null;
}

/**
 * Componente que muestra la lista completa de ofertas de empleo.
 * Incluye la paginación y renderiza una colección de JobItem.
 */
export default function JobList({
  jobs,
  totalJobs,
  currentPage,
  totalPages,
  onPageChange,
  onUpdateStatus,
  onAskAssistant,
  assistantLoadingId
}: JobListProps) {
  return (
    <div className="bg-gray-50 border border-gray-200 shadow-sm rounded-xl p-4 sm:p-6 mt-8">
      <div className="flex items-center justify-between mb-6 pb-4 border-b border-gray-200">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Bandeja de Ofertas</h2>
          <p className="text-sm text-gray-500 mt-1">Revisa y gestiona tus postulaciones</p>
        </div>
        <div className="bg-white px-4 py-2 rounded-lg shadow-sm border border-gray-200 text-center">
          <span className="block text-2xl font-bold text-indigo-600">{totalJobs}</span>
          <span className="text-xs text-gray-500 uppercase font-semibold tracking-wider">Ofertas</span>
        </div>
      </div>
      
      <div className="space-y-4">
        {jobs.length > 0 ? (
          jobs.map((job) => (
            <JobItem
              key={job.id}
              job={job}
              onUpdateStatus={onUpdateStatus}
              onAskAssistant={onAskAssistant}
              assistantLoadingId={assistantLoadingId}
            />
          ))
        ) : (
          <div className="py-20 text-center bg-white rounded-xl border border-dashed border-gray-300 flex flex-col items-center justify-center">
            <svg className="w-16 h-16 text-gray-300 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
            </svg>
            <p className="text-lg font-medium text-gray-900">No hay ofertas todavía</p>
            <p className="text-sm text-gray-500 mt-1 max-w-sm">
              ¡Inicia un scraper desde los controles de arriba para comenzar a recibir oportunidades!
            </p>
          </div>
        )}
      </div>

      {/* Paginación */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between mt-8 pt-6 border-t border-gray-200">
          <p className="text-sm text-gray-600 font-medium">
            Página <span className="font-bold text-gray-900">{currentPage}</span> de <span className="font-bold text-gray-900">{totalPages}</span>
          </p>
          <div className="flex space-x-2">
            <button
              onClick={() => onPageChange(Math.max(1, currentPage - 1))}
              disabled={currentPage === 1}
              className="px-4 py-2 text-sm font-semibold text-gray-700 bg-white border border-gray-300 rounded-lg shadow-sm hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              ← Anterior
            </button>
            <button
              onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
              disabled={currentPage === totalPages}
              className="px-4 py-2 text-sm font-semibold text-gray-700 bg-white border border-gray-300 rounded-lg shadow-sm hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              Siguiente →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
