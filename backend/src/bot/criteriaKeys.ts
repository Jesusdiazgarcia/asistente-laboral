import type { CriterionKey } from '../types';

/** Orden estable de criterios de compatibilidad (usado por validación de respuestas IA). */
export const CRITERIA_KEYS: CriterionKey[] = [
  'skills',
  'experience',
  'role',
  'education',
  'location',
  'modality',
  'salary',
  'preferences',
];
