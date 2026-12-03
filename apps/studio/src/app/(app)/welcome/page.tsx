import { buttonVariants, cn } from '@knowledge-arch/ui/react';
import { ArrowRight, FileCode2, GitBranch, History, Network, Search, Users } from 'lucide-react';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { LanguageSwitch } from '@/components/language-switch';
import { DocsMenu } from '@/components/landing/docs-menu';
import { PublicOverview } from '@/components/landing/public-overview';
import { hasSessionCookie } from '@/lib/session-cookie';

const FEATURES = [
  { id: 'editor', Icon: FileCode2 },
  { id: 'mermaid', Icon: Network },
  { id: 'branches', Icon: GitBranch },
  { id: 'history', Icon: History },
  { id: 'collab', Icon: Users },
  { id: 'search', Icon: Search },
] as const;

const STEPS = ['write', 'review', 'publish'] as const;

/**
 * Landing publik (SPEC 6) dan pintu masuk dokumentasi (D-065): tombol ke situs Docusaurus yang
 * sudah terbit, statistik publik di section kedua, dan jalan ke Studio. Pengguna yang sudah login
 * juga bisa membukanya (tombol Beranda di Studio); tombol masuk lalu menjadi "Buka Studio".
 */
export default async function WelcomePage() {
  const t = await getTranslations('landing');
  const signedIn = hasSessionCookie(await cookies());
  const studio = signedIn
    ? { href: '/', header: t('openStudio'), cta: t('openStudio') }
    : { href: '/login', header: t('signIn'), cta: t('cta') };

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-10 border-b border-border bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4">
          <span className="flex items-center gap-2 text-sm font-semibold tracking-tight">
            <span
              aria-hidden="true"
              className="grid size-6 place-items-center rounded-md bg-accent text-xs font-bold text-accent-foreground"
            >
              K
            </span>
            knowledge-arch
          </span>
          <nav aria-label={t('navLabel')} className="ml-auto flex items-center gap-2">
            <LanguageSwitch />
            <DocsMenu variant="compact" />
            <Link href={studio.href} className={buttonVariants({ size: 'sm', variant: 'ghost' })}>
              {studio.header}
            </Link>
          </nav>
        </div>
      </header>

      <main id="main" className="flex-1">
        <section className="relative overflow-hidden border-b border-border">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 -top-40 mx-auto h-80 max-w-3xl rounded-full bg-accent/20 blur-3xl"
          />
          <div className="relative mx-auto max-w-3xl px-4 py-20 text-center sm:py-28">
            <p className="mb-4 inline-flex rounded-full border border-border bg-surface px-3 py-1 text-xs text-muted-foreground">
              {t('badge')}
            </p>
            <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
              {t('title')}
            </h1>
            <p className="mx-auto mt-5 max-w-2xl text-lg text-pretty text-muted-foreground">
              {t('subtitle')}
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link
                href={studio.href}
                className={cn(buttonVariants({ variant: 'primary' }), 'h-10 px-5 text-sm')}
              >
                {studio.cta}
                <ArrowRight />
              </Link>
              <DocsMenu variant="hero" />
            </div>
          </div>
        </section>

        <PublicOverview signedIn={signedIn} />

        <section
          id="features"
          aria-labelledby="features-title"
          className="mx-auto max-w-6xl px-4 py-16"
        >
          <h2 id="features-title" className="text-2xl font-semibold tracking-tight">
            {t('featuresTitle')}
          </h2>
          <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ id, Icon }) => (
              <li
                key={id}
                className="rounded-lg border border-border bg-surface p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md motion-reduce:transform-none"
              >
                <Icon aria-hidden="true" className="size-5 text-accent" />
                <h3 className="mt-3 font-medium">{t(`features.${id}.title`)}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{t(`features.${id}.body`)}</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="steps-title" className="border-t border-border bg-surface">
          <div className="mx-auto max-w-6xl px-4 py-16">
            <h2 id="steps-title" className="text-2xl font-semibold tracking-tight">
              {t('stepsTitle')}
            </h2>
            <ol className="mt-8 grid gap-6 md:grid-cols-3">
              {STEPS.map((id, index) => (
                <li key={id} className="flex gap-4">
                  <span
                    aria-hidden="true"
                    className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-subtle text-sm font-semibold text-accent"
                  >
                    {index + 1}
                  </span>
                  <div>
                    <h3 className="font-medium">{t(`steps.${id}.title`)}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">{t(`steps.${id}.body`)}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-6 text-xs text-muted-foreground">
          <span>knowledge-arch</span>
          <span>{t('footer')}</span>
        </div>
      </footer>
    </div>
  );
}
