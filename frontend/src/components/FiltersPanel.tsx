import { useState } from 'react';
import type { SavedFilter } from '../types';
import type { JobFilters } from '../utils/jobFilters';
import {
  AI_STATUS_OPTIONS, AVAILABILITY_OPTIONS, CONTRACT_OPTIONS, MODALITY_OPTIONS, PLATFORM_OPTIONS, WORKDAY_OPTIONS,
} from '../utils/jobFilters';
import { STATUS_OPTIONS, cx } from '../utils/format';
import { Icon } from './icons';

interface FiltersPanelProps {
  filters: JobFilters;
  onChange: (patch: Partial<JobFilters>) => void;
  onReset: () => void;
  activeCount: number;
  savedFilters: SavedFilter[];
  onSaveFilter: (name: string) => Promise<void>;
  onDeleteFilter: (id: number) => Promise<void>;
  onApplySaved: (query: Record<string, string>) => void;
}

function toggleIn(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cx(
        'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
        active
          ? 'border-primary bg-primary/10 text-primary'
          : 'border-border bg-surface text-muted hover:border-primary/40 hover:text-fg',
      )}
    >
      {children}
    </button>
  );
}

/** Panel de filtros avanzados combinables + filtros guardados. */
export function FiltersPanel({ filters, onChange, onReset, activeCount, savedFilters, onSaveFilter, onDeleteFilter, onApplySaved }: FiltersPanelProps) {
  const [saveName, setSaveName] = useState('');
  const [saving, setSaving] = useState(false);
  const [selectedSaved, setSelectedSaved] = useState('');

  const handleSave = async () => {
    const name = saveName.trim();
    if (!name) return;
    setSaving(true);
    try {
      await onSaveFilter(name);
      setSaveName('');
    } finally {
      setSaving(false);
    }
  };

  const applySaved = (id: string) => {
    setSelectedSaved(id);
    const found = savedFilters.find((f) => String(f.id) === id);
    if (found) onApplySaved(found.query || {});
  };

  return (
    <div className="card-pad space-y-4 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Icon name="filter" className="h-4 w-4 text-primary" />
          Filtros avanzados
          {activeCount > 0 && <span className="badge border-primary/30 bg-primary/10 text-primary">{activeCount} activo(s)</span>}
        </div>
        {activeCount > 0 && (
          <button type="button" onClick={onReset} className="btn-ghost px-2 py-1 text-xs text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/40">
            <Icon name="close" className="h-3.5 w-3.5" />Limpiar filtros
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        <div className="sm:col-span-2">
          <label className="label" htmlFor="f-q">Palabras clave</label>
          <input id="f-q" className="input" placeholder="Cargo, habilidad, empresa…" value={filters.q} onChange={(e) => onChange({ q: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="f-title">Cargo</label>
          <input id="f-title" className="input" placeholder="Ej: desarrollador" value={filters.title} onChange={(e) => onChange({ title: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="f-company">Empresa</label>
          <input id="f-company" className="input" placeholder="Nombre de empresa" value={filters.company} onChange={(e) => onChange({ company: e.target.value })} />
        </div>

        <div className="sm:col-span-2 xl:col-span-4">
          <span className="label">Portal</span>
          <div className="flex flex-wrap gap-1.5">
            {PLATFORM_OPTIONS.map((p) => (
              <Chip key={p.value} active={filters.platforms.includes(p.value)} onClick={() => onChange({ platforms: toggleIn(filters.platforms, p.value) })}>
                {p.label}
              </Chip>
            ))}
          </div>
        </div>

        <div>
          <label className="label" htmlFor="f-region">Región</label>
          <input id="f-region" className="input" placeholder="Ej: Metropolitana" value={filters.region} onChange={(e) => onChange({ region: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="f-commune">Comuna</label>
          <input id="f-commune" className="input" placeholder="Ej: Santiago" value={filters.commune} onChange={(e) => onChange({ commune: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="f-salmin">Sueldo mínimo (CLP)</label>
          <input id="f-salmin" type="number" min={0} step={50000} className="input" placeholder="Ej: 800000" value={filters.salaryMin} onChange={(e) => onChange({ salaryMin: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="f-salmax">Sueldo máximo (CLP)</label>
          <input id="f-salmax" type="number" min={0} step={50000} className="input" placeholder="Ej: 2000000" value={filters.salaryMax} onChange={(e) => onChange({ salaryMax: e.target.value })} />
        </div>

        <div className="sm:col-span-2">
          <span className="label">Modalidad</span>
          <div className="flex flex-wrap gap-1.5">
            {MODALITY_OPTIONS.map((m) => (
              <Chip key={m.value} active={filters.modality.includes(m.value)} onClick={() => onChange({ modality: toggleIn(filters.modality, m.value) })}>
                {m.label}
              </Chip>
            ))}
          </div>
        </div>
        <div>
          <label className="label" htmlFor="f-contract">Tipo de contrato</label>
          <select id="f-contract" className="input" value={filters.contractType} onChange={(e) => onChange({ contractType: e.target.value })}>
            <option value="">Cualquiera</option>
            {CONTRACT_OPTIONS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="f-workday">Jornada</label>
          <select id="f-workday" className="input" value={filters.workday} onChange={(e) => onChange({ workday: e.target.value })}>
            <option value="">Cualquiera</option>
            {WORKDAY_OPTIONS.map((w) => <option key={w} value={w}>{w}</option>)}
          </select>
        </div>

        <div>
          <label className="label" htmlFor="f-exp">Experiencia solicitada (máx.)</label>
          <select id="f-exp" className="input" value={filters.experienceMax} onChange={(e) => onChange({ experienceMax: e.target.value })}>
            <option value="">Cualquiera</option>
            <option value="0">Sin experiencia</option>
            <option value="1">Hasta 1 año</option>
            <option value="2">Hasta 2 años</option>
            <option value="3">Hasta 3 años</option>
            <option value="5">Hasta 5 años</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="f-edu">Formación</label>
          <input id="f-edu" className="input" placeholder="Ej: Ingeniería, Técnico…" value={filters.education} onChange={(e) => onChange({ education: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="f-datefrom">Ingresada desde</label>
          <input id="f-datefrom" type="date" className="input" value={filters.dateFrom} onChange={(e) => onChange({ dateFrom: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="f-dateto">Ingresada hasta</label>
          <input id="f-dateto" type="date" className="input" value={filters.dateTo} onChange={(e) => onChange({ dateTo: e.target.value })} />
        </div>

        <div className="sm:col-span-2">
          <label className="label" htmlFor="f-mincompat">
            Compatibilidad mínima: <span className="text-primary">{filters.minCompatibility || '0'}%</span>
          </label>
          <input
            id="f-mincompat"
            type="range"
            min={0}
            max={100}
            step={5}
            value={filters.minCompatibility || '0'}
            onChange={(e) => onChange({ minCompatibility: e.target.value === '0' ? '' : e.target.value })}
            className="w-full accent-[rgb(var(--primary))]"
          />
          <div className="flex justify-between text-[10px] text-muted"><span>0</span><span>50</span><span>100</span></div>
        </div>
        <div>
          <label className="label" htmlFor="f-ai">Estado de análisis IA</label>
          <select
            id="f-ai"
            className="input"
            value={filters.aiStatus[0] || ''}
            onChange={(e) => onChange({ aiStatus: e.target.value ? [e.target.value] : [] })}
          >
            <option value="">Cualquiera</option>
            {AI_STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div>
          <span className="label">Disponibilidad de la oferta</span>
          <div className="flex flex-wrap gap-1.5">
            {AVAILABILITY_OPTIONS.map((a) => (
              <Chip key={a.value} active={filters.availability.includes(a.value)} onClick={() => onChange({ availability: toggleIn(filters.availability, a.value) })}>
                {a.label}
              </Chip>
            ))}
          </div>
        </div>

        <div className="sm:col-span-2 xl:col-span-4">
          <span className="label">Estado de postulación</span>
          <div className="flex flex-wrap gap-1.5">
            {STATUS_OPTIONS.map((s) => (
              <Chip key={s.value} active={filters.status.includes(s.value)} onClick={() => onChange({ status: toggleIn(filters.status, s.value) })}>
                {s.label}
              </Chip>
            ))}
          </div>
        </div>

        <div className="sm:col-span-2 xl:col-span-4">
          <div className="flex flex-wrap gap-x-5 gap-y-2 pt-1">
            {([
              ['favorite', 'Solo favoritas'],
              ['unreviewed', 'Sin revisar'],
              ['hasSalary', 'Con sueldo publicado'],
              ['includeExpired', 'Incluir vencidas'],
              ['includeDiscarded', 'Incluir descartadas'],
            ] as Array<[keyof JobFilters, string]>).map(([key, label]) => (
              <label key={key} className="inline-flex cursor-pointer items-center gap-2 text-sm text-fg">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-border accent-[rgb(var(--primary))]"
                  checked={Boolean(filters[key])}
                  onChange={(e) => onChange({ [key]: e.target.checked } as Partial<JobFilters>)}
                />
                {label}
              </label>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t border-border/70 pt-3 sm:flex-row sm:items-end">
        <div className="sm:w-64">
          <label className="label" htmlFor="f-saved">Filtros guardados</label>
          <div className="flex gap-2">
            <select id="f-saved" className="input" value={selectedSaved} onChange={(e) => applySaved(e.target.value)}>
              <option value="">Seleccionar…</option>
              {savedFilters.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
            {selectedSaved && savedFilters.some((f) => String(f.id) === selectedSaved) && (
              <button
                type="button"
                className="btn-ghost px-2 text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/40"
                title="Eliminar filtro guardado"
                aria-label="Eliminar filtro guardado"
                onClick={async () => { const id = Number(selectedSaved); setSelectedSaved(''); await onDeleteFilter(id); }}
              >
                <Icon name="trash" className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1 sm:max-w-xs">
            <label className="label" htmlFor="f-savename">Guardar filtros actuales como</label>
            <input id="f-savename" className="input" placeholder="Ej: Remoto desarrollo" value={saveName} onChange={(e) => setSaveName(e.target.value)} />
          </div>
          <button type="button" className="btn-secondary" disabled={!saveName.trim() || saving || activeCount === 0} onClick={handleSave}>
            <Icon name="save" className="h-4 w-4" />{saving ? 'Guardando…' : 'Guardar filtro'}
          </button>
        </div>
      </div>
    </div>
  );
}
