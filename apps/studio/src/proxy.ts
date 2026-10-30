import { NextResponse, type NextRequest } from 'next/server';

// Cookie sesi Better Auth (dengan prefiks __Secure- di HTTPS).
const SESSION_COOKIES = ['better-auth.session_token', '__Secure-better-auth.session_token'];

/**
 * Arahkan pengguna tanpa cookie sesi ke /login. Ini hanya kenyamanan UX: otorisasi
 * sesungguhnya selalu dicek API di setiap endpoint (RBAC).
 */
export function proxy(request: NextRequest) {
  const hasSession = SESSION_COOKIES.some((name) => request.cookies.has(name));
  if (!hasSession) {
    const url = new URL('/login', request.url);
    const next = request.nextUrl.pathname + request.nextUrl.search;
    if (next !== '/') url.searchParams.set('next', next);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  // Lewati login, preview, API (rewrites), aset Next, dan file statis.
  matcher: ['/((?!login|preview-frame|api|_next|favicon\\.ico|.*\\..*).*)'],
};
