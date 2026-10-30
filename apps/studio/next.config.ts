import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const apiOrigin = process.env.API_ORIGIN ?? 'http://localhost:4000';
const isDev = process.env.NODE_ENV !== 'production';
// Studio dan preview disajikan dari origin berbeda (D-029).
const studioOrigin = process.env.STUDIO_ORIGIN ?? 'http://localhost:3002';
const previewOrigin = process.env.NEXT_PUBLIC_PREVIEW_ORIGIN ?? 'http://127.0.0.1:3002';

/**
 * Halaman preview berjalan di iframe sandbox dari origin terpisah (D-029), sehingga kode MDX
 * tidak bisa membaca cookie, storage, atau DOM studio. CSP ini lapisan tambahan: hanya
 * studio yang boleh menyematkannya, dan tidak ada fetch ke luar. `unsafe-eval` dibutuhkan
 * untuk mengevaluasi MDX di browser.
 */
const previewCsp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self'${isDev ? ' ws: http://localhost:*' : ''}`,
  `frame-ancestors 'self' ${studioOrigin}`,
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');

const nextConfig: NextConfig = {
  // Package workspace dikirim sebagai source TypeScript.
  transpilePackages: ['@knowledge-arch/ui', '@knowledge-arch/mdx-kit'],
  // Dev server Next memblokir aset /_next dari host lain; izinkan host origin preview.
  allowedDevOrigins: [new URL(previewOrigin).hostname],
  // Browser hanya melihat origin studio; /api/* diteruskan ke API (D-013).
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiOrigin}/:path*` }];
  },
  async headers() {
    return [
      {
        source: '/preview-frame',
        headers: [{ key: 'Content-Security-Policy', value: previewCsp }],
      },
      {
        source: '/:path((?!preview-frame).*)',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ];
  },
};

export default createNextIntlPlugin('./src/i18n/request.ts')(nextConfig);
