import { useCallback, useEffect, useState } from 'react';
import type { Profile, ProfileStatusResponse } from '../types';
import * as api from '../services/api';
import { useAppEvents } from '../context/EventsContext';

const KNOWN_KEYS: Array<keyof Profile> = [
  'firstName', 'lastName', 'email', 'phone', 'cvPath', 'expectedSalary', 'keywords', 'aiInstructions',
  'skills', 'yearsExperience', 'education', 'region', 'commune', 'location', 'preferredModality',
  'preferences', 'availability',
];

function normalizeProfile(raw: Record<string, unknown>): Profile {
  const out: Profile = {};
  for (const key of KNOWN_KEYS) {
    const v = raw?.[key as string];
    out[key] = v === null || v === undefined ? '' : String(v);
  }
  return out;
}

/** Perfil del usuario, estado del CV analizado y acciones de guardado/subida. */
export function useProfile() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [status, setStatus] = useState<ProfileStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      setStatus(await api.getProfileStatus());
    } catch {
      // El estado del CV no es crítico para editar el perfil
    }
  }, []);

  const refresh = useCallback(async () => {
    setError(null);
    try {
      const [p] = await Promise.all([api.getProfile(), loadStatus()]);
      setProfile(normalizeProfile(p as unknown as Record<string, unknown>));
    } catch (err) {
      setError(api.getErrorText(err, 'No se pudo cargar el perfil.'));
    } finally {
      setLoading(false);
    }
  }, [loadStatus]);

  useEffect(() => { refresh(); }, [refresh]);

  useAppEvents((event) => {
    if (event.type === 'profile') loadStatus();
  });

  const save = useCallback(async (next: Profile): Promise<{ profileChanged: boolean }> => {
    const res = await api.updateProfile(next);
    setProfile(normalizeProfile(next as unknown as Record<string, unknown>));
    await loadStatus();
    return { profileChanged: !!res.profileChanged };
  }, [loadStatus]);

  const uploadCv = useCallback(async (file: File): Promise<{ fileName: string }> => {
    const uploaded = await api.uploadCV(file);
    // Persistir la ruta del CV junto con el perfil actual (el backend fusiona campos)
    const base = profile || {};
    const next: Profile = { ...base, cvPath: uploaded.cvPath };
    await api.updateProfile(next);
    setProfile(normalizeProfile(next as unknown as Record<string, unknown>));
    await loadStatus();
    return { fileName: uploaded.fileName };
  }, [profile, loadStatus]);

  return { profile, status, loading, error, refresh, save, uploadCv, setProfile };
}
