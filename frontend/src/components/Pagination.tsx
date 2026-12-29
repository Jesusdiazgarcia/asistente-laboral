import { Icon } from './icons';
import { cx } from '../utils/format';

interface PaginationProps {
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  onPage: (page: number) => void;
}

/** Paginación compacta con elipsis y contador de resultados. */
export function Pagination({ page, totalPages, total, pageSize, onPage }: PaginationProps) {
  if (total === 0) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);

  const pages: Array<number | '…'> = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i++) pages.push(i);
  } else {
    pages.push(1);
    if (page > 3) pages.push('…');
    for (let i = Math.max(2, page - 1); i <= Math.min(totalPages - 1, page + 1); i++) pages.push(i);
    if (page < totalPages - 2) pages.push('…');
    pages.push(totalPages);
  }

  const btn = 'inline-flex h-9 min-w-[36px] items-center justify-center rounded-lg px-2.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40';

  return (
    <div className="flex flex-col items-center justify-between gap-3 pt-2 sm:flex-row">
      <p className="text-xs text-muted">Mostrando <span className="font-semibold text-fg">{start}–{end}</span> de <span className="font-semibold text-fg">{total}</span> ofertas</p>
      {totalPages > 1 && (
        <nav className="flex items-center gap-1" aria-label="Paginación">
          <button type="button" className={cx(btn, 'text-muted hover:bg-surface2 hover:text-fg')} onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label="Página anterior">
            <Icon name="chevronLeft" className="h-4 w-4" />
          </button>
          {pages.map((p, i) => p === '…' ? (
            <span key={`e${i}`} className="px-1.5 text-sm text-muted">…</span>
          ) : (
            <button
              key={p}
              type="button"
              onClick={() => onPage(p)}
              className={cx(btn, p === page ? 'bg-primary text-white shadow-sm' : 'text-muted hover:bg-surface2 hover:text-fg')}
              aria-current={p === page ? 'page' : undefined}
            >
              {p}
            </button>
          ))}
          <button type="button" className={cx(btn, 'text-muted hover:bg-surface2 hover:text-fg')} onClick={() => onPage(page + 1)} disabled={page >= totalPages} aria-label="Página siguiente">
            <Icon name="chevronRight" className="h-4 w-4" />
          </button>
        </nav>
      )}
    </div>
  );
}
