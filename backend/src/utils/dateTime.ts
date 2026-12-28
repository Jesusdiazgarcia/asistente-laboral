/**
 * Utilidades de fecha/hora con zonas horarias.
 * (Las cuotas de Google se reinician a medianoche del Pacífico; las convocatorias
 * de Empleos Públicos usan hora de Santiago. Ambas convierten hora local a epoch.)
 */

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour?: number;
  minute?: number;
  second?: number;
}

/**
 * Convierte una hora de pared (wall clock) en una zona horaria a epoch (ms).
 * Algoritmo de dos pasadas: se interpreta la hora local como si fuera UTC y se
 * corrige usando el offset real de la zona en esa fecha (maneja DST, etc.).
 *
 * @param {ZonedParts} parts Componentes de fecha/hora LOCAL en la zona.
 * @param {string} timeZone Zona horaria IANA (ej. 'America/Los_Angeles', 'America/Santiago').
 * @returns {number} Epoch en ms.
 */
export function zonedDateTimeToEpoch(parts: ZonedParts, timeZone: string): number {
  const { year, month, day, hour = 0, minute = 0, second = 0 } = parts;

  const T1 = Date.UTC(year, month - 1, day, hour, minute, second);

  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const p = dtf.formatToParts(new Date(T1)).reduce((acc: Record<string, string>, x) => {
    acc[x.type] = x.value;
    return acc;
  }, {});
  const T2 = Date.UTC(+p.year, +p.month - 1, +p.day, (+p.hour) % 24, +p.minute, +p.second);

  // epoch real = T1 + (T1 - T2); en horario de verano la corrección es mayor
  return T1 + (T1 - T2);
}
