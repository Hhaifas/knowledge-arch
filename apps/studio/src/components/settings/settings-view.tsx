'use client';

import { Button, Input, Label, cn } from '@knowledge-arch/ui/react';
import type { SiteConfig } from '@knowledge-arch/mdx-kit/site-config';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  Copy,
  Download,
  KeyRound,
  Plus,
  Trash2,
  UserPlus,
} from 'lucide-react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { AppHeader } from '@/components/app-header';
import { useSession } from '@/components/user-menu';
import { ApiError, api, type Role } from '@/lib/api';
import { RemoteSection } from './remote-section';

const SECTIONS = ['site', 'members', 'tokens', 'remote'] as const;
type Section = (typeof SECTIONS)[number];
const ROLES: Role[] = ['owner', 'admin', 'editor', 'viewer'];
const TOKEN_ROLES = ['viewer', 'editor', 'admin'] as const;

type LinkItem = { label: string; href: string };
type NavItem = LinkItem & { position: 'left' | 'right' };

const fieldClass =
  'h-8 rounded-md border border-border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return typeof error.body.message === 'string'
      ? error.body.message
      : (error.body.error ?? error.message);
  }
  return (error as Error).message;
}

function Card({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-lg border border-border bg-surface p-4">
      <h2 className="text-sm font-semibold">{title}</h2>
      {description ? <p className="mt-0.5 text-xs text-muted-foreground">{description}</p> : null}
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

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

function SiteSection({ workspaceId, canEdit }: { workspaceId: string; canEdit: boolean }) {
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

function MembersSection({ workspaceId, myRole }: { workspaceId: string; myRole: Role }) {
  const t = useTranslations('settings.members');
  const tr = useTranslations('dashboard.role');
  const queryClient = useQueryClient();
  const { data: me } = useSession();
  const query = useQuery({
    queryKey: ['members', workspaceId],
    queryFn: () => api.members(workspaceId),
  });
  const canManage = myRole === 'owner' || myRole === 'admin';
  const assignable = ROLES.filter((r) => r !== 'owner' || myRole === 'owner');
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['members', workspaceId] });
  const onError = (error: Error) => {
    const code = error instanceof ApiError ? error.body.error : '';
    const reason = error instanceof ApiError ? error.body.reason : '';
    toast.error(
      code === 'user_not_found'
        ? t('userNotFound')
        : code === 'member_exists'
          ? t('exists')
          : code === 'last_owner'
            ? t('lastOwner')
            : reason === 'owner_only'
              ? t('ownerOnly')
              : errorMessage(error),
    );
  };
  const add = useMutation({
    mutationFn: (input: { email: string; role: Role }) => api.addMember(workspaceId, input),
    onSuccess: () => {
      toast.success(t('added'));
      void refresh();
    },
    onError,
  });
  const update = useMutation({
    mutationFn: (input: { userId: string; role: Role }) =>
      api.updateMember(workspaceId, input.userId, input.role),
    onSuccess: () => void refresh(),
    onError,
  });
  const remove = useMutation({
    mutationFn: (userId: string) => api.removeMember(workspaceId, userId),
    onSuccess: () => void refresh(),
    onError,
  });

  const onAdd = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    add.mutate({ email: String(form.get('email') ?? ''), role: String(form.get('role')) as Role });
    event.currentTarget.reset();
  };

  return (
    <div className="space-y-4">
      {canManage ? (
        <Card title={t('add')} description={t('addHint')}>
          <form onSubmit={onAdd} className="flex flex-wrap gap-2">
            <Input
              name="email"
              type="email"
              required
              placeholder={t('emailPlaceholder')}
              aria-label={t('email')}
              className="min-w-48 flex-1"
            />
            <select name="role" defaultValue="editor" aria-label={t('role')} className={fieldClass}>
              {assignable.map((r) => (
                <option key={r} value={r}>
                  {tr(r)}
                </option>
              ))}
            </select>
            <Button type="submit" variant="primary" disabled={add.isPending}>
              <UserPlus />
              {t('addButton')}
            </Button>
          </form>
        </Card>
      ) : null}
      <Card title={t('title')}>
        <ul className="divide-y divide-border">
          {(query.data?.members ?? []).map((m) => {
            const self = m.userId === me?.id;
            const editable = canManage && (m.role !== 'owner' || myRole === 'owner');
            return (
              <li
                key={m.userId}
                className="flex flex-wrap items-center gap-2 py-2"
                data-testid="member-row"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {m.name}{' '}
                    {self ? (
                      <span className="text-xs text-muted-foreground">({t('you')})</span>
                    ) : null}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">{m.email}</p>
                </div>
                <select
                  aria-label={t('roleOf', { name: m.name })}
                  value={m.role}
                  disabled={!editable || update.isPending}
                  onChange={(e) =>
                    update.mutate({ userId: m.userId, role: e.target.value as Role })
                  }
                  className={fieldClass}
                >
                  {(editable ? assignable : ROLES).map((r) => (
                    <option key={r} value={r}>
                      {tr(r)}
                    </option>
                  ))}
                </select>
                {editable || self ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={self ? t('leave') : t('remove', { name: m.name })}
                    title={self ? t('leave') : t('remove', { name: m.name })}
                    onClick={() => {
                      if (
                        window.confirm(
                          self ? t('confirmLeave') : t('confirmRemove', { name: m.name }),
                        )
                      ) {
                        remove.mutate(m.userId);
                      }
                    }}
                  >
                    <Trash2 />
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}

function TokensSection({ workspaceId, myRole }: { workspaceId: string; myRole: Role }) {
  const t = useTranslations('settings.tokens');
  const tr = useTranslations('dashboard.role');
  const format = useFormatter();
  const queryClient = useQueryClient();
  const [secret, setSecret] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['tokens', workspaceId],
    queryFn: () => api.tokens(workspaceId),
  });
  const rank = { viewer: 0, editor: 1, admin: 2, owner: 3 } as const;
  const create = useMutation({
    mutationFn: (input: {
      name: string;
      role: (typeof TOKEN_ROLES)[number];
      expiresInDays: number | null;
    }) => api.createToken(workspaceId, input),
    onSuccess: (result) => {
      setSecret(result.token);
      void queryClient.invalidateQueries({ queryKey: ['tokens', workspaceId] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api.revokeToken(workspaceId, id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['tokens', workspaceId] }),
    onError: (error) => toast.error(errorMessage(error)),
  });

  const onCreate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const days = Number(form.get('expires'));
    create.mutate({
      name: String(form.get('name') ?? ''),
      role: String(form.get('role')) as (typeof TOKEN_ROLES)[number],
      expiresInDays: days > 0 ? days : null,
    });
    event.currentTarget.reset();
  };
  const date = (iso: string | null) =>
    iso ? format.dateTime(new Date(iso), { dateStyle: 'medium' }) : '—';

  return (
    <div className="space-y-4">
      <Card title={t('create')} description={t('createHint')}>
        <form onSubmit={onCreate} className="flex flex-wrap gap-2">
          <Input
            name="name"
            required
            maxLength={80}
            placeholder={t('name')}
            aria-label={t('name')}
            className="min-w-40 flex-1"
          />
          <select name="role" defaultValue="editor" aria-label={t('role')} className={fieldClass}>
            {TOKEN_ROLES.filter((r) => rank[r] <= rank[myRole]).map((r) => (
              <option key={r} value={r}>
                {tr(r)}
              </option>
            ))}
          </select>
          <select name="expires" defaultValue="90" aria-label={t('expires')} className={fieldClass}>
            {[30, 90, 365, 0].map((d) => (
              <option key={d} value={d}>
                {d ? t('days', { count: d }) : t('never')}
              </option>
            ))}
          </select>
          <Button type="submit" variant="primary" disabled={create.isPending}>
            <KeyRound />
            {t('createButton')}
          </Button>
        </form>
        {secret ? (
          <div
            role="status"
            className="space-y-1.5 rounded-md border border-warning/50 bg-warning/10 p-2"
          >
            <p className="text-xs">{t('copyOnce')}</p>
            <div className="flex items-center gap-1.5">
              <code
                className="min-w-0 flex-1 truncate rounded bg-background px-2 py-1 font-mono text-xs"
                data-testid="token-secret"
              >
                {secret}
              </code>
              <Button
                size="sm"
                onClick={() =>
                  void navigator.clipboard.writeText(secret).then(() => toast.success(t('copied')))
                }
              >
                <Copy />
                {t('copy')}
              </Button>
            </div>
          </div>
        ) : null}
      </Card>
      <Card title={t('title')}>
        {(query.data?.tokens ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <ul className="divide-y divide-border">
            {(query.data?.tokens ?? []).map((tok) => (
              <li key={tok.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate font-medium">{tok.name}</span>
                <span className="text-xs text-muted-foreground">{tr(tok.role)}</span>
                <span className="text-xs text-muted-foreground">
                  {t('expiresAt', { date: date(tok.expiresAt) })} ·{' '}
                  {t('lastUsed', { date: date(tok.lastUsedAt) })}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    window.confirm(t('confirmRevoke', { name: tok.name })) && revoke.mutate(tok.id)
                  }
                >
                  {t('revoke')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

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
