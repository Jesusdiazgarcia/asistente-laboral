import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from 'react';
import { EVENTS_URL } from '../services/api';

type AppEventHandler = (event: Record<string, unknown>) => void;

interface EventsContextValue {
  subscribe: (handler: AppEventHandler) => () => void;
  connected: boolean;
}

const EventsContext = createContext<EventsContextValue>({ subscribe: () => () => {}, connected: false });

/** Proveedor único de Server-Sent Events (una sola conexión para toda la app). */
export function AppEventsProvider({ children }: { children: ReactNode }) {
  const handlersRef = useRef<Set<AppEventHandler>>(new Set());
  const connectedRef = useRef(false);

  useEffect(() => {
    let source: EventSource | null = null;
    try {
      source = new EventSource(EVENTS_URL);
      source.onopen = () => { connectedRef.current = true; };
      source.onmessage = (e) => {
        try {
          const data = JSON.parse(e.data) as Record<string, unknown>;
          handlersRef.current.forEach((h) => {
            try { h(data); } catch { /* un listener no debe romper a los demás */ }
          });
        } catch {
          // Mensaje no JSON: ignorar
        }
      };
      source.onerror = () => {
        connectedRef.current = false;
        // EventSource reintenta automáticamente
      };
    } catch {
      // Navegador sin EventSource: la app sigue con polling manual
    }
    return () => { source?.close(); };
  }, []);

  const subscribe = useCallback((handler: AppEventHandler) => {
    handlersRef.current.add(handler);
    return () => { handlersRef.current.delete(handler); };
  }, []);

  return <EventsContext.Provider value={{ subscribe, connected: connectedRef.current }}>{children}</EventsContext.Provider>;
}

/** Suscribe un callback a los eventos SSE de la app. */
export function useAppEvents(handler: AppEventHandler) {
  const { subscribe } = useContext(EventsContext);
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  useEffect(() => subscribe((event) => handlerRef.current(event)), [subscribe]);
}
