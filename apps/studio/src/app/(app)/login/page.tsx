'use client';

import { Button, Input, Label } from '@knowledge-arch/ui/react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Suspense, useState, type FormEvent } from 'react';
import { auth } from '@/lib/auth';

function LoginForm() {
  const t = useTranslations('auth');
  const router = useRouter();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<'signIn' | 'signUp'>('signIn');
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
      if (mode === 'signUp') await auth.signUp(String(form.get('name') ?? ''), email, password);
      else await auth.signIn(email, password);
      await queryClient.invalidateQueries({ queryKey: ['session'] });
      const next = params.get('next');
      // Hanya path internal (cegah open redirect).
      router.replace(next?.startsWith('/') && !next.startsWith('//') ? next : '/');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPending(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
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
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {t('failed', { message: error })}
        </p>
      ) : null}
      <Button type="submit" variant="primary" disabled={pending}>
        {mode === 'signIn' ? t('signIn') : t('signUp')}
      </Button>
      <button
        type="button"
        className="text-sm text-muted-foreground hover:text-foreground"
        onClick={() => setMode(mode === 'signIn' ? 'signUp' : 'signIn')}
      >
        {mode === 'signIn' ? t('toSignUp') : t('toSignIn')}
      </button>
    </form>
  );
}

export default function LoginPage() {
  const t = useTranslations('auth');
  return (
    <main className="grid min-h-dvh place-items-center bg-surface px-4">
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
