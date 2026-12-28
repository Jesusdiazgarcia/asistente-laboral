import { useState, useEffect } from 'react';
import axios from 'axios';

const API_URL = 'http://localhost:3000/api';

/** Estado posible de un bot */
type BotState = 'idle' | 'running' | 'done' | 'error';

/** Fila de estado de un bot proveniente de la API */
interface BotStatusRow {
  platform: string;
  status: BotState;
  keyword: string | null;
  jobs_found: number;
  last_error: string | null;
  started_at: string | null;
  finished_at: string | null;
  updated_at: string;
}

/**
 * Retorna estilos visuales (color, icono, texto) según el estado del bot.
 */
function getStatusStyle(status: BotState) {
  switch (status) {
    case 'running':
      return {
        dot: 'bg-blue-500 animate-pulse',
        badge: 'bg-blue-100 text-blue-800 border-blue-200',
        label: 'Ejecutándose',
        icon: '⚙️',
      };
    case 'done':
      return {
        dot: 'bg-emerald-500',
        badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
        label: 'Completado',
        icon: '✅',
      };
    case 'error':
      return {
        dot: 'bg-red-500',
        badge: 'bg-red-100 text-red-800 border-red-200',
        label: 'Error',
        icon: '❌',
      };
    case 'idle':
    default:
      return {
        dot: 'bg-gray-400',
        badge: 'bg-gray-100 text-gray-600 border-gray-200',
        label: 'Inactivo',
        icon: '💤',
      };
  }
}

/**
 * Formatea una fecha ISO en hora relativa legible (ej. "hace 2 min").
 */
function timeAgo(isoDate: string | null): string {
  if (!isoDate) return '—';
  const diff = Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000);
  if (diff < 60) return `hace ${diff}s`;
  if (diff < 3600) return `hace ${Math.floor(diff / 60)}min`;
  return `hace ${Math.floor(diff / 3600)}h`;
}

/**
 * Panel de monitoreo en tiempo real del estado de los bots.
 * Consulta el endpoint /api/bot-status cada 5 segundos.
 */
export default function BotStatusPanel() {
  const [statuses, setStatuses] = useState<BotStatusRow[]>([]);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const fetchStatuses = async () => {
    try {
      const res = await axios.get(`${API_URL}/bot-status`);
      setStatuses(res.data);
      setLastUpdated(new Date());
    } catch {
      // Ignorar errores silenciosamente (el backend puede no estar listo)
    }
  };

  useEffect(() => {
    fetchStatuses();
    const interval = setInterval(fetchStatuses, 5000);
    return () => clearInterval(interval);
  }, []);

  // Si no hay datos todavía, mostrar indicadores vacíos para las 3 plataformas
  const platforms = ['Computrabajo', 'Indeed', 'Trabajando'];
  const displayStatuses: BotStatusRow[] = platforms.map((p) => {
    return (
      statuses.find((s) => s.platform.toLowerCase() === p.toLowerCase()) ?? {
        platform: p,
        status: 'idle',
        keyword: null,
        jobs_found: 0,
        last_error: null,
        started_at: null,
        finished_at: null,
        updated_at: new Date().toISOString(),
      }
    );
  });

  const anyRunning = displayStatuses.some((s) => s.status === 'running');

  return (
    <div className="bg-white border border-gray-200 shadow-sm rounded-xl p-6">
      {/* Header */}
      <div className="flex items-center justify-between mb-5">
        <div className="flex items-center gap-3">
          <h2 className="text-xl font-bold text-gray-900">Monitor de Bots</h2>
          {anyRunning && (
            <span className="flex items-center gap-1.5 text-xs font-semibold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-full border border-blue-200">
              <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-ping inline-block"></span>
              En ejecución
            </span>
          )}
        </div>
        <span className="text-xs text-gray-400">
          {lastUpdated ? `Actualizado ${timeAgo(lastUpdated.toISOString())}` : 'Esperando datos...'}
        </span>
      </div>

      {/* Tarjetas de estado */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {displayStatuses.map((bot) => {
          const style = getStatusStyle(bot.status);
          return (
            <div
              key={bot.platform}
              className={`relative rounded-xl border p-4 transition-all duration-300 ${
                bot.status === 'running'
                  ? 'border-blue-300 bg-blue-50/60 shadow-md'
                  : bot.status === 'error'
                  ? 'border-red-200 bg-red-50/40'
                  : bot.status === 'done'
                  ? 'border-emerald-200 bg-emerald-50/40'
                  : 'border-gray-200 bg-gray-50/60'
              }`}
            >
              {/* Indicador pulsante */}
              <span className={`absolute top-3.5 right-3.5 w-2.5 h-2.5 rounded-full ${style.dot}`}></span>

              {/* Nombre de plataforma */}
              <p className="text-sm font-bold text-gray-800 mb-2">{bot.platform}</p>

              {/* Badge de estado */}
              <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full border ${style.badge}`}>
                {style.icon} {style.label}
              </span>

              {/* Detalles */}
              <div className="mt-3 space-y-1 text-xs text-gray-500">
                {bot.keyword && (
                  <p>
                    <span className="font-medium text-gray-600">Keywords:</span>{' '}
                    <span className="truncate">{bot.keyword}</span>
                  </p>
                )}
                {bot.started_at && (
                  <p>
                    <span className="font-medium text-gray-600">Iniciado:</span>{' '}
                    {timeAgo(bot.started_at)}
                  </p>
                )}
                {bot.status === 'done' && bot.finished_at && (
                  <p>
                    <span className="font-medium text-gray-600">Finalizado:</span>{' '}
                    {timeAgo(bot.finished_at)}
                  </p>
                )}
                {bot.status === 'error' && bot.last_error && (
                  <p className="text-red-600 font-medium line-clamp-2" title={bot.last_error}>
                    ⚠ {bot.last_error}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
