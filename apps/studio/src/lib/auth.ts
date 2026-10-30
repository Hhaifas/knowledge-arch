/** Endpoint Better Auth lewat rewrites studio (`/api/auth/*` → API `/auth/*`). */

export interface SessionUser {
  id: string;
  name: string;
  email: string;
}

async function post(path: string, body: unknown): Promise<void> {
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
}

export const auth = {
  signIn: (email: string, password: string) => post('sign-in/email', { email, password }),
  signUp: (name: string, email: string, password: string) =>
    post('sign-up/email', { name, email, password }),
  signOut: () => post('sign-out', {}),
  async getSession(): Promise<SessionUser | null> {
    const res = await fetch('/api/auth/get-session', { credentials: 'same-origin' });
    if (!res.ok) return null;
    const data = (await res.json()) as { user?: SessionUser } | null;
    return data?.user ?? null;
  },
};
