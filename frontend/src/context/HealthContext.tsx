import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { HealthResponse } from '../types';
import * as api from '../services/api';

interface HealthContextValue {
  health: HealthResponse | null;
  loading: boolean;
  refresh: () => Promise<void>;
}

const HealthContext = createContext<HealthContextValue>({ health: null, loading: true, refresh: async () => {} });

/** Estado global de salud del backend y del proveedor de IA (con polling moderado). */
export function HealthProvider({ children }: { children: ReactNode }) {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await api.getHealth();
      setHealth(data);
    } catch {
      setHealth(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, 60_000);
    return () => window.clearInterval(interval);
  }, [refresh]);

  return <HealthContext.Provider value={{ health, loading, refresh }}>{children}</HealthContext.Provider>;
}

export function useHealth() {
  return useContext(HealthContext);
}
