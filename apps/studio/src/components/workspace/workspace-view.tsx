'use client';

import { Button } from '@knowledge-arch/ui/react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, PanelLeft, PanelRight } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Group, Panel, Separator, usePanelRef } from 'react-resizable-panels';
import { AppHeader } from '@/components/app-header';
import { useBuild } from '@/hooks/use-build';
import { DEFAULT_BRANCH, api } from '@/lib/api';
import { branchFromQuery } from '@/lib/branches';
import { dirname, isSameOrInside } from '@/lib/paths';
import { readerPathFor } from '@/lib/reader-url';
import { BranchMenu } from './branch-menu';
import { CommandPalette, type PaletteActions } from './command-palette';
import { Explorer, type NameDialog } from './explorer';
import {
  EDITOR_MODES,
  FileEditor,
  type EditorActions,
  type EditorMode,
  type Inspect,
} from './file-editor';
import { HeaderActions } from './header-actions';
import { PublishDialog } from './publish-dialog';
import { SearchDialog } from './search-dialog';
import { SIDE_TABS, SidePanel, type SideTab } from './side-panel';

function readStored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = window.localStorage.getItem(key);
    return value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

function store(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // preferensi saja
  }
}

export function WorkspaceView({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const selectedPath = params.get('path');
  const branch = branchFromQuery(params.get('branch'));
  const workspace = useQuery({
    queryKey: ['workspace', workspaceId],
    queryFn: () => api.getWorkspace(workspaceId),
  });
  const canWrite = workspace.data ? workspace.data.role !== 'viewer' : false;
  const [mode, setMode] = useState<EditorMode>('split');
  const [content, setContent] = useState('');
  const [dirty, setDirty] = useState(false);
  const [explorerOpen, setExplorerOpen] = useState(true);
  const [sideOpen, setSideOpen] = useState(true);
  const [sideTab, setSideTab] = useState<SideTab>('outline');
  const [inspect, setInspect] = useState<Inspect>(null);
  const [activeComment, setActiveComment] = useState<string | null>(params.get('comment'));
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [pendingJump, setPendingJump] = useState<{ path: string; line: number } | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [newBranchOpen, setNewBranchOpen] = useState(false);
  const [createRequest, setCreateRequest] = useState<(NameDialog & { nonce: number }) | null>(null);
  const explorerPanel = usePanelRef();
  const sidePanel = usePanelRef();
  const editorActions = useRef<EditorActions | null>(null);
  const build = useBuild(workspaceId);

  useEffect(() => {
    setMode(readStored<EditorMode>('ka:editor-mode', EDITOR_MODES, 'split'));
    setSideTab(readStored<SideTab>('ka:side-tab', SIDE_TABS, 'outline'));
  }, []);
  const changeMode = (next: EditorMode) => {
    setMode(next);
    setInspect(null);
    store('ka:editor-mode', next);
  };
  const changeSideTab = (next: SideTab) => {
    setSideTab(next);
    store('ka:side-tab', next);
  };

  const navigate = useCallback(
    (next: { path?: string | null; branch?: string }) => {
      const query = new URLSearchParams();
      const nextBranch = next.branch ?? branch;
      const nextPath = next.path === undefined ? selectedPath : next.path;
      if (nextBranch !== DEFAULT_BRANCH) query.set('branch', nextBranch);
      if (nextPath) query.set('path', nextPath);
      const text = query.toString();
      setInspect(null);
      setActiveComment(null);
      router.replace(`${pathname}${text ? `?${text}` : ''}`, { scroll: false });
    },
    [router, pathname, branch, selectedPath],
  );
  const select = useCallback((path: string | null) => navigate({ path }), [navigate]);
  const switchBranch = useCallback((name: string) => navigate({ branch: name }), [navigate]);

  const onMoved = (from: string, to: string) => {
    if (selectedPath && isSameOrInside(selectedPath, from)) {
      select(to + selectedPath.slice(from.length));
    }
  };
  const onDeleted = (path: string) => {
    if (selectedPath && isSameOrInside(selectedPath, path)) select(null);
  };

  const setPanel = (panel: typeof explorerPanel, open: boolean, setOpen: (v: boolean) => void) => {
    if (open) panel.current?.expand();
    else panel.current?.collapse();
    setOpen(open);
  };
  const showSide = (tab: SideTab) => {
    changeSideTab(tab);
    setPanel(sidePanel, true, setSideOpen);
  };

  const registerActions = useCallback((actions: EditorActions | null) => {
    editorActions.current = actions;
  }, []);
  const getActions = useCallback(() => editorActions.current, []);
  const openComment = useCallback((id: string) => {
    setActiveComment(id);
    showSide('comments'); // showSide hanya memakai setter state dan ref panel (stabil)
  }, []);
  // Tautan dari kotak masuk mention: `?comment=<id>` membuka tab Komentar.
  const commentParam = params.get('comment');
  useEffect(() => {
    if (commentParam) openComment(commentParam);
  }, [commentParam, openComment]);

  const newEntry = (kind: NameDialog['kind']) =>
    setCreateRequest({
      kind,
      dir: selectedPath ? dirname(selectedPath) || 'docs' : 'docs',
      nonce: Date.now(),
    });

  const paletteActions: PaletteActions = {
    openFile: select,
    newFile: () => newEntry('file'),
    newFolder: () => newEntry('folder'),
    switchBranch,
    newBranch: () => setNewBranchOpen(true),
    publish: () => setPublishOpen(true),
    setMode: changeMode,
    showHistory: () => showSide('history'),
    toggleExplorer: () => setPanel(explorerPanel, !explorerOpen, setExplorerOpen),
    togglePanel: () => setPanel(sidePanel, !sideOpen, setSideOpen),
    build: build.start,
    search: () => setSearchOpen(true),
    showProblems: () => showSide('problems'),
    exportZip: () => window.location.assign(api.exportUrl(workspaceId, branch)),
    settings: () => router.push(`/w/${workspaceId}/settings`),
  };

  // Hasil pencarian: buka file, lalu lompat ke baris setelah editor siap.
  const openSearchHit = (path: string, line: number | null) => {
    select(path);
    if (line) setPendingJump({ path, line });
  };
  useEffect(() => {
    if (!pendingJump || pendingJump.path !== selectedPath) return;
    let tries = 0;
    const timer = setInterval(() => {
      const actions = editorActions.current;
      tries++;
      if (actions || tries > 50) {
        clearInterval(timer);
        setPendingJump(null);
        // Satu frame lagi agar isi editor sudah terpasang.
        if (actions) requestAnimationFrame(() => actions.jump(pendingJump.line));
      }
    }, 100);
    return () => clearInterval(timer);
  }, [pendingJump, selectedPath]);

  // Ctrl/Cmd+K (palette) dan Ctrl/Cmd+Shift+F (cari di dokumen) di mana pun, termasuk editor.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (event.shiftKey && key === 'f') {
        event.preventDefault();
        event.stopPropagation();
        setSearchOpen(true);
        return;
      }
      if (event.shiftKey || key !== 'k') return;
      event.preventDefault();
      event.stopPropagation();
      setPaletteOpen((open) => !open);
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, []);

  const readerPath =
    selectedPath && branch === DEFAULT_BRANCH ? readerPathFor(selectedPath, content) : null;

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
          <HeaderActions
            workspaceId={workspaceId}
            branch={branch}
            canWrite={canWrite}
            build={build}
            readerPath={readerPath}
            onPalette={() => setPaletteOpen(true)}
            onSearch={() => setSearchOpen(true)}
            onPublish={() => setPublishOpen(true)}
          />
        }
      >
        <Link
          href="/"
          className="flex items-center gap-1 rounded-md px-1.5 py-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          title={t('header.back')}
          aria-label={t('header.back')}
        >
          <ChevronLeft className="size-4" />
        </Link>
        <span className="truncate font-medium">{workspace.data?.name ?? '…'}</span>
        <BranchMenu
          workspaceId={workspaceId}
          branch={branch}
          canWrite={canWrite}
          onSwitch={switchBranch}
          createOpen={newBranchOpen}
          onCreateOpenChange={setNewBranchOpen}
          onPublish={() => setPublishOpen(true)}
        />
        <div className="ml-auto flex items-center">
          <Button
            variant="ghost"
            size="icon"
            aria-pressed={explorerOpen}
            aria-label={t('explorer.title')}
            onClick={() => setPanel(explorerPanel, !explorerOpen, setExplorerOpen)}
          >
            <PanelLeft />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-pressed={sideOpen}
            aria-label={t('side.title')}
            onClick={() => setPanel(sidePanel, !sideOpen, setSideOpen)}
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
            key={branch}
            workspaceId={workspaceId}
            branch={branch}
            createRequest={createRequest}
            selectedPath={selectedPath}
            canWrite={canWrite}
            onSelect={select}
            onMoved={onMoved}
            onDeleted={onDeleted}
          />
        </Panel>
        <Separator className="w-px bg-border transition-colors hover:bg-accent data-[separator=active]:bg-accent" />
        <Panel defaultSize="60" minSize="30">
          <main id="main" tabIndex={-1} className="h-full min-h-0 outline-none">
            {selectedPath ? (
              <FileEditor
                key={`${branch}:${selectedPath}`}
                workspaceId={workspaceId}
                branch={branch}
                path={selectedPath}
                canWrite={canWrite}
                mode={mode}
                inspect={inspect}
                onCloseInspect={() => setInspect(null)}
                onDirtyChange={setDirty}
                onModeChange={changeMode}
                onContentChange={setContent}
                registerActions={registerActions}
                onCommentClick={openComment}
              />
            ) : (
              <div className="grid h-full place-items-center p-6 text-center">
                <div>
                  <p className="font-medium">{t('editor.noFile')}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{t('editor.noFileHint')}</p>
                </div>
              </div>
            )}
          </main>
        </Panel>
        <Separator className="w-px bg-border transition-colors hover:bg-accent data-[separator=active]:bg-accent" />
        <Panel
          panelRef={sidePanel}
          defaultSize="20"
          minSize="14"
          maxSize="40"
          collapsible
          collapsedSize="0"
          onResize={(size) => setSideOpen(size.asPercentage > 0)}
          className="bg-surface"
        >
          <SidePanel
            workspaceId={workspaceId}
            branch={branch}
            selectedPath={selectedPath}
            content={content}
            canWrite={canWrite}
            role={workspace.data?.role}
            tab={sideTab}
            onTabChange={changeSideTab}
            inspect={inspect}
            onInspectChange={setInspect}
            actions={getActions}
            activeComment={activeComment}
            onActiveCommentChange={setActiveComment}
            onOpen={openSearchHit}
          />
        </Panel>
      </Group>

      <SearchDialog
        open={searchOpen}
        onOpenChange={setSearchOpen}
        workspaceId={workspaceId}
        branch={branch}
        onOpen={openSearchHit}
      />
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        workspaceId={workspaceId}
        branch={branch}
        canWrite={canWrite}
        hasFile={selectedPath !== null}
        actions={paletteActions}
      />
      {branch !== DEFAULT_BRANCH ? (
        <PublishDialog
          workspaceId={workspaceId}
          branch={branch}
          open={publishOpen}
          onOpenChange={setPublishOpen}
          unsavedChanges={dirty}
          onPublished={({ branchDeleted }) => {
            build.watch();
            if (branchDeleted) switchBranch(DEFAULT_BRANCH);
          }}
        />
      ) : null}
    </div>
  );
}
