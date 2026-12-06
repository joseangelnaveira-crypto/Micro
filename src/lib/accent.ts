// Color de acento elegible. Los valores de cada paleta viven en globals.css (body[data-accent=...]);
// aquí solo la lista, los colores de muestra y la persistencia.
export const ACCENT_KEY = 'academia_accent';

export const ACCENTS = [
  { id: 'violeta', label: 'Violeta', swatch: '#6A43F0' },
  { id: 'azul', label: 'Azul', swatch: '#1F6FEB' },
  { id: 'verde', label: 'Verde', swatch: '#0B7F57' },
  { id: 'rosa', label: 'Rosa', swatch: '#D6336C' },
] as const;

export type AccentId = (typeof ACCENTS)[number]['id'];

export function isAccent(v: unknown): v is AccentId {
  return ACCENTS.some(a => a.id === v);
}

export function applyAccent(id: AccentId) {
  if (id === 'violeta') document.body.removeAttribute('data-accent');
  else document.body.setAttribute('data-accent', id);
}

export function loadAccent(): AccentId {
  try {
    const v = localStorage.getItem(ACCENT_KEY);
    return isAccent(v) ? v : 'violeta';
  } catch { return 'violeta'; }
}

export function saveAccent(id: AccentId) {
  try { localStorage.setItem(ACCENT_KEY, id); } catch { /* noop */ }
}
