'use client';

import { useEffect } from 'react';
import { X } from 'lucide-react';

export type ToastItem = { id: number; title: string; body?: string; icon?: React.ReactNode };

function Toast({ item, onDismiss }: { item: ToastItem; onDismiss: (id: number) => void }) {
  useEffect(() => {
    const t = setTimeout(() => onDismiss(item.id), 5200);
    return () => clearTimeout(t);
  }, [item.id, onDismiss]);
  return (
    <div role="status" className="anim-toast pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border border-border bg-card p-3.5 pr-2.5 text-card-foreground shadow-paper-lift">
      <span className="tile-icon !size-10 !rounded-xl bg-gradient-to-br from-warning to-[#F0802B] text-white">{item.icon}</span>
      <div className="min-w-0 flex-1 pt-0.5">
        <p className="text-[14px] font-extrabold leading-tight">{item.title}</p>
        {item.body && <p className="mt-0.5 text-[12.5px] leading-snug text-muted-foreground">{item.body}</p>}
      </div>
      <button type="button" onClick={() => onDismiss(item.id)} aria-label="Cerrar aviso" className="flex size-7 flex-none items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50">
        <X className="size-4" />
      </button>
    </div>
  );
}

export default function Toaster({ toasts, onDismiss }: { toasts: ToastItem[]; onDismiss: (id: number) => void }) {
  if (toasts.length === 0) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[72px] z-[90] flex flex-col items-center gap-2 px-3">
      {toasts.map(t => <Toast key={t.id} item={t} onDismiss={onDismiss} />)}
    </div>
  );
}
