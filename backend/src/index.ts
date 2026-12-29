import { recoverInterruptedAIJobs } from './bot/aiFilter';
import 'dotenv/config';
import { initDb, closeDb } from './db';
import { createApp } from './app';
import { startSchedulers, stopSchedulers } from './scheduler';
import { runStartupMaintenance } from './maintenance';
import { getAIInfo, isGeminiConfigured } from './ai/provider';
import { getGeminiUsageInfo, isGeminiQuotaExhausted } from './ai/geminiUsage';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

/**
 * Arranca el backend:
 * 1. Inicializa SQLite (con respaldo previo a migraciones y migraciones compatibles).
 * 2. Levanta Express en 127.0.0.1.
 * 3. Inicia el planificador (bots, reintentos IA, notificaciones, vencimientos, respaldos).
 * 4. Ejecuta mantenimiento inicial (campos faltantes y compatibilidad de ofertas existentes).
 */
export async function startServer() {
  await initDb();
  await recoverInterruptedAIJobs();
  const app = createApp();

  const server = app.listen(PORT, HOST, () => {
    console.log(`Backend listening at http://${HOST}:${PORT}`);
  });
  // Tiempos máximos para conexiones lentas o colgadas
  server.requestTimeout = 120_000;
  server.headersTimeout = 65_000;
  server.keepAliveTimeout = 65_000;

  // Estado de la IA al arrancar
  const aiInfo = getAIInfo();
  if (!aiInfo.ready) {
    if (isGeminiConfigured()) console.warn('La IA de Gemini no está lista.');
    else console.warn('⚠️ La IA no está configurada: el filtro y el asistente usarán evaluación local hasta configurar un proveedor.');
  } else if (aiInfo.provider === 'gemini' && isGeminiQuotaExhausted()) {
    console.warn('⚠️ La cuota diaria de Gemini está agotada. Las ofertas se conservan con evaluación local y se reintentará automáticamente tras el reinicio de cuota.');
  } else {
    console.log(`[IA] Proveedor activo: ${aiInfo.provider} (${aiInfo.model}).`);
    if (aiInfo.provider === 'gemini') {
      const info = getGeminiUsageInfo();
      console.log(`[Gemini] Cuota diaria: ${info.totalUsed}/${info.totalLimit} llamadas usadas.`);
    }
  }

  startSchedulers();
  setTimeout(() => { runStartupMaintenance().catch((err) => console.error('Mantenimiento inicial falló:', err)); }, 1500);

  const shutdown = async (signal: string) => {
    console.log(`\n[Backend] Señal ${signal} recibida. Cerrando de forma segura...`);
    stopSchedulers();
    server.close(async () => {
      await closeDb();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 4000).unref();
  };
  process.on('SIGINT', () => { shutdown('SIGINT'); });
  process.on('SIGTERM', () => { shutdown('SIGTERM'); });

  return server;
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('Failed to start backend', err);
    process.exit(1);
  });
}
