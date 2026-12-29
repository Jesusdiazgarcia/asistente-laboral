import { EventEmitter } from 'events';

/** Bus de eventos interno para SSE (actividad de bots, ofertas, notificaciones, IA). */
export const appEvents = new EventEmitter();
appEvents.setMaxListeners(200);

/** Emite un evento a todos los clientes SSE conectados. */
export function emitEvent(type: string, payload: Record<string, any> = {}): void {
  try {
    appEvents.emit('event', { type, ...payload, at: new Date().toISOString() });
  } catch {
    // Un fallo de SSE nunca debe detener la operación principal
  }
}
