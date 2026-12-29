import type { Request, Response, NextFunction, RequestHandler } from 'express';

/** Error HTTP controlado (mensaje seguro para el cliente). */
export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'HttpError';
  }
}

/** Envuelve handlers async para que los errores lleguen al middleware de errores. */
export function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<any>): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/** Convierte un parámetro a entero dentro de un rango. */
export function intParam(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(Array.isArray(value) ? value[0] : value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** Separa una lista separada por comas desde query/body. */
export function listParam(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap((v) => listParam(v));
  if (typeof value !== 'string') return [];
  return value.split(',').map((s) => s.trim()).filter(Boolean);
}

/** Verifica que un ID de ruta sea entero positivo. */
export function parseId(value: unknown): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'Identificador inválido.');
  return n;
}

/** Escapa comodines para consultas LIKE con ESCAPE '\\'. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}
