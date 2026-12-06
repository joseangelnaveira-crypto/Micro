'use client';

import { useEffect, useState } from 'react';

// Confeti CSS puro, sin librería. Se dispara por un trigger y auto-expira a los 4 s.
// Los colores salen del acento activo + los de estado, para que combine con el tema.
// Respeta prefers-reduced-motion via globals.css (.confetti-piece { display:none }).
export default function Confetti({ trigger, count = 70 }: { trigger: unknown; count?: number }) {
  const [pieces, setPieces] = useState<React.ReactNode[]>([]);

  useEffect(() => {
    if (!trigger) return;
    const css = getComputedStyle(document.body);
    const colors = [
      css.getPropertyValue('--violet').trim() || '#6A43F0',
      css.getPropertyValue('--colony').trim() || '#1B7A50',
      css.getPropertyValue('--amber').trim() || '#F4A340',
      '#FF7AD9',
      '#3DD6FF',
    ];
    const items = Array.from({ length: count }).map((_, i) => {
      const left = Math.random() * 100;
      const delay = Math.random() * 0.5;
      const duration = 2.4 + Math.random() * 1.6;
      const color = colors[Math.floor(Math.random() * colors.length)];
      const rotate = Math.random() * 360;
      const width = 8 + Math.random() * 6;
      const height = 10 + Math.random() * 8;
      const drift = (Math.random() - 0.5) * 160;
      return (
        <span
          key={i}
          className="confetti-piece"
          style={{
            left: `${left}%`,
            background: color,
            width: `${width}px`,
            height: `${height}px`,
            transform: `rotate(${rotate}deg)`,
            animationDuration: `${duration}s`,
            animationDelay: `${delay}s`,
            ['--drift' as string]: `${drift}px`,
          }}
        />
      );
    });
    setPieces(items);
    const t = setTimeout(() => setPieces([]), 4200);
    return () => clearTimeout(t);
  }, [trigger, count]);

  return <>{pieces}</>;
}
