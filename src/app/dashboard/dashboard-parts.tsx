'use client';

// Piezas de presentación pequeñas y sin estado de la pantalla principal (DashboardApp.tsx).
// Separadas para que DashboardApp.tsx se quede solo con el estado y el flujo del examen.
import { useRef, useState } from 'react';
import type { Question, ExamAttempt } from '@/lib/exam-types';
import AnimatedNumber from '@/components/AnimatedNumber';
import { cn } from '@/lib/utils';
import { ChevronDown } from 'lucide-react';

export function formatDuration(ms: number) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatDate(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' }) +
    ' · ' + d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

export function examComposition(questions: Question[]) {
  const counts = new Map<string, number>();
  questions.forEach(q => counts.set(q.source, (counts.get(q.source) ?? 0) + 1));
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

/** Anima números sueltos («12») y porcentajes («25%»); cualquier otro contenido se muestra tal cual. */
export function AnimValue({ value }: { value: React.ReactNode }) {
  if (typeof value === 'number') return <AnimatedNumber value={value} />;
  if (typeof value === 'string') {
    const m = /^(-?\d+)(%?)$/.exec(value);
    if (m) return <><AnimatedNumber value={Number(m[1])} />{m[2]}</>;
  }
  return <>{value}</>;
}

export function StatBlock({ value, label, className }: { value: React.ReactNode; label: string; className?: string }) {
  return (
    <div className={className}>
      <b className="block text-[24px] font-extrabold leading-none tracking-tight tabular-nums">
        {value === null ? <span className="skeleton inline-block h-[24px] w-14 align-top" aria-label="Cargando" /> : <AnimValue value={value} />}
      </b>
      <span className="mt-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{label}</span>
    </div>
  );
}

/** Cabecera de una sección plegable (<details>): icono, título, resumen de una línea y flecha que gira. */
export function SectionSummary({ icon, title, subtitle }: { icon: React.ReactNode; title: string; subtitle?: React.ReactNode }) {
  return (
    <summary className="flex cursor-pointer list-none items-center gap-3 rounded-xl outline-none marker:content-none focus-visible:ring-[3px] focus-visible:ring-ring/40 group-open:mb-4 [&::-webkit-details-marker]:hidden">
      <span className="flex size-10 flex-none items-center justify-center rounded-xl bg-secondary/10 text-secondary">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] font-extrabold leading-tight tracking-tight">{title}</span>
        {subtitle && <span className="mt-0.5 block truncate text-[12.5px] text-muted-foreground">{subtitle}</span>}
      </span>
      <ChevronDown className="size-5 flex-none text-muted-foreground transition-transform duration-300 group-open:rotate-180" aria-hidden="true" />
    </summary>
  );
}

export function CompositionTags({ composition, className }: { composition: [string, number][]; className?: string }) {
  return (
    <div className={cn('flex flex-wrap gap-1.5', className)}>
      {composition.map(([s, cnt]) => (
        <span key={s} className="rounded-full border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
          {s} <b className="font-mono text-foreground">{cnt}</b>
        </span>
      ))}
    </div>
  );
}

export function TrendChart({ history }: { history: ExamAttempt[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  // Con muchos exámenes la gráfica se apelotona (sobre todo en móvil): por defecto los últimos 20.
  const [range, setRange] = useState<'recent' | 'all'>('recent');
  const all = history.slice().reverse();
  const RECENT = 20;
  const offset = range === 'all' || all.length <= RECENT ? 0 : all.length - RECENT;
  const chrono = all.slice(offset);
  const n = chrono.length;
  if (n < 2) return null;

  const W = 640, H = 220, padL = 34, padR = 14, padT = 16, padB = 28;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const x = (i: number) => padL + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const y = (pct: number) => padT + plotH - (pct / 100) * plotH;

  // La media móvil se calcula sobre todos los exámenes y luego se recorta (así no cambia al filtrar).
  const scores = all.map(e => e.score);
  const windowSize = 5;
  const movingAvg = scores.map((_, i) => {
    const start = Math.max(0, i - windowSize + 1);
    const slice = scores.slice(start, i + 1);
    return slice.reduce((a, b) => a + b, 0) / slice.length;
  }).slice(offset);
  const avgPassMark = Math.round(chrono.reduce((s, e) => s + e.pass_mark, 0) / n);

  const scoreLine = chrono.map((e, i) => `${x(i).toFixed(1)},${y(e.score).toFixed(1)}`).join(' ');
  const avgLine = movingAvg.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');

  const areaPath = `M ${x(0).toFixed(1)},${y(0).toFixed(1)} L ${avgLine.split(' ').join(' L ')} L ${x(n - 1).toFixed(1)},${y(0).toFixed(1)} Z`;

  // Índice del examen más cercano al puntero/dedo (el SVG se escala, así que se convierte a su espacio).
  function indexAt(clientX: number) {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return null;
    const vx = ((clientX - rect.left) / rect.width) * W;
    return Math.max(0, Math.min(n - 1, Math.round(((vx - padL) / plotW) * (n - 1))));
  }
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowLeft') { e.preventDefault(); setHover(h => Math.max(0, (h ?? n) - 1)); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); setHover(h => Math.min(n - 1, (h ?? -1) + 1)); }
    else if (e.key === 'Escape') setHover(null);
  }
  const sel = hover !== null ? chrono[hover] : null;
  const selMoving = hover !== null ? Math.round(movingAvg[hover]) : 0;

  const firstDate = new Date(chrono[0].created_at).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' });
  const lastDate = new Date(chrono[n - 1].created_at).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' });

  // Frase interpretativa: compara la media móvil actual con la nota de corte media
  // y con la de hace unos exámenes, para dar contexto en vez de solo dibujar la línea.
  const insight = (() => {
    const currentAvg = Math.round(movingAvg[movingAvg.length - 1]);
    const diff = currentAvg - avgPassMark;
    const passing = diff >= 0;
    const cushion = Math.abs(diff);

    let trendText = '';
    if (n >= 6) {
      const earlierAvg = Math.round(movingAvg[Math.max(0, movingAvg.length - 6)]);
      const delta = currentAvg - earlierAvg;
      if (delta >= 3) trendText = ` Vas mejorando (+${delta} puntos frente a hace unos exámenes).`;
      else if (delta <= -3) trendText = ` Estás bajando (${delta} puntos frente a hace unos exámenes).`;
      else trendText = ' Vas estable en las últimas semanas.';
    }

    const cushionText = passing
      ? `Tu media de los últimos 5 exámenes (${currentAvg}%) supera la nota de corte media (${avgPassMark}%) por ${cushion} puntos.`
      : `Tu media de los últimos 5 exámenes (${currentAvg}%) está ${cushion} puntos por debajo de la nota de corte media (${avgPassMark}%).`;

    return cushionText + trendText;
  })();

  return (
    <>
      <div className={`mb-3 rounded-2xl border p-3 text-[13px] leading-relaxed ${
        Math.round(movingAvg[movingAvg.length - 1]) >= avgPassMark
          ? 'border-success/50 bg-success/10 text-success'
          : 'border-warning/60 bg-warning/10 text-[#8a5a00]'
      }`}>
        <span className="text-foreground">{insight}</span>
      </div>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13.5px] text-muted-foreground"><strong>Evolución de resultados</strong></p>
        {all.length > RECENT && (
          <div className="flex gap-1 rounded-full border border-border p-0.5" role="group" aria-label="Exámenes mostrados">
            {([['recent', `Últimos ${RECENT}`], ['all', `Todos (${all.length})`]] as const).map(([k, label]) => (
              <button
                key={k} type="button" aria-pressed={range === k} onClick={() => { setRange(k); setHover(null); }}
                className={cn('rounded-full px-2.5 py-1 text-[11.5px] font-semibold transition-colors', range === k ? 'bg-secondary text-secondary-foreground' : 'text-muted-foreground hover:text-foreground')}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="relative">
        <svg
          key={range}
          ref={svgRef}
          className="trend-svg trend-hit outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 rounded-lg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label="Evolución de resultados de los exámenes. Usa las flechas para recorrerlos."
          tabIndex={0}
          onKeyDown={onKeyDown}
          onBlur={() => setHover(null)}
          onPointerMove={e => setHover(indexAt(e.clientX))}
          onPointerDown={e => setHover(indexAt(e.clientX))}
          onPointerLeave={e => { if (e.pointerType === 'mouse') setHover(null); }}
        >
          <defs>
            <linearGradient id="trend-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--violet)" stopOpacity="0.28" />
              <stop offset="100%" stopColor="var(--violet)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 25, 50, 75, 100].map(v => (
            <g key={v}>
              <line className="trend-grid" x1={padL} y1={y(v)} x2={W - padR} y2={y(v)} />
              <text className="trend-axis" x={padL - 6} y={y(v) + 3} textAnchor="end">{v}</text>
            </g>
          ))}
          <path className="anim-area" d={areaPath} fill="url(#trend-area)" stroke="none" />
          <line className="trend-pass-line" x1={padL} y1={y(avgPassMark)} x2={W - padR} y2={y(avgPassMark)} />
          <polyline className="trend-line anim-draw" pathLength={1} points={scoreLine} />
          <polyline className="trend-avg-line anim-draw" pathLength={1} points={avgLine} />
          {hover !== null && (
            <line x1={x(hover)} y1={padT} x2={x(hover)} y2={padT + plotH} stroke="var(--violet)" strokeWidth="1" strokeDasharray="3 3" opacity="0.6" />
          )}
          {chrono.map((e, i) => (
            <circle
              key={e.id}
              className={`trend-dot anim-fade ${e.score >= e.pass_mark ? 'ok' : 'ko'}`}
              style={{ animationDelay: `${600 + Math.min(i, 40) * 15}ms` }}
              cx={x(i)} cy={y(e.score)} r={hover === i ? 7.5 : n <= 25 ? 5.5 : 4}
            />
          ))}
          <text className="trend-axis" x={padL} y={H - 8} textAnchor="start">{firstDate}</text>
          <text className="trend-axis" x={W - padR} y={H - 8} textAnchor="end">{lastDate}</text>
        </svg>
        {sel && hover !== null && (
          <div
            role="status"
            className="pointer-events-none absolute top-1 z-10 w-[168px] -translate-x-1/2 rounded-xl border border-border bg-popover p-2.5 text-[12px] leading-snug shadow-paper-hover"
            style={{ left: `clamp(88px, ${(x(hover) / W) * 100}%, calc(100% - 88px))` }}
          >
            <p className="font-mono text-[11px] text-muted-foreground">{new Date(sel.created_at).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}</p>
            <p className="mt-0.5 text-[15px] font-extrabold">
              {sel.score}% <span className={sel.score >= sel.pass_mark ? 'text-success' : 'text-destructive'}>{sel.score >= sel.pass_mark ? '✓ aprobado' : '✕ por debajo'}</span>
            </p>
            <p className="text-muted-foreground">{sel.correct}/{sel.total} aciertos · corte {sel.pass_mark}%</p>
            <p className="text-muted-foreground">Media móvil {selMoving}%</p>
          </div>
        )}
      </div>
      <div className="trend-legend">
        <span><i className="trend-swatch line" />Nota por examen</span>
        <span><i className="trend-swatch avg" />Media móvil (últimos 5)</span>
        <span><i className="trend-swatch pass" />Nota de corte media ({avgPassMark}%)</span>
      </div>
    </>
  );
}
