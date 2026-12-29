import type { Job } from '../types';
import { salaryLabel, timeAgo } from '../utils/format';

export function CompareOffers({ jobs, onOpen, remove }: { jobs: Job[]; onOpen: (id: number) => void; remove: (job: Job) => void }) {
  if (!jobs.length) return null;
  const fields: [string, (j: Job) => string][] = [
    ['Empresa', j => j.company || 'Sin indicar'],
    ['Compatibilidad', j => j.compatibility_score == null ? 'Sin evaluar' : j.compatibility_score + '%'],
    ['Prioridad', j => j.opportunity ? j.opportunity.priority + ' puntos' : 'Sin evaluar'],
    ['Sueldo', j => salaryLabel(j) || 'Sin publicar'],
    ['Lugar', j => [j.location, j.modality].filter(Boolean).join(' · ') || 'Sin indicar'],
    ['Jornada', j => j.workday || 'Sin indicar'],
    ['Antigüedad', j => timeAgo(j.published_at || j.created_at)],
    ['Por confirmar', j => [...(j.compatibility?.review?.warnings || []), ...(j.compatibility?.review?.checks || [])].join(' · ') || 'Sin alertas detectadas'],
  ];
  return <section className="card-pad space-y-3">
    <h2 className="font-semibold">Comparar ofertas · {jobs.length} de 3</h2>
    {jobs.length === 1 && <p className="text-xs text-muted">Selecciona otra oferta de esta página o de la siguiente.</p>}
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead><tr><th className="p-2">Cargo</th>{jobs.map(j => <th key={j.id} className="min-w-40 max-w-72 p-2 align-top">
          <button className="text-left font-semibold text-primary" onClick={() => onOpen(j.id)}>{j.title}</button>
          <button className="mt-1 block text-xs font-normal text-muted underline" onClick={() => remove(j)}>Quitar</button>
        </th>)}</tr></thead>
        <tbody>{fields.map(([label, render]) => <tr key={label} className="border-t border-border">
          <th scope="row" className="p-2 font-medium text-muted">{label}</th>
          {jobs.map(j => <td key={j.id} className="max-w-72 break-words p-2 align-top">{render(j)}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
  </section>;
}
