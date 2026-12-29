import { runComputrabajoBot } from './computrabajo';
import { runIndeedBot } from './indeed';
import { runTrabajandoBot } from './trabajando';
import { runChiletrabajosBot } from './chiletrabajos';
import { runGetOnBoardBot } from './getonboard';

export interface BotPlatformDef {
  /** Clave usada en la API y configuración (minúsculas). */
  key: string;
  /** Nombre visible/almacenado en la base de datos. */
  name: string;
  label: string;
  needsBrowser: boolean;
  runner: () => Promise<void>;
}

/** Registro de todos los portales con bots funcionales (sin cuentas ni autenticación). */
export const BOT_PLATFORMS: BotPlatformDef[] = [
  { key: 'computrabajo', name: 'Computrabajo', label: 'Computrabajo', needsBrowser: true, runner: runComputrabajoBot },
  { key: 'indeed', name: 'Indeed', label: 'Indeed', needsBrowser: true, runner: runIndeedBot },
  { key: 'trabajando', name: 'Trabajando', label: 'Trabajando.cl', needsBrowser: true, runner: runTrabajandoBot },
  { key: 'chiletrabajos', name: 'Chiletrabajos', label: 'Chiletrabajos', needsBrowser: true, runner: runChiletrabajosBot },
  { key: 'getonboard', name: 'GetOnBoard', label: 'Get on Board', needsBrowser: false, runner: runGetOnBoardBot },
];

/** Busca la definición de un portal por clave o nombre (case-insensitive). */
export function getPlatformDef(keyOrName: string): BotPlatformDef | null {
  const q = (keyOrName || '').trim().toLowerCase();
  return BOT_PLATFORMS.find((p) => p.key === q || p.name.toLowerCase() === q) || null;
}
