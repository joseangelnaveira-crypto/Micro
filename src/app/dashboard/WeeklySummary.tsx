'use client';

import { useMemo } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ActivityRow } from './actions';
import { dayKey } from './ActivityMap';
import { AnimValue } from './dashboard-parts';

type Metrics = { exams: number; questions: number; accuracy: number | null; activeDays: number; avgScore: number | null };

function metricsFor(rows: ActivityRow[]): Metrics {
  const days = new Set<string>();
  let questions = 0, correct = 0, scoreSum = 0, scored = 0;
  for (const r of rows) {
    days.add(dayKey(new Date(r.created_at)));
    questions += r.total ?? 0;
    correct += r.correct ?? 0;
    if (typeof r.score === 'number') { scoreSum += r.score; scored++; }
  }
  return {
    exams: rows.length,
    questions,
    accuracy: questions > 0 ? Math.round((correct / questions) * 100) : null,
    activeDays: days.size,
    avgScore: scored > 0 ? Math.round(scoreSum / scored) : null,
  };
}

function Delta({ now, before, unit = '' }: { now: number | null; before: number | null; unit?: string }) {
  if (now === null || before === null) return <span className="text-[11px] text-muted-foreground">sin comparar</span>;
  const d = now - before;
  const Icon = d > 0 ? ArrowUpRight : d < 0 ? ArrowDownRight : Minus;
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-[11.5px] font-semibold', d > 0 ? 'text-success' : d < 0 ? 'text-destructive' : 'text-muted-foreground')}>
      <Icon className="size-3.5" aria-hidden="true" />
      {d > 0 ? '+' : ''}{d}{unit} <span className="font-normal text-muted-foreground">vs. anterior</span>
    </span>
  );
}

/** Resumen de los últimos 7 días frente a los 7 anteriores. */
export default function WeeklySummary({ rows }: { rows: ActivityRow[] }) {
  const { cur, prev } = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const thisFrom = new Date(start); thisFrom.setDate(start.getDate() - 6);
    const prevFrom = new Date(start); prevFrom.setDate(start.getDate() - 13);
    const curRows: ActivityRow[] = [], prevRows: ActivityRow[] = [];
    for (const r of rows) {
      const t = new Date(r.created_at).getTime();
      if (t >= thisFrom.getTime()) curRows.push(r);
      else if (t >= prevFrom.getTime()) prevRows.push(r);
    }
    return { cur: metricsFor(curRows), prev: metricsFor(prevRows) };
  }, [rows]);

  const tiles: { label: string; value: React.ReactNode; node: React.ReactNode }[] = [
    { label: 'preguntas', value: cur.questions, node: <Delta now={cur.questions} before={prev.questions} /> },
    { label: 'días activos', value: <><AnimValue value={cur.activeDays} />/7</>, node: <Delta now={cur.activeDays} before={prev.activeDays} /> },
    { label: '% de acierto', value: cur.accuracy === null ? '–' : `${cur.accuracy}%`, node: <Delta now={cur.accuracy} before={prev.accuracy} unit=" pts" /> },
    { label: 'nota media', value: cur.avgScore === null ? '–' : `${cur.avgScore}%`, node: <Delta now={cur.avgScore} before={prev.avgScore} unit=" pts" /> },
  ];

  return (
    <div className="mb-5">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <span className="text-[13px] font-semibold">Esta semana</span>
        <span className="text-[12px] tabular-nums text-muted-foreground">
          {cur.exams} {cur.exams === 1 ? 'examen' : 'exámenes'} en los últimos 7 días
        </span>
      </div>
      {cur.exams === 0 ? (
        <p className="rounded-2xl border border-dashed border-border p-4 text-[13.5px] text-muted-foreground">
          Todavía no has hecho ningún examen en los últimos 7 días. Con uno corto de 10 preguntas ya empiezas la semana.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {tiles.map((t, i) => (
            <div key={t.label} className="anim-fade-up rounded-2xl border border-border bg-gradient-to-br from-secondary/[0.07] to-transparent p-3.5" style={{ animationDelay: `${i * 60}ms` }}>
              <b className="block text-[24px] font-extrabold leading-none tracking-tight tabular-nums"><AnimValue value={t.value} /></b>
              <span className="mt-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{t.label}</span>
              <div className="mt-1.5">{t.node}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
