'use client';

import { Button, Input, Label } from '@knowledge-arch/ui/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Suspense, useState, type FormEvent } from 'react';
import { auth } from '@/lib/auth';

function LoginForm() {
  const t = useTranslations('auth');
  const router = useRouter();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<'signIn' | 'signUp' | 'magic'>('signIn');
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
      if (mode === 'signUp') await auth.signUp(String(form.get('name') ?? ''), email, password);
      else await auth.signIn(email, password);
      await queryClient.invalidateQueries({ queryKey: ['session'] });
      router.replace(target);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPending(false);
    }
  };

  const social = async (provider: 'github' | 'google') => {
    setPending(true);
    setError(null);
    try {
      window.location.assign(await auth.social(provider, `${window.location.origin}${target}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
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
      {mode === 'signUp' ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="name">{t('name')}</Label>
          <Input id="name" name="name" autoComplete="name" required />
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
          {t('failed', { message: error })}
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
        onClick={() => setMode(mode === 'signUp' ? 'signIn' : 'signUp')}
      >
        {mode === 'signUp' ? t('toSignIn') : t('toSignUp')}
      </button>
    </form>
  );
}

export default function LoginPage() {
  const t = useTranslations('auth');
  return (
    <main id="main" className="grid min-h-dvh place-items-center bg-surface px-4">
      <div className="w-full max-w-sm rounded-lg border border-border bg-background p-6 shadow-md">
        <div className="mb-6">
          <span
            aria-hidden="true"
            className="mb-4 grid size-9 place-items-center rounded-lg bg-accent font-bold text-accent-foreground"
          >
            K
          </span>
          <h1 className="text-xl font-semibold tracking-tight">{t('title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('subtitle')}</p>
        </div>
        <Suspense>
          <LoginForm />
        </Suspense>
      </div>
    </main>
  );
}
