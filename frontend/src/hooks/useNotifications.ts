import { useCallback, useEffect, useRef, useState } from 'react';
import type { NotificationItem } from '../types';
import * as api from '../services/api';
import { useAppEvents } from '../context/EventsContext';

/** Notificaciones locales: carga inicial, polling moderado, SSE y acciones. */
export function useNotifications() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const seenRef = useRef<Set<number> | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await api.getNotifications({ limit: 40 });
      const list = res.notifications || [];
      // Notificaciones del navegador para nuevas alertas de prioridad alta
      if (seenRef.current === null) {
        seenRef.current = new Set(list.map((n) => n.id));
      } else {
        const fresh = list.filter((n) => !seenRef.current!.has(n.id));
        fresh.forEach((n) => seenRef.current!.add(n.id));
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          fresh.filter((n) => n.priority === 'alta').slice(0, 3).forEach((n) => {
            try { new Notification(n.title, { body: n.message }); } catch { /* ignorar */ }
          });
        }
      }
      setItems(list);
      setUnread(res.unread || 0);
    } catch {
      // Mantener los últimos datos si el backend no responde
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, 45_000);
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  useAppEvents((event) => {
    if (event.type === 'notification') refresh();
  });

  const markRead = useCallback(async (id: number) => {
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, read: 1 } : n)));
    setUnread((prev) => Math.max(0, prev - 1));
    try {
      const res = await api.markNotificationRead(id);
      if (typeof res.unread === 'number') setUnread(res.unread);
    } catch {
      refresh();
    }
  }, [refresh]);

  const markAllRead = useCallback(async () => {
    try {
      await api.markAllNotificationsRead();
      setItems((prev) => prev.map((n) => ({ ...n, read: 1 })));
      setUnread(0);
    } catch {
      refresh();
    }
  }, [refresh]);

  const generate = useCallback(async (): Promise<number> => {
    setGenerating(true);
    try {
      const res = await api.generateNotifications();
      await refresh();
      return res.created || 0;
    } finally {
      setGenerating(false);
    }
  }, [refresh]);

  return { items, unread, loading, refresh, markRead, markAllRead, generate, generating };
}
