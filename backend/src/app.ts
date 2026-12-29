import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import jobsRoutes from './routes/jobs';
import botsRoutes from './routes/bots';
import aiRoutes from './routes/ai';
import systemRoutes from './routes/system';
import { HttpError } from './routes/http';
import { redactSensitive } from './utils/security';

/** Orígenes locales permitidos para el frontend (Vite en cualquier puerto local). */
function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true; // peticiones locales sin Origin (curl, salud, SSE)
  const extra = (process.env.FRONTEND_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (extra.includes(origin)) return true;
  try {
    const url = new URL(origin);
    const host = url.hostname;
    const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
    return isLocal && (url.protocol === 'http:' || url.protocol === 'https:');
  } catch {
    return false;
  }
}

/** Limitador de solicitudes simple en memoria (uso personal local). */
function createRateLimiter(windowMs: number, maxRequests: number) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  let lastCleanup = Date.now();
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    if (now - lastCleanup > windowMs) {
      lastCleanup = now;
      for (const [key, value] of buckets) {
        if (value.resetAt <= now) buckets.delete(key);
      }
    }
    const ip = req.ip || req.socket.remoteAddress || 'local';
    const key = `${ip}:${req.method === 'GET' ? 'read' : 'write'}`;
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count++;
    if (bucket.count > maxRequests) {
      res.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
      res.status(429).json({ error: 'Demasiadas solicitudes. Espera un momento e inténtalo de nuevo.' });
      return;
    }
    next();
  };
}

/** Crea la aplicación Express con middlewares de seguridad y todas las rutas /api. */
export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);

  // CORS restringido a orígenes locales (frontend Vite)
  app.use(cors({
    origin: (origin, callback) => {
      if (isAllowedOrigin(origin)) callback(null, true);
      else callback(new Error('Origen no permitido por CORS.'));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Accept'],
    credentials: false,
    maxAge: 600,
  }));

  // Cabeceras de seguridad básicas
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  // Limitación de solicitudes: lectura 900/min, escritura 150/min (el uso personal normal está muy por debajo)
  const readLimit = createRateLimiter(60_000, 900);
  const writeLimit = createRateLimiter(60_000, 150);
  app.use('/api', (req, res, next) => {
    if (req.path === '/events') return next();
    if (req.method === 'GET') return readLimit(req, res, next);
    return writeLimit(req, res, next);
  });

  // Rutas de la API
  app.use('/api', systemRoutes);
  app.use('/api', jobsRoutes);
  app.use('/api', botsRoutes);
  app.use('/api', aiRoutes);

  // Ruta no encontrada
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Ruta no encontrada.' });
  });

  // Manejo seguro de errores (sin trazas ni secretos hacia el cliente)
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    if (err?.type === 'entity.too.large') {
      res.status(413).json({ error: 'La solicitud es demasiado grande.' });
      return;
    }
    if (err?.message === 'Origen no permitido por CORS.') {
      res.status(403).json({ error: 'Origen no permitido.' });
      return;
    }
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'JSON inválido en la solicitud.' });
      return;
    }
    console.error('[API] Error no controlado:', redactSecrets(err));
    res.status(500).json({ error: 'Error interno del servidor. Revisa los registros del backend.' });
  });

  return app;
}

function redactSecrets(err: any): string {
  return redactSensitive(err?.stack?.split('\n').slice(0, 3).join(' | ') || err?.message || err);
}
