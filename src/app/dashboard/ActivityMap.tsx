'use client';

import { useMemo } from 'react';
import { cn } from '@/lib/utils';
import type { ActivityRow } from './actions';

const WEEKS = 20;

export function dayKey(d: Date) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

/** Preguntas contestadas por día local a partir de los exámenes completados. */
export function questionsPerDay(rows: ActivityRow[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const r of rows) {
    const k = dayKey(new Date(r.created_at));
    map.set(k, (map.get(k) ?? 0) + (r.total ?? 0));
  }
  return map;
}

const LEVEL_CLASS = [
  'bg-muted',
  'bg-secondary/25',
  'bg-secondary/45',
  'bg-secondary/70',
  'bg-secondary',
];

/**
 * Mapa de actividad estilo calendario: una celda por día de las últimas 20 semanas, más oscura
 * cuanto más preguntas contestadas (relativo al objetivo diario).
 */
export default function ActivityMap({ rows, goal }: { rows: ActivityRow[]; goal: number }) {
  const { cells, activeDays, total, best } = useMemo(() => {
    const perDay = questionsPerDay(rows);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    // El lunes de la semana actual (getDay: 0 = domingo)
    const monday = new Date(today);
    monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    const start = new Date(monday);
    start.setDate(monday.getDate() - (WEEKS - 1) * 7);

    const list: { key: string; count: number; future: boolean; isToday: boolean; label: string }[] = [];
    let active = 0, sum = 0, max = 0;
    for (let i = 0; i < WEEKS * 7; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const key = dayKey(d);
      const count = perDay.get(key) ?? 0;
      const future = d.getTime() > today.getTime();
      if (!future && count > 0) { active++; sum += count; max = Math.max(max, count); }
      list.push({
        key, count, future,
        isToday: d.getTime() === today.getTime(),
        label: `${d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })}: ${count} ${count === 1 ? 'pregunta' : 'preguntas'}`,
      });
    }
    return { cells: list, activeDays: active, total: sum, best: max };
  }, [rows]);

  function level(count: number) {
    if (count <= 0) return 0;
    if (count >= goal * 1.5) return 4;
    if (count >= goal) return 3;
    if (count >= goal * 0.5) return 2;
    return 1;
  }

  return (
    <div className="mb-5 rounded-2xl border border-border bg-background/50 p-4">
      <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="text-[13px] font-semibold">Actividad · últimas {WEEKS} semanas</span>
        <span className="font-mono text-[12px] text-muted-foreground">
          {activeDays} {activeDays === 1 ? 'día activo' : 'días activos'} · {total.toLocaleString('es-ES')} preguntas{best > 0 ? ` · mejor día ${best}` : ''}
        </span>
      </div>
      <div
        className="grid max-w-[520px] grid-flow-col grid-rows-7 gap-[3px]"
        style={{ gridTemplateColumns: `repeat(${WEEKS}, minmax(0, 1fr))` }}
        role="img"
        aria-label={`Mapa de actividad: ${activeDays} días activos en las últimas ${WEEKS} semanas`}
      >
        {cells.map((c, i) => (
          <span
            key={c.key}
            title={c.future ? undefined : c.label}
            className={cn(
              'anim-fade aspect-square rounded-[4px]',
              c.future ? 'opacity-0' : LEVEL_CLASS[level(c.count)],
              c.isToday && 'ring-2 ring-secondary ring-offset-1 ring-offset-background'
            )}
            style={{ animationDelay: `${Math.floor(i / 7) * 22}ms` }}
          />
        ))}
      </div>
      <div className="mt-2.5 flex max-w-[520px] items-center justify-end gap-1.5 text-[11px] text-muted-foreground">
        <span>Menos</span>
        {LEVEL_CLASS.map((c, i) => <span key={i} className={cn('size-3 rounded-[3px]', c)} />)}
        <span>Más</span>
      </div>
    </div>
  );
}
