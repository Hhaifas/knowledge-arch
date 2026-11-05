/** Endpoint Better Auth lewat rewrites studio (`/api/auth/*` → API `/auth/*`). */

export interface SessionUser {
  id: string;
  name: string;
  email: string;
}

export interface AuthMethods {
  emailPassword: boolean;
  magicLink: boolean;
  github: boolean;
  google: boolean;
}

async function post<T = unknown>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`/api/auth/${path}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
    throw new Error(data.code ?? data.message ?? `HTTP ${res.status}`);
  }
  return (await res.json().catch(() => null)) as T;
}

/** Kode error Better Auth yang punya pesan ramah di `auth.errors.*`; lainnya → pesan generik. */
const AUTH_ERRORS = {
  USER_ALREADY_EXISTS: 'userExists',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'userExists',
  INVALID_EMAIL_OR_PASSWORD: 'invalidCredentials',
  INVALID_EMAIL: 'invalidEmail',
  PASSWORD_TOO_SHORT: 'passwordTooShort',
  PASSWORD_TOO_LONG: 'passwordTooLong',
  EMAIL_NOT_VERIFIED: 'emailNotVerified',
} as const;

export type AuthErrorKey = (typeof AUTH_ERRORS)[keyof typeof AUTH_ERRORS];

export function authErrorKey(code: string): AuthErrorKey | null {
  return Object.hasOwn(AUTH_ERRORS, code) ? AUTH_ERRORS[code as keyof typeof AUTH_ERRORS] : null;
}

/** Nama tampilan awal dari email: `budi.s@contoh.id` → `budi.s`. */
export function nameFromEmail(email: string): string {
  return email.split('@')[0]?.trim() || email.trim();
}

export const auth = {
  signIn: (email: string, password: string) => post('sign-in/email', { email, password }),
  // Form daftar tanpa kolom nama; Better Auth tetap mewajibkan `name`, jadi pakai bagian depan
  // email (dipakai juga sebagai nama penulis commit, sama seperti cadangan `authorOf` di API).
  signUp: (email: string, password: string) =>
    post('sign-up/email', { name: nameFromEmail(email), email, password }),
  signOut: () => post('sign-out', {}),
  /** Kirim tautan masuk ke email; setelah diklik, browser diarahkan ke `callbackURL`. */
  magicLink: (email: string, callbackURL: string) =>
    post('sign-in/magic-link', { email, callbackURL }),
  /** URL halaman login provider OAuth. */
  social: async (provider: 'github' | 'google', callbackURL: string) =>
    (await post<{ url: string }>('sign-in/social', { provider, callbackURL })).url,
  async methods(): Promise<AuthMethods> {
    const res = await fetch('/api/auth-methods', { credentials: 'same-origin' });
    if (!res.ok) return { emailPassword: true, magicLink: false, github: false, google: false };
    return (await res.json()) as AuthMethods;
  },
  async getSession(): Promise<SessionUser | null> {
    const res = await fetch('/api/auth/get-session', { credentials: 'same-origin' });
    if (!res.ok) return null;
    const data = (await res.json()) as { user?: SessionUser } | null;
    return data?.user ?? null;
  },
};
