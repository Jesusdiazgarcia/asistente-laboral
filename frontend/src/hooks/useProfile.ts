import { useState, useEffect } from 'react';
import type { Profile } from '../types';
import * as api from '../services/api';

/**
 * Hook para manejar la lógica de estado del Perfil de usuario.
 * @returns Funciones y estado para el Perfil.
 */
export function useProfile() {
  const [profile, setProfile] = useState<Profile>({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    cvPath: '',
    expectedSalary: '',
    keywords: '',
    aiInstructions: ''
  });
  const [status, setStatus] = useState<string>('');
  const [uploading, setUploading] = useState<boolean>(false);

  useEffect(() => {
    fetchProfile();
  }, []);

  /**
   * Carga el perfil del usuario desde la API.
   */
  const fetchProfile = async () => {
    try {
      const data = await api.getProfile();
      if (Object.keys(data).length > 0) {
        setProfile(data);
      }
    } catch (err) {
      console.error('Error fetching profile:', err);
    }
  };

  /**
   * Guarda los cambios del perfil.
   */
  const saveProfile = async () => {
    try {
      setStatus('Guardando...');
      await api.updateProfile(profile);
      setStatus('Perfil guardado correctamente.');
      setTimeout(() => setStatus(''), 3000);
    } catch (err) {
      console.error('Error saving profile:', err);
      setStatus('Error al guardar.');
    }
  };

  /**
   * Maneja la subida del CV del usuario.
   * @param {React.ChangeEvent<HTMLInputElement>} e Evento de cambio del input de archivo.
   */
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const file = e.target.files[0];
    
    setUploading(true);
    try {
      const { cvPath } = await api.uploadCV(file);
      setProfile((prev) => ({ ...prev, cvPath }));
      setStatus('CV subido correctamente. Recuerda guardar el perfil.');
    } catch (err) {
      console.error('Error uploading CV:', err);
      setStatus('Error al subir CV.');
    } finally {
      setUploading(false);
    }
  };

  return {
    profile,
    setProfile,
    status,
    uploading,
    saveProfile,
    handleFileUpload
  };
}
