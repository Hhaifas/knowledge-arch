'use client';

import { Button, Input, Label, buttonVariants } from '@knowledge-arch/ui/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Mail } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Suspense, useState, type FormEvent } from 'react';
import { LanguageSwitch } from '@/components/language-switch';
import { auth, authErrorKey } from '@/lib/auth';

function LoginForm() {
  const t = useTranslations('auth');
  const router = useRouter();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  // `?mode=signup` (CTA "Mulai menulis" di landing) langsung membuka form daftar.
  const [mode, setMode] = useState<'signIn' | 'signUp' | 'magic'>(
    params.get('mode') === 'signup' ? 'signUp' : 'signIn',
  );
  const [magicSent, setMagicSent] = useState<string | null>(null);
  const methods = useQuery({
    queryKey: ['auth-methods'],
    queryFn: auth.methods,
    staleTime: 300_000,
  });
  const next = params.get('next');
  // Hanya path internal (cegah open redirect).
  const target = next?.startsWith('/') && !next.startsWith('//') ? next : '/';
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  /** Pesan ramah untuk kode Better Auth; kode tak dikenal tetap ditampilkan apa adanya. */
  const describe = (e: unknown) => {
    const code = e instanceof Error ? e.message : String(e);
    const key = authErrorKey(code);
    return key ? t(`errors.${key}`) : t('failed', { message: code });
  };

  /** Ganti mode masuk/daftar; `mode` di URL diperbarui tanpa menambah riwayat. */
  const switchMode = (nextMode: 'signIn' | 'signUp') => {
    setMode(nextMode);
    // Mode tercermin di URL (dapat dimuat ulang/dibagikan) tanpa menambah riwayat, sehingga
    // tombol Back browser tetap kembali ke halaman sebelumnya (landing).
    const query = new URLSearchParams(params.toString());
    if (nextMode === 'signUp') query.set('mode', 'signup');
    else query.delete('mode');
    const search = query.toString();
    router.replace(search ? `/login?${search}` : '/login', { scroll: false });
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '');
    const password = String(form.get('password') ?? '');
    setPending(true);
    setError(null);
    try {
      if (mode === 'magic') {
        await auth.magicLink(email, `${window.location.origin}${target}`);
        setMagicSent(email);
        setPending(false);
        return;
      }
      if (mode === 'signUp') {
        try {
          await auth.signUp(email, password);
        } catch (e) {
          if (authErrorKey(e instanceof Error ? e.message : '') !== 'userExists') throw e;
          // Email sudah terdaftar: pengguna kemungkinan ingin masuk. Coba masuk dengan data yang
          // sama; bila kata sandi salah, pindah ke mode Masuk dengan penjelasan.
          try {
            await auth.signIn(email, password);
          } catch {
            switchMode('signIn');
            throw e;
          }
        }
      } else {
        await auth.signIn(email, password);
      }
      await queryClient.invalidateQueries({ queryKey: ['session'] });
      router.replace(target);
    } catch (e) {
      setError(describe(e));
      setPending(false);
    }
  };

  const social = async (provider: 'github' | 'google') => {
    setPending(true);
    setError(null);
    try {
      window.location.assign(await auth.social(provider, `${window.location.origin}${target}`));
    } catch (e) {
      setError(describe(e));
      setPending(false);
    }
  };

  if (magicSent) {
    return (
      <div role="status" className="space-y-3 text-sm">
        <Mail className="size-6 text-accent" />
        <p>{t('magicSent', { email: magicSent })}</p>
        <button
          type="button"
          className="text-muted-foreground hover:text-foreground"
          onClick={() => setMagicSent(null)}
        >
          {t('magicAgain')}
        </button>
      </div>
    );
  }

  const providers = (['github', 'google'] as const).filter((p) => methods.data?.[p]);

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="-mt-2 mb-2">
        <h1 className="text-xl font-semibold tracking-tight">
          {mode === 'signUp' ? t('titleSignUp') : t('title')}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {mode === 'signUp' ? t('subtitleSignUp') : t('subtitle')}
        </p>
      </div>
      {providers.length > 0 ? (
        <div className="flex flex-col gap-2">
          {providers.map((provider) => (
            <Button
              key={provider}
              type="button"
              disabled={pending}
              onClick={() => void social(provider)}
            >
              {t(`continueWith.${provider}`)}
            </Button>
          ))}
          <p className="text-center text-xs text-muted-foreground">{t('or')}</p>
        </div>
      ) : null}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="email">{t('email')}</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </div>
      {mode === 'magic' ? null : (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="password">{t('password')}</Label>
          <Input
            id="password"
            name="password"
            type="password"
            minLength={8}
            autoComplete={mode === 'signUp' ? 'new-password' : 'current-password'}
            required
          />
        </div>
      )}
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <Button type="submit" variant="primary" disabled={pending}>
        {mode === 'magic' ? t('sendMagic') : mode === 'signIn' ? t('signIn') : t('signUp')}
      </Button>
      {methods.data?.magicLink && mode !== 'signUp' ? (
        <button
          type="button"
          className="text-sm text-muted-foreground hover:text-foreground"
          onClick={() => setMode(mode === 'magic' ? 'signIn' : 'magic')}
        >
          {mode === 'magic' ? t('usePassword') : t('useMagic')}
        </button>
      ) : null}
      <button
        type="button"
        className="text-sm text-muted-foreground hover:text-foreground"
        onClick={() => {
          setError(null);
          switchMode(mode === 'signUp' ? 'signIn' : 'signUp');
        }}
      >
        {mode === 'signUp' ? t('toSignIn') : t('toSignUp')}
      </button>
    </form>
  );
}

export default function LoginPage() {
  const t = useTranslations('auth');
  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      {/* Jalan keluar yang selalu terlihat: login bisa dicapai dari landing maupun redirect. */}
      <header className="mx-auto flex h-14 w-full max-w-6xl items-center gap-2 px-4">
        <Link
          href="/welcome"
          className={buttonVariants({ size: 'sm', variant: 'ghost' })}
          data-testid="back-to-welcome"
        >
          <ArrowLeft />
          {t('backHome')}
        </Link>
        <div className="ml-auto">
          <LanguageSwitch />
        </div>
      </header>
      <main id="main" className="grid flex-1 place-items-center px-4 pb-14">
        <div className="w-full max-w-sm rounded-lg border border-border bg-background p-6 shadow-md">
          <div className="mb-4">
            <Link
              href="/welcome"
              // Pintasan klik untuk mouse; keyboard/pembaca layar memakai tautan di header.
              aria-hidden="true"
              tabIndex={-1}
              className="grid size-9 place-items-center rounded-lg bg-accent font-bold text-accent-foreground"
            >
              K
            </Link>
          </div>
          <Suspense>
            <LoginForm />
          </Suspense>
        </div>
      </main>
    </div>
  );
}
