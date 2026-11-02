import { APIError, betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { magicLink } from 'better-auth/plugins';
import type { Database } from '../db/client.ts';
import { authSchema } from '../db/schema.ts';
import type { Env } from '../env.ts';
import type { Mailer } from '../mail.ts';

/** Metode login yang aktif (dipakai halaman login studio). */
export function authMethods(env: Env, mailer: Mailer | null) {
  return {
    emailPassword: true,
    magicLink: mailer !== null,
    github: Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET),
    google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
  };
}

/**
 * Better Auth (D-013): email + password, magic link (bila ada pengirim email), dan OAuth
 * GitHub/Google (bila kredensialnya diisi di env). Browser mengakses lewat rewrites studio
 * `/api/auth/*`, yang tiba di sini sebagai `/auth/*`.
 */
export function createAuth(db: Database, env: Env, mailer: Mailer | null = null) {
  const methods = authMethods(env, mailer);
  return betterAuth({
    baseURL: env.BETTER_AUTH_URL,
    basePath: '/auth',
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.STUDIO_ORIGIN],
    database: drizzleAdapter(db, { provider: 'pg', schema: authSchema }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
    },
    socialProviders: {
      ...(methods.github && {
        github: {
          clientId: env.GITHUB_CLIENT_ID ?? '',
          clientSecret: env.GITHUB_CLIENT_SECRET ?? '',
        },
      }),
      ...(methods.google && {
        google: {
          clientId: env.GOOGLE_CLIENT_ID ?? '',
          clientSecret: env.GOOGLE_CLIENT_SECRET ?? '',
        },
      }),
    },
    plugins: [
      magicLink({
        expiresIn: 10 * 60,
        // Hanya hash token yang disimpan di DB.
        storeToken: 'hashed',
        async sendMagicLink({ email, url }) {
          if (!mailer) throw new APIError('BAD_REQUEST', { message: 'Magic link tidak aktif' });
          await mailer.send({
            to: email,
            subject: 'Tautan masuk knowledge-arch Studio',
            text: `Klik tautan berikut untuk masuk (berlaku 10 menit, sekali pakai):\n\n${url}\n\nAbaikan email ini bila Anda tidak memintanya.`,
          });
        },
      }),
    ],
    // Better Auth melewati pemeriksaan origin/callbackURL saat NODE_ENV=test; paksa aktif agar
    // test memverifikasi perilaku yang sama dengan produksi (cegah open redirect).
    advanced: { disableOriginCheck: false },
    telemetry: { enabled: false },
  });
}

export type Auth = ReturnType<typeof createAuth>;
export type AuthUser = Auth['$Infer']['Session']['user'];
