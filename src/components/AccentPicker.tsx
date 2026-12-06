'use client';

import { useEffect, useRef, useState } from 'react';
import { Palette, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ACCENTS, type AccentId } from '@/lib/accent';
import { cn } from '@/lib/utils';

export function AccentSwatches({ accent, onChange, className }: { accent: AccentId; onChange: (id: AccentId) => void; className?: string }) {
  return (
    <div className={cn('flex items-center gap-2', className)} role="radiogroup" aria-label="Color de acento">
      {ACCENTS.map(a => (
        <button
          key={a.id}
          type="button"
          role="radio"
          aria-checked={accent === a.id}
          aria-label={a.label}
          title={a.label}
          onClick={() => onChange(a.id)}
          className="flex size-8 items-center justify-center rounded-full border-2 border-transparent text-white outline-none transition-transform hover:scale-110 focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-95 aria-checked:border-foreground"
          style={{ background: a.swatch }}
        >
          {accent === a.id && <Check className="size-4" strokeWidth={3} aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
}

/** Botón de la cabecera (escritorio) que abre un pequeño panel con los colores de acento. */
export default function AccentPicker({ accent, onChange }: { accent: AccentId; onChange: (id: AccentId) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) { if (!ref.current?.contains(e.target as Node)) setOpen(false); }
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setOpen(false); }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <Button type="button" variant="outline" size="icon" onClick={() => setOpen(o => !o)} title="Color de la aplicación" aria-label="Color de la aplicación" aria-expanded={open}>
        <Palette className="size-4" />
      </Button>
      {open && (
        <div className="anim-menu absolute right-0 top-full z-50 mt-2 rounded-2xl border border-border bg-popover p-3 shadow-paper-lift">
          <p className="mb-2 text-[12px] font-semibold text-muted-foreground">Color de la app</p>
          <AccentSwatches accent={accent} onChange={id => { onChange(id); setOpen(false); }} />
        </div>
      )}
    </div>
  );
}
