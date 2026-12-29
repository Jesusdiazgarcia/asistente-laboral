import type { ChartPoint } from '../types';
import { cx } from '../utils/format';

interface MiniBarsProps {
  data: ChartPoint[];
  color?: string;
  orientation?: 'vertical' | 'horizontal';
  emptyText?: string;
  maxItems?: number;
}

/** Gráfico de barras ligero basado en CSS (sin librerías externas). */
export function MiniBars({ data, color = 'bg-primary', orientation = 'vertical', emptyText = 'Sin datos en este período.', maxItems }: MiniBarsProps) {
  const items = maxItems ? data.slice(0, maxItems) : data;
  if (!items.length || items.every((d) => !d.count)) {
    return <p className="py-6 text-center text-xs text-muted">{emptyText}</p>;
  }
  const max = Math.max(...items.map((d) => d.count), 1);
  const total = items.reduce((sum, d) => sum + d.count, 0);

  if (orientation === 'horizontal') {
    return (
      <div className="space-y-2">
        {items.map((d) => (
          <div key={d.label} className="grid grid-cols-[minmax(0,10rem)_1fr_3rem] items-center gap-2" title={`${d.label}: ${d.count}`}>
            <span className="truncate text-xs text-muted" title={d.label}>{d.label}</span>
            <div className="h-2 overflow-hidden rounded-full bg-border/60">
              <div className={cx('h-full rounded-full transition-all', color)} style={{ width: `${Math.max(2, (d.count / max) * 100)}%` }} />
            </div>
            <span className="text-right text-xs font-semibold">{d.count}{total > 0 ? <span className="ml-1 font-normal text-[10px] text-muted">{Math.round((d.count / total) * 100)}%</span> : null}</span>
          </div>
        ))}
      </div>
    );
  }

  const labelStep = items.length <= 8 ? 1 : Math.ceil(items.length / 6);
  return (
    <div className="flex h-44 items-end gap-1">
      {items.map((d, i) => {
        const pct = Math.max(2, (d.count / max) * 100);
        const showLabel = i % labelStep === 0 || i === items.length - 1;
        return (
          <div key={`${d.label}-${i}`} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${d.label}: ${d.count}`}>
            {d.count > 0 && <span className="text-[9px] font-semibold leading-none text-muted">{d.count}</span>}
            <div className={cx('w-full max-w-[28px] rounded-t-md transition-all hover:opacity-80', color)} style={{ height: `${pct}%` }} />
            <span className={cx('w-full truncate text-center text-[9px] leading-tight text-muted', !showLabel && 'invisible')}>{d.label}</span>
          </div>
        );
      })}
    </div>
  );
}
