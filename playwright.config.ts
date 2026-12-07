import { defineConfig } from '@playwright/test';

// Prueba de humo de la app: usa el Edge/Chrome ya instalado (no descarga navegadores).
// Necesita en .env.local: E2E_EMAIL y E2E_PASSWORD de un usuario aprobado (de pruebas).
// Por defecto arranca `npm run dev` en el puerto 3000. Con E2E_BASE_URL (p. ej. un
// `next start -p 3001` tras `npm run build`) prueba ese servidor, que ya debe estar en marcha:
// sirve para comprobar el build de producción, cuya política de seguridad (CSP) es más estricta.
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3000';

export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  retries: 0,
  workers: 1, // todas las pruebas usan el mismo usuario: en serie
  use: {
    baseURL,
    channel: 'msedge',
    headless: true,
  },
  webServer: process.env.E2E_BASE_URL ? undefined : {
    command: 'npm run dev',
    url: 'http://localhost:3000/login',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
