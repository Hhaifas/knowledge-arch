'use client';

import { Button, Input, Label, cn } from '@knowledge-arch/ui/react';
import type { SiteConfig } from '@knowledge-arch/mdx-kit/site-config';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Card, errorMessage, fieldClass } from './shared';

type LinkItem = { label: string; href: string };
type NavItem = LinkItem & { position: 'left' | 'right' };

/** Daftar tautan yang bisa ditambah, dihapus, dan diurutkan (builder navbar/footer). */
function LinkList<T extends LinkItem>({
  items,
  onChange,
  make,
  disabled,
  extra,
}: {
  items: T[];
  onChange(items: T[]): void;
  make(): T;
  disabled: boolean;
  extra?: (item: T, update: (patch: Partial<T>) => void) => ReactNode;
}) {
  const t = useTranslations('settings.site');
  const set = (i: number, patch: Partial<T>) =>
    onChange(items.map((item, j) => (j === i ? { ...item, ...patch } : item)));
  const move = (i: number, step: number) => {
    const next = [...items];
    const [item] = next.splice(i, 1);
    if (item) next.splice(i + step, 0, item);
    onChange(next);
  };
  return (
    <div className="space-y-1.5">
      {items.map((item, i) => (
        <div key={i} className="flex flex-wrap items-center gap-1.5" data-testid="link-row">
          <input
            aria-label={t('label')}
            placeholder={t('label')}
            value={item.label}
            disabled={disabled}
            onChange={(e) => set(i, { label: e.target.value } as Partial<T>)}
            className={cn(fieldClass, 'w-36')}
          />
          <input
            aria-label={t('href')}
            placeholder={t('hrefPlaceholder')}
            value={item.href}
            disabled={disabled}
            onChange={(e) => set(i, { href: e.target.value } as Partial<T>)}
            className={cn(fieldClass, 'min-w-40 flex-1')}
          />
          {extra?.(item, (patch) => set(i, patch))}
          <Button
            size="icon"
            variant="ghost"
            disabled={disabled || i === 0}
            onClick={() => move(i, -1)}
            aria-label={t('up')}
          >
            <ArrowUp />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            disabled={disabled || i === items.length - 1}
            onClick={() => move(i, 1)}
            aria-label={t('down')}
          >
            <ArrowDown />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            disabled={disabled}
            onClick={() => onChange(items.filter((_, j) => j !== i))}
            aria-label={t('remove')}
          >
            <Trash2 />
          </Button>
        </div>
      ))}
      <Button
        size="sm"
        variant="ghost"
        disabled={disabled || items.length >= 10}
        onClick={() => onChange([...items, make()])}
      >
        <Plus />
        {t('addLink')}
      </Button>
    </div>
  );
}

/** Konfigurasi situs Reader: judul/domain, navbar, footer, sidebar. */
export function SiteSection({ workspaceId, canEdit }: { workspaceId: string; canEdit: boolean }) {
  const t = useTranslations('settings.site');
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['site-config', workspaceId],
    queryFn: () => api.siteConfig(workspaceId),
  });
  const [config, setConfig] = useState<SiteConfig | null>(null);
  useEffect(() => {
    if (query.data && config === null) setConfig((query.data.config as SiteConfig | null) ?? {});
  }, [query.data, config]);

  const save = useMutation({
    mutationFn: (next: SiteConfig) =>
      api.saveSiteConfig(workspaceId, { config: next, baseSha: query.data?.sha ?? null }),
    onSuccess: async () => {
      toast.success(t('saved'));
      await queryClient.invalidateQueries({ queryKey: ['site-config', workspaceId] });
      await queryClient.invalidateQueries({ queryKey: ['problems', workspaceId] });
    },
    onError: (error) => toast.error(t('saveFailed', { message: errorMessage(error) })),
  });

  if (query.isPending || config === null)
    return <p className="text-sm text-muted-foreground">{t('loading')}</p>;
  const disabled = !canEdit || save.isPending;
  const navbar = { items: [] as NavItem[], ...config.navbar };
  const footer = {
    style: 'light' as const,
    links: [] as { title: string; items: LinkItem[] }[],
    ...config.footer,
  };
  const sidebar = { hideable: true, autoCollapseCategories: false, ...config.sidebar };
  const text = (value: string) => (value.trim() ? value : undefined);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    // Buang field kosong agar berkas tetap ringkas.
    const clean: SiteConfig = {
      ...(config.title && { title: config.title }),
      ...(config.tagline && { tagline: config.tagline }),
      ...(config.url && { url: config.url }),
      ...((navbar.title || navbar.items.length > 0) && { navbar }),
      ...((footer.copyright || footer.links.length > 0 || footer.style !== 'light') && { footer }),
      ...(config.sidebar && { sidebar }),
    };
    save.mutate(clean);
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {query.data?.error ? (
        <p
          role="alert"
          className="rounded-md border border-danger/40 bg-danger/10 p-2 text-xs text-danger"
        >
          {t('invalidFile')}
        </p>
      ) : null}
      <Card title={t('general')} description={t('generalHint')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="site-title">{t('title')}</Label>
            <Input
              id="site-title"
              value={config.title ?? ''}
              disabled={disabled}
              maxLength={80}
              onChange={(e) => setConfig({ ...config, title: text(e.target.value) })}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="site-url">{t('domain')}</Label>
            <Input
              id="site-url"
              value={config.url ?? ''}
              disabled={disabled}
              placeholder={t('domainPlaceholder')}
              onChange={(e) => setConfig({ ...config, url: text(e.target.value) })}
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="site-tagline">{t('tagline')}</Label>
            <Input
              id="site-tagline"
              value={config.tagline ?? ''}
              disabled={disabled}
              maxLength={160}
              onChange={(e) => setConfig({ ...config, tagline: text(e.target.value) })}
            />
          </div>
        </div>
      </Card>
      <Card title={t('navbar')} description={t('linkHint')}>
        <div className="space-y-1">
          <Label htmlFor="nav-title">{t('navbarTitle')}</Label>
          <Input
            id="nav-title"
            value={navbar.title ?? ''}
            disabled={disabled}
            placeholder={config.title ?? 'knowledge-arch'}
            onChange={(e) =>
              setConfig({ ...config, navbar: { ...navbar, title: text(e.target.value) } })
            }
          />
        </div>
        <LinkList<NavItem>
          items={navbar.items}
          disabled={disabled}
          make={() => ({ label: '', href: '', position: 'left' })}
          onChange={(items) => setConfig({ ...config, navbar: { ...navbar, items } })}
          extra={(item, update) => (
            <select
              aria-label={t('position')}
              value={item.position}
              disabled={disabled}
              onChange={(e) => update({ position: e.target.value as NavItem['position'] })}
              className={fieldClass}
            >
              <option value="left">{t('left')}</option>
              <option value="right">{t('right')}</option>
            </select>
          )}
        />
      </Card>
      <Card title={t('footer')}>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <div className="space-y-1">
            <Label htmlFor="footer-copyright">{t('copyright')}</Label>
            <Input
              id="footer-copyright"
              value={footer.copyright ?? ''}
              disabled={disabled}
              maxLength={200}
              onChange={(e) =>
                setConfig({ ...config, footer: { ...footer, copyright: text(e.target.value) } })
              }
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="footer-style">{t('style')}</Label>
            <select
              id="footer-style"
              value={footer.style}
              disabled={disabled}
              onChange={(e) =>
                setConfig({
                  ...config,
                  footer: { ...footer, style: e.target.value as 'light' | 'dark' },
                })
              }
              className={cn(fieldClass, 'w-full')}
            >
              <option value="light">{t('light')}</option>
              <option value="dark">{t('dark')}</option>
            </select>
          </div>
        </div>
        {footer.links.map((group, g) => (
          <div key={g} className="space-y-1.5 rounded-md border border-border p-2">
            <div className="flex items-center gap-1.5">
              <input
                aria-label={t('groupTitle')}
                placeholder={t('groupTitle')}
                value={group.title}
                disabled={disabled}
                onChange={(e) => {
                  const links = footer.links.map((x, j) =>
                    j === g ? { ...x, title: e.target.value } : x,
                  );
                  setConfig({ ...config, footer: { ...footer, links } });
                }}
                className={cn(fieldClass, 'flex-1 font-medium')}
              />
              <Button
                size="icon"
                variant="ghost"
                disabled={disabled}
                aria-label={t('removeGroup')}
                onClick={() =>
                  setConfig({
                    ...config,
                    footer: { ...footer, links: footer.links.filter((_, j) => j !== g) },
                  })
                }
              >
                <Trash2 />
              </Button>
            </div>
            <LinkList<LinkItem>
              items={group.items}
              disabled={disabled}
              make={() => ({ label: '', href: '' })}
              onChange={(items) => {
                const links = footer.links.map((x, j) => (j === g ? { ...x, items } : x));
                setConfig({ ...config, footer: { ...footer, links } });
              }}
            />
          </div>
        ))}
        <Button
          size="sm"
          variant="ghost"
          disabled={disabled || footer.links.length >= 4}
          onClick={() =>
            setConfig({
              ...config,
              footer: { ...footer, links: [...footer.links, { title: '', items: [] }] },
            })
          }
        >
          <Plus />
          {t('addGroup')}
        </Button>
      </Card>
      <Card title={t('sidebar')}>
        {(['hideable', 'autoCollapseCategories'] as const).map((key) => (
          <label key={key} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={sidebar[key]}
              disabled={disabled}
              onChange={(e) =>
                setConfig({ ...config, sidebar: { ...sidebar, [key]: e.target.checked } })
              }
            />
            {t(key)}
          </label>
        ))}
      </Card>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{t('commitHint')}</p>
        <Button type="submit" variant="primary" disabled={disabled}>
          {t('save')}
        </Button>
      </div>
    </form>
  );
}
