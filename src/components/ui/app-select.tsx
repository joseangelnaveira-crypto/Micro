'use client';

import * as React from 'react';
import { ChevronDownIcon } from 'lucide-react';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { cn } from '@/lib/utils';

export type AppSelectOption = { value: string; label: string };

/**
 * Desplegable que en móvil/táctil usa el `<select>` nativo del sistema (selector de rueda/lista
 * a pantalla completa: siempre se puede deslizar, también con listas largas como «Fuente») y en
 * escritorio el desplegable de Radix (shadcn) con el estilo de la app.
 */
export default function AppSelect({
  value, onValueChange, options, label, className,
}: {
  value: string;
  onValueChange: (v: string) => void;
  options: AppSelectOption[];
  /** Nombre accesible del control (la etiqueta visible suele ir aparte). */
  label?: string;
  className?: string;
}) {
  const [native, setNative] = React.useState(false);
  React.useEffect(() => {
    const mq = window.matchMedia('(pointer: coarse), (max-width: 639px)');
    const update = () => setNative(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  if (native) {
    return (
      <div className={cn('relative', className)}>
        <select
          value={value}
          aria-label={label}
          onChange={e => onValueChange(e.target.value)}
          className="h-11 w-full appearance-none truncate rounded-xl border border-input bg-background py-2 pl-3.5 pr-10 text-[16px] text-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25"
        >
          {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <ChevronDownIcon className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 opacity-50" aria-hidden="true" />
      </div>
    );
  }

  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger aria-label={label} className={className}><SelectValue /></SelectTrigger>
      <SelectContent>
        {options.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
