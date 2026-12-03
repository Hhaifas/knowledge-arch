import { NextResponse, type NextRequest } from 'next/server';
import { hasSessionCookie } from '@/lib/session-cookie';

/**
 * Arahkan pengguna tanpa cookie sesi ke /login. Ini hanya kenyamanan UX: otorisasi
 * sesungguhnya selalu dicek API di setiap endpoint (RBAC).
 */
export function proxy(request: NextRequest) {
  const hasSession = hasSessionCookie(request.cookies);
  const { pathname } = request.nextUrl;
  // Landing publik untuk semua orang; pengguna yang login kembali ke sini lewat tombol Beranda
  // (D-065), jadi /welcome tidak lagi dialihkan ke dashboard.
  if (pathname === '/welcome') return NextResponse.next();
  if (!hasSession && pathname === '/') {
    return NextResponse.redirect(new URL('/welcome', request.url));
  }
  if (!hasSession) {
    const url = new URL('/login', request.url);
    url.searchParams.set('next', pathname + request.nextUrl.search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  // Lewati login, preview, API (rewrites), aset Next, dan file statis.
  matcher: ['/((?!login|preview-frame|api|_next|favicon\\.ico|.*\\..*).*)'],
};
