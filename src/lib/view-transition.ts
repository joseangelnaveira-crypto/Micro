import { flushSync } from 'react-dom';

/**
 * Ejecuta un cambio de estado con un fundido suave entre la pantalla anterior y la nueva
 * (View Transitions API). Si el navegador no la soporta o el usuario pidió menos movimiento,
 * ejecuta el cambio directamente.
 */
export function withTransition(update: () => void) {
  if (typeof document === 'undefined') { update(); return; }
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!doc.startViewTransition || reduce) { update(); return; }
  try {
    doc.startViewTransition(() => { flushSync(update); });
  } catch {
    update();
  }
}
