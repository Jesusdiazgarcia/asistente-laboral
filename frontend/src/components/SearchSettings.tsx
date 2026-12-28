import type { Profile } from '../types';

interface SearchSettingsProps {
  profile: Profile;
  setProfile: React.Dispatch<React.SetStateAction<Profile>>;
  onSave: () => void;
  status: string;
}

/**
 * Componente que muestra la configuración de búsqueda,
 * incluyendo los términos de búsqueda y el filtro de IA.
 */
export default function SearchSettings({ profile, setProfile, onSave, status }: SearchSettingsProps) {
  return (
    <div className="bg-white shadow rounded-lg p-6 transition-all hover:shadow-md">
      <h2 className="text-xl font-medium text-indigo-700 mb-4 flex items-center">
        <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
        </svg>
        Buscador Universal (Términos de Búsqueda)
      </h2>
      <div className="grid grid-cols-1 gap-y-6">
        <div>
          <label className="block text-sm font-medium text-gray-700">
            ¿Qué trabajos deseas buscar? (separados por coma)
          </label>
          <input
            type="text"
            value={profile.keywords}
            onChange={(e) => setProfile({ ...profile, keywords: e.target.value })}
            className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
            placeholder="Ej: Electricista, Contador, Desarrollador, Asistente"
          />
          <p className="mt-1 text-xs text-gray-500">
            Puedes buscar cualquier profesión. El bot iterará sobre cada una de ellas independientemente.
          </p>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 flex justify-between items-center">
            <span>Filtro Inteligente con IA (Instrucciones)</span>
            <span className="text-xs text-indigo-600 font-semibold bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-100">
              Gemini AI
            </span>
          </label>
          <textarea
            value={profile.aiInstructions || ''}
            onChange={(e) => setProfile({ ...profile, aiInstructions: e.target.value })}
            rows={3}
            className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
            placeholder="Ej: Solo me interesan ofertas part-time que paguen más de $500. Descarta las que pidan inglés avanzado."
          />
          <p className="mt-1 text-xs text-gray-500">
            El bot leerá cada oferta y la pasará por Inteligencia Artificial. Si la oferta no cumple con estas reglas, será descartada automáticamente.
          </p>
        </div>
      </div>
      <div className="mt-6 flex items-center justify-between">
        <button
          onClick={onSave}
          className="bg-indigo-600 border border-transparent rounded-md shadow-sm py-2 px-4 inline-flex justify-center text-sm font-medium text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 transition-colors"
        >
          Guardar Configuración
        </button>
        {status && <span className="text-sm text-green-600 font-medium animate-pulse">{status}</span>}
      </div>
    </div>
  );
}
