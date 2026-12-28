interface BotControlsProps {
  onStartAll: () => void;
  onStartSingle: (platform: string) => void;
}

/**
 * Componente que muestra los controles para iniciar los bots de scraping.
 */
export default function BotControls({ onStartAll, onStartSingle }: BotControlsProps) {
  return (
    <div className="bg-white shadow rounded-lg p-6 transition-all hover:shadow-md">
      <h2 className="text-xl font-medium text-gray-900 mb-4">Recolectar Ofertas</h2>
      <div className="flex flex-wrap gap-4">
        <button
          onClick={onStartAll}
          className="bg-gray-800 border border-transparent rounded-md shadow-sm py-2 px-4 inline-flex justify-center items-center text-sm font-medium text-white hover:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-gray-500 transition-all hover:scale-105"
        >
          <span className="mr-2">🚀</span> Iniciar los 3 al mismo tiempo
        </button>
        <button
          onClick={() => onStartSingle('computrabajo')}
          className="bg-green-600 border border-transparent rounded-md shadow-sm py-2 px-4 inline-flex justify-center text-sm font-medium text-white hover:bg-green-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-green-500 transition-all hover:scale-105"
        >
          Computrabajo
        </button>
        <button
          onClick={() => onStartSingle('indeed')}
          className="bg-indigo-600 border border-transparent rounded-md shadow-sm py-2 px-4 inline-flex justify-center text-sm font-medium text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 transition-all hover:scale-105"
        >
          Indeed
        </button>
        <button
          onClick={() => onStartSingle('trabajando')}
          className="bg-purple-600 border border-transparent rounded-md shadow-sm py-2 px-4 inline-flex justify-center text-sm font-medium text-white hover:bg-purple-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-purple-500 transition-all hover:scale-105"
        >
          Trabajando
        </button>
      </div>
    </div>
  );
}
