import type { NextConfig } from 'next';

const apiOrigin = process.env.API_ORIGIN ?? 'http://localhost:4000';

const nextConfig: NextConfig = {
  // Package workspace dikirim sebagai source TypeScript.
  transpilePackages: ['@knowledge-arch/ui', '@knowledge-arch/mdx-kit'],
  // Browser hanya melihat origin studio; /api/* diteruskan ke API (D-013).
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiOrigin}/:path*` }];
  },
};

export default nextConfig;
