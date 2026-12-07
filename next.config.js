/** @type {import('next').NextConfig} */

// Cabeceras de seguridad para todas las páginas.
// - frame-ancestors / X-Frame-Options: nadie puede incrustar la app en un <iframe> (clickjacking).
// - CSP: scripts, estilos y fuentes solo de la propia app; datos solo de la app y de Supabase.
//   Next.js mete scripts en línea para hidratar, por eso 'unsafe-inline' (sin nonce); en desarrollo
//   además necesita 'unsafe-eval' para el refresco en caliente.
const isDev = process.env.NODE_ENV !== 'production';
let supabaseOrigin = 'https://*.supabase.co';
try {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) supabaseOrigin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin;
} catch { /* se queda el comodín */ }
const supabaseWs = supabaseOrigin.replace(/^https:/, 'wss:');

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' ${supabaseOrigin} ${supabaseWs}${isDev ? ' ws: http://localhost:*' : ''}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

module.exports = nextConfig;
