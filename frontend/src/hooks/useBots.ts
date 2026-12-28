import { useState } from 'react';
import * as api from '../services/api';

/**
 * Hook para manejar la invocación de los bots de scraping.
 * @returns Funciones y estado para controlar los bots.
 */
export function useBots() {
  const [botStatus, setBotStatus] = useState<string>('');

  /**
   * Extrae el mensaje de error de un fallo de Axios (prioriza el error del servidor).
   * @param {any} err Error capturado.
   * @param {string} fallback Mensaje por defecto si no hay detalle del servidor.
   * @returns {string} Mensaje legible.
   */
  const errorMessage = (err: any, fallback: string): string => {
    const serverMsg = err?.response?.data?.error;
    return typeof serverMsg === 'string' && serverMsg.trim() ? serverMsg : fallback;
  };

  /**
   * Inicia el scraper para una plataforma individual.
   * @param {string} platform Nombre de la plataforma.
   */
  const startSingleBot = async (platform: string) => {
    try {
      setBotStatus(`Iniciando scraper para ${platform}...`);
      await api.startBot(platform);
      setBotStatus(`Bot de ${platform} iniciado. Se abrirá un navegador, espera a que termine.`);
      setTimeout(() => setBotStatus(''), 8000);
    } catch (err) {
      console.error('Error starting bot:', err);
      setBotStatus(errorMessage(err, `Error al iniciar el bot de ${platform}.`));
    }
  };

  /**
   * Inicia todos los scrapers simultáneamente.
   * Si alguno ya estaba en ejecución, lo informa sin fallar por completo.
   */
  const startAllBots = async () => {
    try {
      setBotStatus('Iniciando los 3 scrapers...');
      const results = await Promise.allSettled([
        api.startBot('computrabajo'),
        api.startBot('indeed'),
        api.startBot('trabajando')
      ]);

      const failedMsgs = results
        .filter((r): r is PromiseRejectedResult => r.status === 'rejected')
        .map((r) => errorMessage(r.reason, 'Error desconocido'));

      if (failedMsgs.length === 0) {
        setBotStatus('Los 3 bots se están ejecutando. Se abrirá un navegador, espera a que terminen.');
      } else {
        setBotStatus(`⚠️ ${failedMsgs.join(' · ')}`);
      }
      setTimeout(() => setBotStatus(''), 8000);
    } catch (err) {
      console.error('Error starting bots:', err);
      setBotStatus('Error al iniciar los bots.');
    }
  };

  return {
    botStatus,
    startSingleBot,
    startAllBots
  };
}
