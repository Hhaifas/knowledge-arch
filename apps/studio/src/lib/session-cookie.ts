/** Cookie sesi Better Auth (dengan prefiks __Secure- di HTTPS). */
export const SESSION_COOKIES = [
  'better-auth.session_token',
  '__Secure-better-auth.session_token',
] as const;

/**
 * Ada cookie sesi atau tidak. Hanya untuk UX (redirect, label tombol): sesi yang sudah
 * kedaluwarsa tetap terlihat "ada"; otorisasi sesungguhnya selalu dicek API.
 */
export function hasSessionCookie(cookies: { has(name: string): boolean }): boolean {
  return SESSION_COOKIES.some((name) => cookies.has(name));
}
