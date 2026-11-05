// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../messages/id.json';
import type * as AuthModule from '@/lib/auth';

const replace = vi.fn();
let search = 'mode=signup';
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock('next/link', () => ({
  default: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const signUp = vi.fn();
const signIn = vi.fn();
vi.mock('@/lib/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof AuthModule>();
  return {
    ...actual,
    auth: {
      ...actual.auth,
      signUp: (...args: unknown[]) => signUp(...args),
      signIn: (...args: unknown[]) => signIn(...args),
      methods: async () => ({
        emailPassword: true,
        magicLink: false,
        github: false,
        google: false,
      }),
    },
  };
});

const { default: LoginPage } = await import('./page');

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="id" messages={messages}>
        <LoginPage />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

async function submit(email: string, password: string) {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Kata sandi'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: /^(Daftar|Masuk)$/ }));
}

beforeEach(() => {
  search = 'mode=signup';
  replace.mockReset();
  signUp.mockReset();
  signIn.mockReset();
});
afterEach(cleanup);

describe('halaman login', () => {
  it('mode daftar: judul "Buat akun" dan tanpa kolom nama', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Buat akun' })).toBeTruthy();
    expect(screen.queryByLabelText('Nama')).toBeNull();
  });

  it('daftar dengan email yang sudah ada + kata sandi benar = langsung masuk', async () => {
    signUp.mockRejectedValue(new Error('USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL'));
    signIn.mockResolvedValue({});
    renderPage();
    await submit('demo@knowledge-arch.local', 'demo-password-123');
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
    expect(signIn).toHaveBeenCalledWith('demo@knowledge-arch.local', 'demo-password-123');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('email sudah ada + kata sandi salah = pindah ke mode Masuk dengan pesan jelas', async () => {
    signUp.mockRejectedValue(new Error('USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL'));
    signIn.mockRejectedValue(new Error('INVALID_EMAIL_OR_PASSWORD'));
    renderPage();
    await submit('demo@knowledge-arch.local', 'salah-sekali');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(messages.auth.errors.userExists);
    expect(alert.textContent).not.toContain('USER_ALREADY_EXISTS');
    expect(screen.getByRole('heading', { level: 1, name: 'Masuk ke Studio' })).toBeTruthy();
    expect(replace).toHaveBeenCalledWith('/login', { scroll: false });
    // Email yang diketik tetap ada untuk dicoba lagi.
    expect((screen.getByLabelText('Email') as HTMLInputElement).value).toBe(
      'demo@knowledge-arch.local',
    );
  });

  it('kata sandi salah saat masuk = pesan ramah, bukan kode', async () => {
    search = '';
    signIn.mockRejectedValue(new Error('INVALID_EMAIL_OR_PASSWORD'));
    renderPage();
    await submit('demo@knowledge-arch.local', 'salah-sekali');
    expect((await screen.findByRole('alert')).textContent).toBe('Email atau kata sandi salah.');
    expect(signUp).not.toHaveBeenCalled();
  });

  it('kode tak dikenal tetap ditampilkan', async () => {
    search = '';
    signIn.mockRejectedValue(new Error('HTTP 502'));
    renderPage();
    await submit('a@b.c', 'kata-sandi-1');
    expect((await screen.findByRole('alert')).textContent).toBe('Gagal: HTTP 502');
  });
});
