'use client';

import { useEffect, useRef, useState } from 'react';

// Cuenta desde el valor anterior hasta el nuevo con easing. Espera a estar visible en pantalla
// (así no gasta la animación dentro de un desplegable cerrado). Respeta prefers-reduced-motion
// (en ese caso salta directo al valor final).
export default function AnimatedNumber({ value, duration = 800 }: { value: number; duration?: number }) {
  // Empieza en 0 (no en el valor final): antes se veía el número, saltaba a 0 al aparecer en
  // pantalla y volvía a contar. Con movimiento reducido salta al valor en cuanto se ve.
  const [shown, setShown] = useState(0);
  const [visible, setVisible] = useState(false);
  const fromRef = useRef(0);
  const firstRef = useRef(true);
  const spanRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = spanRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setVisible(true); return; }
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) { setVisible(true); io.disconnect(); }
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const from = firstRef.current ? 0 : fromRef.current;
    firstRef.current = false;
    if (reduce || from === value) { setShown(value); fromRef.current = value; return; }

    let raf = 0;
    const start = performance.now();
    function tick(now: number) {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const current = Math.round(from + (value - from) * eased);
      setShown(current);
      fromRef.current = current;
      if (t < 1) raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration, visible]);

  return <span ref={spanRef}>{shown}</span>;
}
