'use client';

import { Flag, Flame, Target, Trophy, Star, BookOpen, Zap, Medal, Lock } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Achievement, AchievementIcon } from '@/lib/achievements';

export const ACHIEVEMENT_ICONS: Record<AchievementIcon, React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>> = {
  flag: Flag, flame: Flame, target: Target, trophy: Trophy, star: Star, book: BookOpen, zap: Zap, medal: Medal,
};

export default function Achievements({ items }: { items: Achievement[] }) {
  const done = items.filter(a => a.unlocked).length;
  // Primero los desbloqueados, luego los que están más cerca de conseguirse.
  const sorted = items.slice().sort((a, b) => {
    if (a.unlocked !== b.unlocked) return a.unlocked ? -1 : 1;
    const pa = a.progress ? a.progress.current / a.progress.goal : 0;
    const pb = b.progress ? b.progress.current / b.progress.goal : 0;
    return pb - pa;
  });
  return (
    <div className="mb-5">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <span className="text-[13px] font-semibold">Logros</span>
        <span className="font-mono text-[12px] text-muted-foreground">{done} de {items.length}</span>
      </div>
      <ul className="grid grid-cols-3 gap-2 sm:gap-2.5 lg:grid-cols-5">
        {sorted.map((a, i) => {
          const Icon = ACHIEVEMENT_ICONS[a.icon];
          return (
            <li
              key={a.id}
              className={cn(
                'anim-fade-up flex flex-col items-center gap-1 rounded-2xl border p-2 text-center sm:gap-1.5 sm:p-3',
                a.unlocked ? 'border-warning/50 bg-gradient-to-b from-warning/15 to-transparent' : 'border-border bg-muted/40',
              )}
              style={{ animationDelay: `${Math.min(i, 12) * 40}ms` }}
              title={a.desc}
            >
              <span
                className={cn(
                  'flex size-9 items-center justify-center rounded-full sm:size-11',
                  a.unlocked ? 'bg-gradient-to-br from-warning to-[#F0802B] text-white shadow-[0_8px_18px_-8px_rgba(240,128,43,0.9)]' : 'bg-muted text-muted-foreground',
                )}
              >
                {a.unlocked ? <Icon className="size-5" aria-hidden={true} /> : <Lock className="size-4" aria-hidden={true} />}
              </span>
              <b className={cn('text-[11.5px] leading-tight sm:text-[12.5px]', !a.unlocked && 'text-muted-foreground')}>{a.title}</b>
              <span className="hidden text-[11px] leading-snug text-muted-foreground sm:block">{a.desc}</span>
              {!a.unlocked && a.progress && (
                <span className="mt-auto w-full">
                  <span className="block h-1.5 overflow-hidden rounded-full bg-muted">
                    <span className="anim-bar block h-full rounded-full bg-secondary" style={{ width: `${Math.round((a.progress.current / a.progress.goal) * 100)}%` }} />
                  </span>
                  <span className="mt-0.5 block font-mono text-[10.5px] text-muted-foreground">{a.progress.current}/{a.progress.goal}</span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
