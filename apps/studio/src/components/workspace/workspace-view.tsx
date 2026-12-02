'use client';

import { Button, cn } from '@knowledge-arch/ui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChartColumn,
  ChevronLeft,
  ExternalLink,
  Hammer,
  Loader2,
  PanelLeft,
  PanelRight,
  Rocket,
  Search,
  Settings,
  TextSearch,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Group, Panel, Separator, usePanelRef } from 'react-resizable-panels';
import { toast } from 'sonner';
import { AppHeader } from '@/components/app-header';
import { DEFAULT_BRANCH, api, type BuildStatus } from '@/lib/api';
import { branchFromQuery } from '@/lib/branches';
import { dirname, isDocument, isSameOrInside } from '@/lib/paths';
import { READER_URL, readerPathFor, readerSiteUrl } from '@/lib/reader-url';
import { BranchMenu } from './branch-menu';
import { BuildStatusBadge } from './build-status';
import { CommandPalette, type PaletteActions } from './command-palette';
import { Explorer, type NameDialog } from './explorer';
import {
  EDITOR_MODES,
  FileEditor,
  type EditorActions,
  type EditorMode,
  type Inspect,
} from './file-editor';
import { CommentsPanel } from './comments-panel';
import { FrontmatterPanel } from './frontmatter-panel';
import { HistoryPanel } from './history-panel';
import { Outline } from './outline';
import { ProblemsPanel, useProblems } from './problems-panel';
import { PublishDialog } from './publish-dialog';
import { SearchDialog } from './search-dialog';

// Situs hasil build workspace, bukan dev server reader (D-054).

const SIDE_TABS = ['outline', 'properties', 'history', 'comments', 'problems'] as const;
type SideTab = (typeof SIDE_TABS)[number];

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

const isBuildActive = (status: BuildStatus | undefined) =>
  status?.state === 'queued' || status?.state === 'building';

function useBuild(workspaceId: string) {
  const t = useTranslations('header');
  const queryClient = useQueryClient();
  const [watching, setWatching] = useState(false);
  // Toast hanya untuk build yang terlihat berjalan sejak dipantau, bukan status lama di cache.
  const sawActive = useRef(false);
  const idlePolls = useRef(0);
  // Selalu diambil: status build terakhir tampil di header dan menentukan tombol reader.
  const status = useQuery({
    queryKey: ['build', workspaceId],
    queryFn: () => api.buildStatus(workspaceId),
    refetchInterval: (query) => (watching || isBuildActive(query.state.data) ? 2000 : false),
  });
  const request = useMutation({
    mutationFn: () => api.requestBuild(workspaceId),
    onSuccess: (result) => {
      toast.info(t('buildQueued'));
      queryClient.setQueryData(['build', workspaceId], result);
      sawActive.current = true;
      setWatching(true);
    },
    onError: (e) => toast.error(t('buildFailed', { message: e.message })),
  });
  const data = status.data;
  useEffect(() => {
    if (!watching || !data) return;
    if (isBuildActive(data)) {
      sawActive.current = true;
      return;
    }
    if (!sawActive.current) {
      // Build yang dipicu server (publish) belum terlihat: tunggu beberapa polling saja.
      idlePolls.current += 1;
      if (idlePolls.current > 5) setWatching(false);
      return;
    }
    if (data.state === 'success') toast.success(t('buildSuccess'));
    if (data.state === 'failed') {
      toast.error(t('buildFailed', { message: data.error?.split('\n')[0] ?? '' }));
    }
    setWatching(false);
  }, [watching, data, status.dataUpdatedAt, t]);
  return {
    status: data,
    start: () => request.mutate(),
    /** Pantau build yang sudah dipicu di server (mis. setelah publish). */
    watch: () => {
      sawActive.current = false;
      idlePolls.current = 0;
      setWatching(true);
      void queryClient.invalidateQueries({ queryKey: ['build', workspaceId] });
    },
    busy: request.isPending || isBuildActive(data) || (watching && sawActive.current),
  };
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
  const problemCount = useProblems(workspaceId, branch).data?.problems.length ?? 0;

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
  const isDoc = selectedPath !== null && isDocument(selectedPath);
  const hasSite = Boolean(build.status?.siteBuiltAt);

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
              onClick={() => setPaletteOpen(true)}
              title="Ctrl+K"
              aria-label={`${t('palette.title')} Ctrl K`}
              aria-keyshortcuts="Control+K"
            >
              <Search />
              <kbd className="hidden font-mono text-[11px] text-muted-foreground lg:inline">
                Ctrl K
              </kbd>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSearchOpen(true)}
              title="Ctrl+Shift+F"
              aria-label={t('search.title')}
              data-testid="search-open"
            >
              <TextSearch />
            </Button>
            {branch !== DEFAULT_BRANCH ? (
              <Button
                variant="primary"
                size="sm"
                disabled={!canWrite}
                onClick={() => setPublishOpen(true)}
                data-testid="publish-open"
              >
                <Rocket />
                <span className="hidden md:inline">{t('branches.publish')}</span>
              </Button>
            ) : null}
            {hasSite ? (
              <Button
                variant="ghost"
                size="sm"
                asChild
                className={cn(!readerPath && 'pointer-events-none opacity-50')}
              >
                <a
                  href={readerSiteUrl(READER_URL, workspaceId, readerPath)}
                  target="_blank"
                  rel="noreferrer"
                  aria-disabled={!readerPath}
                  data-testid="open-reader"
                >
                  <ExternalLink />
                  <span className="hidden md:inline">{t('header.openReader')}</span>
                </a>
              </Button>
            ) : (
              // Span pembungkus: tombol disabled tidak memicu hover, jadi title ditaruh di luar.
              <span title={t('header.noBuild')} className="inline-flex">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled
                  aria-describedby="open-reader-hint"
                  data-testid="open-reader"
                >
                  <ExternalLink />
                  <span className="hidden md:inline">{t('header.openReader')}</span>
                </Button>
                <span id="open-reader-hint" className="sr-only">
                  {t('header.noBuild')}
                </span>
              </span>
            )}
            <BuildStatusBadge status={build.status} />
            <Button
              variant="ghost"
              size="sm"
              disabled={!canWrite || build.busy}
              onClick={build.start}
            >
              {build.busy ? <Loader2 className="animate-spin" /> : <Hammer />}
              <span className="hidden md:inline">{t('header.build')}</span>
            </Button>
            <Button variant="ghost" size="icon" asChild>
              <Link
                href={`/w/${workspaceId}/analytics`}
                aria-label={t('analytics.title')}
                title={t('analytics.title')}
                data-testid="open-analytics"
              >
                <ChartColumn />
              </Link>
            </Button>
            <Button variant="ghost" size="icon" asChild>
              <Link
                href={`/w/${workspaceId}/settings`}
                aria-label={t('settings.title')}
                title={t('settings.title')}
              >
                <Settings />
              </Link>
            </Button>
          </>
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
          <aside aria-label={t('side.title')} className="flex h-full flex-col">
            <div
              role="tablist"
              aria-label={t('side.title')}
              className="flex h-10 shrink-0 items-end gap-1 overflow-x-auto border-b border-border px-2"
            >
              {SIDE_TABS.map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  id={`side-tab-${tab}`}
                  aria-selected={sideTab === tab}
                  aria-controls="side-panel"
                  onClick={() => changeSideTab(tab)}
                  className={cn(
                    '-mb-px flex shrink-0 items-center whitespace-nowrap border-b-2 border-transparent px-1.5 pb-2 text-xs font-medium text-muted-foreground hover:text-foreground',
                    sideTab === tab && 'border-accent text-foreground',
                  )}
                >
                  {t(`side.${tab}`)}
                  {tab === 'problems' && problemCount > 0 ? (
                    <span
                      className="ml-1 rounded-full bg-danger/15 px-1.5 text-[10px] text-danger"
                      data-testid="problem-count"
                    >
                      {problemCount}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
            <div
              id="side-panel"
              role="tabpanel"
              aria-labelledby={`side-tab-${sideTab}`}
              className="min-h-0 flex-1 overflow-auto"
            >
              {sideTab === 'outline' ? (
                <Outline
                  source={selectedPath ? content : ''}
                  onJump={(line) => editorActions.current?.jump(line)}
                />
              ) : sideTab === 'properties' ? (
                isDoc ? (
                  <FrontmatterPanel
                    key={`${branch}:${selectedPath}`}
                    source={content}
                    readOnly={!canWrite}
                    onChange={(next) => editorActions.current?.change(next)}
                  />
                ) : (
                  <p className="p-3 text-sm text-muted-foreground">
                    {t('frontmatter.notDocument')}
                  </p>
                )
              ) : sideTab === 'problems' ? (
                <ProblemsPanel
                  workspaceId={workspaceId}
                  branch={branch}
                  selectedPath={selectedPath}
                  onOpen={openSearchHit}
                />
              ) : sideTab === 'comments' ? (
                <CommentsPanel
                  key={`${branch}:${selectedPath}`}
                  workspaceId={workspaceId}
                  branch={branch}
                  path={selectedPath}
                  content={selectedPath ? content : ''}
                  role={workspace.data?.role}
                  actions={getActions}
                  activeId={activeComment}
                  onActiveChange={setActiveComment}
                />
              ) : (
                <HistoryPanel
                  workspaceId={workspaceId}
                  branch={branch}
                  path={selectedPath}
                  selected={inspect?.kind === 'version' ? inspect.entry.commit : null}
                  blameActive={inspect?.kind === 'blame'}
                  onSelect={(entry) => setInspect({ kind: 'version', entry })}
                  onBlame={() =>
                    setInspect((cur) => (cur?.kind === 'blame' ? null : { kind: 'blame' }))
                  }
                />
              )}
            </div>
          </aside>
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
