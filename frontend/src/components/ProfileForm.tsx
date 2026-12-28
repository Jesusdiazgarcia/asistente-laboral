import type { Profile } from '../types';

interface ProfileFormProps {
  profile: Profile;
  setProfile: React.Dispatch<React.SetStateAction<Profile>>;
  onSave: () => void;
  status: string;
  uploading: boolean;
  onFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

/**
 * Componente que muestra el formulario del perfil de usuario,
 * permitiendo editar datos personales y subir el CV.
 */
export default function ProfileForm({
  profile,
  setProfile,
  onSave,
  status,
  uploading,
  onFileUpload
}: ProfileFormProps) {
  return (
    <div className="bg-white shadow rounded-lg p-6 transition-all hover:shadow-md">
      <h2 className="text-xl font-medium text-gray-900 mb-4">Tu Perfil</h2>
      <div className="grid grid-cols-1 gap-y-6 gap-x-4 sm:grid-cols-2">
        <div>
          <label className="block text-sm font-medium text-gray-700">Nombre</label>
          <input
            type="text"
            value={profile.firstName}
            onChange={(e) => setProfile({ ...profile, firstName: e.target.value })}
            className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 focus:outline-none focus:ring-blue-500 focus:border-blue-500 sm:text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700">Apellidos</label>
          <input
            type="text"
            value={profile.lastName}
            onChange={(e) => setProfile({ ...profile, lastName: e.target.value })}
            className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 focus:outline-none focus:ring-blue-500 focus:border-blue-500 sm:text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700">Email</label>
          <input
            type="email"
            value={profile.email}
            onChange={(e) => setProfile({ ...profile, email: e.target.value })}
            className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 focus:outline-none focus:ring-blue-500 focus:border-blue-500 sm:text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700">Teléfono</label>
          <input
            type="text"
            value={profile.phone}
            onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
            className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 focus:outline-none focus:ring-blue-500 focus:border-blue-500 sm:text-sm"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-sm font-medium text-gray-700">Currículum (PDF)</label>
          <div className="mt-1 flex items-center space-x-4">
            <input
              type="file"
              accept=".pdf"
              onChange={onFileUpload}
              className="block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 transition-colors"
            />
            {uploading && <span className="text-sm text-gray-500">Subiendo...</span>}
          </div>
          {profile.cvPath && (
            <p className="mt-2 text-xs text-green-600 font-medium">CV guardado en: {profile.cvPath}</p>
          )}
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700">Expectativa Salarial</label>
          <input
            type="text"
            value={profile.expectedSalary}
            onChange={(e) => setProfile({ ...profile, expectedSalary: e.target.value })}
            className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 focus:outline-none focus:ring-blue-500 focus:border-blue-500 sm:text-sm"
          />
        </div>
      </div>
      <div className="mt-6 flex items-center justify-between">
        <button
          onClick={onSave}
          className="bg-blue-600 border border-transparent rounded-md shadow-sm py-2 px-4 inline-flex justify-center text-sm font-medium text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 transition-colors"
        >
          Guardar Perfil
        </button>
        {status && <span className="text-sm text-green-600 font-medium animate-pulse">{status}</span>}
      </div>
    </div>
  );
}
