'use client';

// Placa de Petri cuyas colonias van apareciendo según el % del ciclo completado.
// Las posiciones son fijas (deterministas), así que la placa "crece" siempre igual.
const SPOTS: [number, number, number][] = (() => {
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const out: [number, number, number][] = [];
  let guard = 0;
  while (out.length < 28 && guard++ < 500) {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * 32;
    const x = 50 + Math.cos(a) * d, y = 50 + Math.sin(a) * d, r = 2.6 + rnd() * 3.6;
    if (out.every(([ox, oy, or]) => Math.hypot(ox - x, oy - y) > or + r + 1.2)) out.push([x, y, r]);
  }
  return out;
})();

export default function PetriProgress({ pct, className, showLabel = true }: { pct: number; className?: string; showLabel?: boolean }) {
  const p = Math.max(0, Math.min(100, pct));
  // Raíz cuadrada: al principio brotan colonias más deprisa (con un 5 % ya se ven 6-7 y la placa
  // no parece vacía); al final se llena igual. Con algo de progreso, al menos 3.
  const shown = p <= 0 ? 0 : Math.max(3, Math.round(Math.sqrt(p / 100) * SPOTS.length));
  return (
    <svg viewBox="0 0 100 100" className={className} role="img" aria-label={`Placa con el ${Math.round(p)}% del ciclo completado`}>
      <circle cx="50" cy="50" r="46" fill="color-mix(in srgb, var(--violet) 8%, transparent)" stroke="color-mix(in srgb, var(--violet) 35%, transparent)" strokeWidth="3" />
      <circle cx="50" cy="50" r="40" fill="none" stroke="color-mix(in srgb, var(--violet) 18%, transparent)" strokeWidth="1" />
      {SPOTS.slice(0, shown).map(([x, y, r], i) => (
        <circle
          key={i} cx={x} cy={y} r={r}
          fill={i % 3 === 0 ? 'var(--amber)' : i % 3 === 1 ? 'var(--colony)' : 'var(--violet)'}
          opacity={0.9}
          className="anim-colony"
          style={{ animationDelay: `${i * 45}ms`, transformOrigin: `${x}px ${y}px` }}
        />
      ))}
      {showLabel && (
        <text
          x="50" y="50" textAnchor="middle" dominantBaseline="central"
          fontSize="19" fontWeight="800"
          fill="var(--foreground)" stroke="var(--card)" strokeWidth="5" paintOrder="stroke"
          style={{ fontVariantNumeric: 'tabular-nums' }}
        >
          {Math.round(p)}%
        </text>
      )}
    </svg>
  );
}
