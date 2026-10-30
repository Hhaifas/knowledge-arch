'use client';

import { Button, cn } from '@knowledge-arch/ui/react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ExternalLink, Hammer, Loader2, PanelLeft, PanelRight } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Group, Panel, Separator, usePanelRef } from 'react-resizable-panels';
import { toast } from 'sonner';
import { AppHeader } from '@/components/app-header';
import { api } from '@/lib/api';
import { isSameOrInside } from '@/lib/paths';
import { readerPathFor } from '@/lib/reader-url';
import { Explorer } from './explorer';
import { FileEditor, type EditorMode } from './file-editor';
import { Outline } from './outline';

const READER_URL = process.env.NEXT_PUBLIC_READER_URL ?? 'http://localhost:3001';

function readStored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = window.localStorage.getItem(key);
    return value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

function useBuild(workspaceId: string) {
  const t = useTranslations('header');
  const [watching, setWatching] = useState(false);
  const status = useQuery({
    queryKey: ['build', workspaceId],
    queryFn: () => api.buildStatus(workspaceId),
    enabled: watching,
    refetchInterval: watching ? 2000 : false,
  });
  const request = useMutation({
    mutationFn: () => api.requestBuild(workspaceId),
    onSuccess: () => {
      toast.info(t('buildQueued'));
      setWatching(true);
    },
    onError: (e) => toast.error(t('buildFailed', { message: e.message })),
  });
  const state = status.data?.state;
  useEffect(() => {
    if (!watching || !state) return;
    if (state === 'success') {
      toast.success(t('buildSuccess'));
      setWatching(false);
    } else if (state === 'failed') {
      toast.error(t('buildFailed', { message: status.data?.error?.split('\n')[0] ?? '' }));
      setWatching(false);
    }
  }, [watching, state, status.data?.error, t]);
  return { start: () => request.mutate(), busy: request.isPending || watching };
}

export function WorkspaceView({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const selectedPath = params.get('path');
  const workspace = useQuery({
    queryKey: ['workspace', workspaceId],
    queryFn: () => api.getWorkspace(workspaceId),
  });
  const canWrite = workspace.data ? workspace.data.role !== 'viewer' : false;
  const [mode, setMode] = useState<EditorMode>('split');
  const [content, setContent] = useState('');
  const [explorerOpen, setExplorerOpen] = useState(true);
  const [outlineOpen, setOutlineOpen] = useState(true);
  const explorerPanel = usePanelRef();
  const outlinePanel = usePanelRef();
  const jump = useRef<((line: number) => void) | null>(null);
  const build = useBuild(workspaceId);

  useEffect(
    () => setMode(readStored<EditorMode>('ka:editor-mode', ['source', 'split'], 'split')),
    [],
  );
  const changeMode = (next: EditorMode) => {
    setMode(next);
    try {
      window.localStorage.setItem('ka:editor-mode', next);
    } catch {
      // preferensi saja
    }
  };

  const select = useCallback(
    (path: string | null) => {
      const query = path ? `?path=${encodeURIComponent(path)}` : '';
      router.replace(`${pathname}${query}`, { scroll: false });
    },
    [router, pathname],
  );

  const onMoved = (from: string, to: string) => {
    if (selectedPath && isSameOrInside(selectedPath, from)) {
      select(to + selectedPath.slice(from.length));
    }
  };
  const onDeleted = (path: string) => {
    if (selectedPath && isSameOrInside(selectedPath, path)) select(null);
  };

  const togglePanel = (
    panel: typeof explorerPanel,
    open: boolean,
    setOpen: (v: boolean) => void,
  ) => {
    if (open) panel.current?.collapse();
    else panel.current?.expand();
    setOpen(!open);
  };

  const readerPath = selectedPath ? readerPathFor(selectedPath, content) : null;

  if (workspace.error) {
    return (
      <div className="flex min-h-dvh flex-col">
        <AppHeader />
        <div className="grid flex-1 place-items-center p-6 text-sm">
          {t('common.errorGeneric', { message: workspace.error.message })}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col">
      <AppHeader
        actions={
          <>
            <Button
              variant="ghost"
              size="sm"
              asChild
              className={cn(!readerPath && 'pointer-events-none opacity-50')}
            >
              <a
                href={`${READER_URL}${readerPath ?? '/'}`}
                target="_blank"
                rel="noreferrer"
                aria-disabled={!readerPath}
              >
                <ExternalLink />
                <span className="hidden md:inline">{t('header.openReader')}</span>
              </a>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={!canWrite || build.busy}
              onClick={build.start}
            >
              {build.busy ? <Loader2 className="animate-spin" /> : <Hammer />}
              <span className="hidden md:inline">{t('header.build')}</span>
            </Button>
          </>
        }
      >
        <Link
          href="/"
          className="flex items-center gap-1 rounded-md px-1.5 py-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          title={t('header.back')}
        >
          <ChevronLeft className="size-4" />
        </Link>
        <span className="truncate font-medium">{workspace.data?.name ?? '…'}</span>
        <span className="hidden rounded-sm border border-border px-1.5 py-0.5 font-mono text-xs text-muted-foreground sm:inline">
          main
        </span>
        <div className="ml-auto flex items-center">
          <Button
            variant="ghost"
            size="icon"
            aria-pressed={explorerOpen}
            aria-label={t('explorer.title')}
            onClick={() => togglePanel(explorerPanel, explorerOpen, setExplorerOpen)}
          >
            <PanelLeft />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-pressed={outlineOpen}
            aria-label={t('outline.title')}
            onClick={() => togglePanel(outlinePanel, outlineOpen, setOutlineOpen)}
          >
            <PanelRight />
          </Button>
        </div>
      </AppHeader>

      <Group orientation="horizontal" className="min-h-0 flex-1" id="ka-workspace-layout">
        <Panel
          panelRef={explorerPanel}
          defaultSize="20"
          minSize="12"
          maxSize="40"
          collapsible
          collapsedSize="0"
          onResize={(size) => setExplorerOpen(size.asPercentage > 0)}
          className="bg-surface"
        >
          <Explorer
            workspaceId={workspaceId}
            selectedPath={selectedPath}
            canWrite={canWrite}
            onSelect={select}
            onMoved={onMoved}
            onDeleted={onDeleted}
          />
        </Panel>
        <Separator className="w-px bg-border transition-colors hover:bg-accent data-[separator=active]:bg-accent" />
        <Panel defaultSize="62" minSize="30">
          {selectedPath ? (
            <FileEditor
              key={selectedPath}
              workspaceId={workspaceId}
              path={selectedPath}
              canWrite={canWrite}
              mode={mode}
              onModeChange={changeMode}
              onContentChange={setContent}
              registerJump={(fn) => {
                jump.current = fn;
              }}
            />
          ) : (
            <div className="grid h-full place-items-center p-6 text-center">
              <div>
                <p className="font-medium">{t('editor.noFile')}</p>
                <p className="mt-1 text-sm text-muted-foreground">{t('editor.noFileHint')}</p>
              </div>
            </div>
          )}
        </Panel>
        <Separator className="w-px bg-border transition-colors hover:bg-accent data-[separator=active]:bg-accent" />
        <Panel
          panelRef={outlinePanel}
          defaultSize="18"
          minSize="12"
          maxSize="35"
          collapsible
          collapsedSize="0"
          onResize={(size) => setOutlineOpen(size.asPercentage > 0)}
          className="bg-surface"
        >
          <Outline source={selectedPath ? content : ''} onJump={(line) => jump.current?.(line)} />
        </Panel>
      </Group>
    </div>
  );
}
