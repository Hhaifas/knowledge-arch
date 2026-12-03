'use client';

import { cn } from '@knowledge-arch/ui/react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, Download } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { AppHeader } from '@/components/app-header';
import { api } from '@/lib/api';
import { MembersSection } from './members-section';
import { RemoteSection } from './remote-section';
import { SiteSection } from './site-section';
import { TokensSection } from './tokens-section';

const SECTIONS = ['site', 'members', 'tokens', 'remote'] as const;
type Section = (typeof SECTIONS)[number];

/** Settings workspace (SPEC 5.4 no. 14): situs (navbar/footer/sidebar/domain), member, token. */
export function SettingsView({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations('settings');
  const [section, setSection] = useState<Section>('site');
  const workspace = useQuery({
    queryKey: ['workspace', workspaceId],
    queryFn: () => api.getWorkspace(workspaceId),
  });
  const role = workspace.data?.role;
  const canManage = role === 'owner' || role === 'admin';
  const visible = SECTIONS.filter((s) => s !== 'tokens' || canManage);

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader>
        <Link
          href={`/w/${workspaceId}`}
          className="flex items-center gap-1 rounded-md px-1.5 py-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          title={t('back')}
          aria-label={t('back')}
        >
          <ChevronLeft className="size-4" />
        </Link>
        <span className="truncate font-medium">{workspace.data?.name ?? '…'}</span>
        <h1 className="text-sm font-normal text-muted-foreground">
          <span aria-hidden="true">/ </span>
          {t('title')}
        </h1>
      </AppHeader>
      <main
        id="main"
        className="mx-auto grid w-full max-w-5xl flex-1 gap-6 px-4 py-8 md:grid-cols-[180px_1fr]"
      >
        <nav aria-label={t('title')} className="flex gap-1 md:flex-col">
          {visible.map((s) => (
            <button
              key={s}
              type="button"
              aria-current={section === s}
              onClick={() => setSection(s)}
              className={cn(
                'rounded-md px-2.5 py-1.5 text-left text-sm text-muted-foreground hover:bg-muted hover:text-foreground',
                section === s && 'bg-muted font-medium text-foreground',
              )}
            >
              {t(`section.${s}`)}
            </button>
          ))}
          <a
            href={api.exportUrl(workspaceId)}
            className="mt-auto flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Download className="size-4" />
            {t('export')}
          </a>
        </nav>
        <div className="min-w-0">
          {!role ? (
            <p className="text-sm text-muted-foreground">{t('loading')}</p>
          ) : section === 'site' ? (
            <SiteSection workspaceId={workspaceId} canEdit={canManage} />
          ) : section === 'members' ? (
            <MembersSection workspaceId={workspaceId} myRole={role} />
          ) : section === 'remote' ? (
            <RemoteSection workspaceId={workspaceId} myRole={role} />
          ) : (
            <TokensSection workspaceId={workspaceId} myRole={role} />
          )}
        </div>
      </main>
    </div>
  );
}
