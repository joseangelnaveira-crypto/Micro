import { createClient } from '@/lib/supabase/client';
import { wipeAll } from '@/lib/offline/db';
import { drainQueue, hasPendingSync, DOC_CACHE_NAME } from '@/lib/offline/sync';

// Datos de la cuenta que se guardan en el navegador. Las preferencias del dispositivo
// (tema, color de acento, meta diaria) se conservan: no dicen nada de quién estudia.
const USER_STORAGE_KEYS = ['academia_exam_progress_v1', 'academia_achievements_seen'];

/**
 * Cierra sesión y borra lo que la app guardó de esta cuenta en el dispositivo: el banco y las
 * estadísticas para usar sin conexión (IndexedDB), las páginas guardadas por el service worker y
 * el examen a medias. Así, en un ordenador compartido, nadie puede ver tus datos sin conexión.
 * Si quedan exámenes hechos sin conexión sin sincronizar, intenta subirlos antes y, si no puede,
 * pregunta antes de perderlos.
 */
export async function signOutAndClear(redirectTo = '/login'): Promise<void> {
  try {
    if ((await hasPendingSync()) > 0) {
      if (navigator.onLine) await drainQueue();
      const left = await hasPendingSync();
      if (left > 0 && !window.confirm(
        `Tienes ${left} ${left === 1 ? 'examen hecho' : 'exámenes hechos'} sin conexión que todavía no se ha${left === 1 ? '' : 'n'} subido. ` +
        'Si cierras sesión ahora se perderá' + (left === 1 ? '' : 'n') + '. ¿Cerrar sesión igualmente?'
      )) return;
    }
  } catch { /* sin IndexedDB: nada pendiente */ }

  try { await createClient().auth.signOut(); } catch { /* seguimos limpiando igualmente */ }
  try { await wipeAll(); } catch { /* noop */ }
  try {
    if ('caches' in window) {
      const names = await caches.keys();
      await Promise.all(names.filter(n => n === DOC_CACHE_NAME || n.startsWith('academia-docs')).map(n => caches.delete(n)));
    }
  } catch { /* noop */ }
  for (const key of USER_STORAGE_KEYS) {
    try { localStorage.removeItem(key); } catch { /* noop */ }
  }
  window.location.href = redirectTo;
}
