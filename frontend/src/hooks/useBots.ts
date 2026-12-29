import { useCallback, useEffect, useRef, useState } from 'react';
import type { BotInfo, BotLogsResponse, BotRun } from '../types';
import * as api from '../services/api';
import { useAppEvents } from '../context/EventsContext';

export interface LiveLogEntry {
  id: number;
  at: string;
  platform: string;
  message: string;
  tone: 'info' | 'success' | 'error';
}

const STATUS_TEXT: Record<string, string> = {
  running: 'ejecutándose',
  stopped: 'detenido',
  stopping: 'deteniéndose',
  paused: 'en pausa',
  resumed: 'reanudado',
  config: 'configuración actualizada',
  scheduled: 'próxima ejecución programada',
  finished: 'finalizó',
  done: 'finalizó',
  error: 'terminó con error',
};

/** Estado de bots: carga inicial, SSE, polling de respaldo y acciones. */
export function useBots() {
  const [bots, setBots] = useState<BotInfo[]>([]);
  const [logs, setLogs] = useState<BotLogsResponse['logs']>([]);
  const [runs, setRuns] = useState<BotRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [live, setLive] = useState<LiveLogEntry[]>([]);
  const refreshTimer = useRef<number | null>(null);
  const liveId = useRef(1);

  const refresh = useCallback(async (silent = false) => {
    if (!silent) setError(null);
    try {
      const [botsRes, logsRes] = await Promise.all([api.getBots(), api.getBotLogs(40)]);
      setBots(botsRes.bots || []);
      setLogs(logsRes.logs || []);
      setRuns(logsRes.runs || []);
      setError(null);
    } catch (err) {
      if (!silent) setError(api.getErrorText(err, 'No se pudo cargar el estado de los bots.'));
    } finally {
      setLoading(false);
    }
  }, []);

  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    refreshTimer.current = window.setTimeout(() => { refresh(true); }, 500);
  }, [refresh]);

  useEffect(() => {
    refresh(false);
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh(true);
    }, 20_000);
    return () => {
      window.clearInterval(interval);
      if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    };
  }, [refresh]);

  useAppEvents((event) => {
    if (event.type !== 'bot') return;
    const platform = typeof event.platform === 'string' ? event.platform : 'Sistema';
    const status = typeof event.status === 'string' ? event.status : '';
    const stats = event.stats as { jobsNew?: number; jobsFound?: number; errors?: number } | undefined;
    let message = STATUS_TEXT[status] || status || 'evento';
    if (status === 'running' && stats) {
      const parts: string[] = [];
      if (typeof stats.jobsFound === 'number') parts.push(`${stats.jobsFound} encontradas`);
      if (typeof stats.jobsNew === 'number') parts.push(`${stats.jobsNew} nuevas`);
      if (typeof stats.errors === 'number' && stats.errors > 0) parts.push(`${stats.errors} errores`);
      if (parts.length) message += ` · ${parts.join(' · ')}`;
    }
    if (status === 'finished' || status === 'done' || status === 'error') {
      const summary = [typeof stats?.jobsNew === 'number' ? `${stats?.jobsNew} nuevas` : null, typeof stats?.jobsFound === 'number' ? `${stats?.jobsFound} encontradas` : null].filter(Boolean);
      if (summary.length) message += ` · ${summary.join(' · ')}`;
    }
    setLive((prev) => [
      { id: liveId.current++, at: new Date().toISOString(), platform, message, tone: status === 'error' ? 'error' : status === 'finished' || status === 'done' ? 'success' : 'info' },
      ...prev.slice(0, 49),
    ]);
    scheduleRefresh();
  });

  const runAction = useCallback(async (key: string, fn: () => Promise<unknown>) => {
    setBusy((prev) => ({ ...prev, [key]: true }));
    try {
      const result = await fn();
      scheduleRefresh();
      return result;
    } finally {
      setBusy((prev) => ({ ...prev, [key]: false }));
    }
  }, [scheduleRefresh]);

  const start = useCallback((platform: string) => runAction(platform, () => api.startBot(platform)), [runAction]);
  const stop = useCallback((platform: string) => runAction(platform, () => api.stopBot(platform)), [runAction]);
  const pause = useCallback((platform: string, paused: boolean) => runAction(platform, () => api.pauseBot(platform, paused)), [runAction]);
  const saveConfig = useCallback((platform: string, config: Record<string, unknown>) => runAction(platform, () => api.updateBotConfig(platform, config)), [runAction]);
  const startAll = useCallback(() => runAction('__all__', () => api.startAllBots()), [runAction]);
  const stopAll = useCallback(() => runAction('__all__', () => api.stopAllBots()), [runAction]);

  return { bots, logs, runs, loading, error, busy, live, refresh, start, stop, pause, saveConfig, startAll, stopAll };
}
