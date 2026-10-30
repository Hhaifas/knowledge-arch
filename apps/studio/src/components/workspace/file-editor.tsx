'use client';

import { formatOf } from '@knowledge-arch/mdx-kit/preview';
import { Button, cn } from '@knowledge-arch/ui/react';
import {
  AlertTriangle,
  CircleCheck,
  CircleDot,
  Columns2,
  Eye,
  GitCompareArrows,
  Loader2,
  Save,
  SquareCode,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Group, Panel, Separator } from 'react-resizable-panels';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useDocument, type SaveStatus } from '@/hooks/use-document';
import { ApiError, api, type HistoryEntry } from '@/lib/api';
import {
  altFromPath,
  assetDirFor,
  isUploadableImage,
  pastedImageName,
  rawFileUrl,
  relativeLink,
  resolveImagePath,
} from '@/lib/assets';
import { SLASH_COMMANDS, type SlashCommand } from '@/lib/slash-commands';
import type { UnsafeInfo } from '@/components/visual/visual-editor';
import { BlameView } from './blame-view';
import { ConflictDialog } from './conflict-dialog';
import { DiffView } from './diff-view';
import { PreviewPane } from './preview-pane';
import { SourceEditor, type SourceEditorHandle } from './source-editor';
import { VersionView } from './version-view';

export const EDITOR_MODES = ['visual', 'source', 'split', 'diff'] as const;
export type EditorMode = (typeof EDITOR_MODES)[number];

const MODE_ICONS = { visual: Eye, source: SquareCode, split: Columns2, diff: GitCompareArrows };

// MDXEditor (Lexical + plugin) besar dan hanya berjalan di browser: dimuat saat mode Visual.
const VisualEditor = dynamic(
  () => import('@/components/visual/visual-editor').then((m) => m.VisualEditor),
  { ssr: false },
);

/** Tampilan riwayat yang menggantikan editor sementara (dibuka dari panel Riwayat). */
export type Inspect = { kind: 'version'; entry: HistoryEntry } | { kind: 'blame' } | null;

export interface EditorActions {
  jump(line: number): void;
  /** Ganti isi dokumen (mis. dari form frontmatter); tercatat sebagai edit pengguna. */
  change(next: string): void;
}

interface Props {
  workspaceId: string;
  branch: string;
  path: string;
  canWrite: boolean;
  inspect: Inspect;
  onCloseInspect(): void;
  onDirtyChange(dirty: boolean): void;
  mode: EditorMode;
  onModeChange(mode: EditorMode): void;
  /** Isi terkini untuk panel outline dan URL reader. */
  onContentChange(content: string): void;
  registerActions(actions: EditorActions | null): void;
}

function StatusBadge({ status }: { status: SaveStatus }) {
  const t = useTranslations('editor.status');
  const icon = {
    clean: <CircleCheck className="text-success" />,
    saved: <CircleCheck className="text-success" />,
    dirty: <CircleDot className="text-warning" />,
    draft: <CircleDot className="text-warning" />,
    saving: <Loader2 className="animate-spin" />,
    conflict: <AlertTriangle className="text-danger" />,
    error: <AlertTriangle className="text-danger" />,
  }[status];
  return (
    <span
      role="status"
      data-status={status}
      className="flex items-center gap-1.5 text-xs text-muted-foreground [&_svg]:size-3.5"
    >
      {icon}
      {t(status)}
    </span>
  );
}

export function FileEditor({
  workspaceId,
  branch,
  path,
  canWrite,
  inspect,
  onCloseInspect,
  onDirtyChange,
  mode,
  onModeChange,
  onContentChange,
  registerActions,
}: Props) {
  const t = useTranslations();
  const doc = useDocument(workspaceId, path, branch);
  const queryClient = useQueryClient();
  const [topLine, setTopLine] = useState(1);
  const [problems, setProblems] = useState(0);
  const editor = useRef<SourceEditorHandle | null>(null);
  const format = formatOf(path);
  // File yang tidak aman dibuka di visual dibuka di source dengan peringatan (SPEC 5.3).
  const [visualBlocked, setVisualBlocked] = useState<UnsafeInfo | null>(null);
  const effectiveMode: EditorMode = mode === 'visual' && visualBlocked ? 'source' : mode;

  // Editor visual memegang salinan dokumennya sendiri. Bila isi berubah dari luar (muat versi
  // server, buang draf), editor dibuat ulang dari teks terbaru.
  const visualSync = useRef<string | null>(null);
  const [visualSeed, setVisualSeed] = useState(0);
  useEffect(() => {
    if (effectiveMode !== 'visual' || doc.content === null) {
      visualSync.current = null;
      return;
    }
    if (visualSync.current === null) visualSync.current = doc.content;
    else if (visualSync.current !== doc.content) {
      visualSync.current = doc.content;
      setVisualSeed((n) => n + 1);
    }
  }, [effectiveMode, doc.content]);
  const changeFromVisual = useCallback(
    (next: string) => {
      visualSync.current = next;
      doc.change(next);
    },
    [doc],
  );
  const blockVisual = useCallback((info: UnsafeInfo) => {
    console.warn('[visual] dibuka di mode source:', info);
    setVisualBlocked(info);
  }, []);
  const changeMode = (next: EditorMode) => {
    if (next === 'visual') setVisualBlocked(null); // coba lagi (mis. setelah memperbaiki di source)
    onModeChange(next);
  };

  useEffect(() => {
    if (doc.content !== null) onContentChange(doc.content);
  }, [doc.content, onContentChange]);

  useEffect(() => onDirtyChange(doc.dirty), [doc.dirty, onDirtyChange]);

  // Aksi untuk panel kanan (outline, frontmatter). `change` selalu memakai doc terbaru.
  const docRef = useRef(doc);
  docRef.current = doc;
  useEffect(() => {
    registerActions({
      jump: (line) => editor.current?.scrollToLine(line),
      change: (next) => docRef.current.change(next),
    });
    return () => registerActions(null);
  }, [registerActions]);

  const handleRef = useCallback((handle: SourceEditorHandle | null) => {
    editor.current = handle;
  }, []);

  const slashLabels = Object.fromEntries(
    SLASH_COMMANDS.map((c) => [c.id, t(`slash.${c.id}`)]),
  ) as Record<SlashCommand['id'], string>;

  /** Unggah gambar ke folder aset dokumen (satu commit) → URL relatif untuk dokumen. */
  const uploadImage = useCallback(
    async (file: File): Promise<string> => {
      if (!isUploadableImage(file)) {
        toast.error(t('assets.unsupported'));
        throw new Error('unsupported');
      }
      const id = toast.loading(t('assets.uploading', { name: file.name }));
      try {
        const asset = await api.uploadAsset(workspaceId, {
          file,
          name: pastedImageName(file),
          dir: assetDirFor(path),
          branch,
        });
        toast.success(t('assets.uploaded', { path: asset.path }), { id });
        void queryClient.invalidateQueries({ queryKey: ['tree', workspaceId, branch] });
        void queryClient.invalidateQueries({ queryKey: ['branches', workspaceId] });
        return relativeLink(path, asset.path);
      } catch (error) {
        const body = error instanceof ApiError ? error.body : null;
        const message =
          body?.error === 'file_too_large' || body?.error === 'payload_too_large'
            ? t('assets.tooLarge')
            : body?.error === 'unsupported_type'
              ? t('assets.unsupported')
              : t('common.errorGeneric', { message: (error as Error).message });
        toast.error(message, { id });
        throw error;
      }
    },
    [workspaceId, path, branch, t, queryClient],
  );
  const uploadForSource = useCallback(
    async (file: File) => {
      try {
        const link = await uploadImage(file);
        return `![${altFromPath(link)}](${link})`;
      } catch {
        return null;
      }
    },
    [uploadImage],
  );
  const resolveImage = useCallback(
    (src: string) => {
      const target = resolveImagePath(path, src);
      return target ? rawFileUrl(workspaceId, target, branch) : src;
    },
    [path, workspaceId, branch],
  );

  const save = useCallback(() => {
    if (!canWrite) return;
    doc.save().catch((e: Error) => toast.error(t('common.errorGeneric', { message: e.message })));
  }, [canWrite, doc, t]);

  // Ctrl/Cmd+S di mana pun dalam halaman (mis. fokus di tombol mode atau mode Diff). Editor
  // yang sudah menangani pintasan ini memanggil preventDefault, jadi tidak tersimpan dua kali.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !(event.ctrlKey || event.metaKey)) return;
      if (event.key.toLowerCase() !== 's' || event.altKey || event.shiftKey) return;
      event.preventDefault();
      saveRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (doc.loading) {
    return (
      <div className="grid h-full place-items-center text-sm text-muted-foreground">
        {t('common.loading')}
      </div>
    );
  }
  if (doc.error) {
    return (
      <div className="grid h-full place-items-center p-6 text-sm">
        {t('common.errorGeneric', { message: doc.error.message })}
      </div>
    );
  }
  if (!doc.editable) {
    return (
      <div className="grid h-full place-items-center p-6 text-sm text-muted-foreground">
        {t('editor.notEditable')}
      </div>
    );
  }
  if (doc.content === null) return null;

  const source = (
    <SourceEditor
      key={path}
      value={doc.content}
      format={format}
      onChange={doc.change}
      onSave={save}
      onTopLineChange={setTopLine}
      onDiagnostics={setProblems}
      handleRef={handleRef}
      slashLabels={slashLabels}
      {...(canWrite && { onUploadImage: uploadForSource })}
    />
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border px-3">
        <span className="min-w-0 truncate font-mono text-xs text-muted-foreground" title={path}>
          {path}
        </span>
        <StatusBadge status={doc.status} />
        <span
          className={cn('text-xs', problems > 0 ? 'text-danger' : 'text-muted-foreground')}
          data-testid="problems"
        >
          {t('editor.problems', { count: problems })}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <div
            role="group"
            aria-label="Mode"
            className="flex rounded-md border border-border p-0.5"
          >
            {EDITOR_MODES.map((value) => {
              const Icon = MODE_ICONS[value];
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={effectiveMode === value}
                  onClick={() => changeMode(value)}
                  className={cn(
                    'flex h-6 items-center gap-1 rounded-sm px-2 text-xs text-muted-foreground [&_svg]:size-3.5',
                    effectiveMode === value && 'bg-muted text-foreground',
                  )}
                >
                  <Icon />
                  {t(`editor.mode.${value}`)}
                </button>
              );
            })}
          </div>
          <Button
            size="sm"
            variant="primary"
            disabled={!canWrite || !doc.dirty || doc.status === 'saving'}
            onClick={save}
            title="Ctrl+S"
          >
            <Save />
            {t('common.save')}
          </Button>
        </div>
      </div>

      {doc.draftNotice ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-accent-subtle px-3 py-1.5 text-xs">
          <span>
            {t(doc.draftNotice === 'restored' ? 'editor.draftRestored' : 'editor.draftStale')}
          </span>
          {doc.draftNotice === 'stale' ? (
            <Button size="sm" onClick={doc.restoreStaleDraft}>
              {t('editor.restoreDraft')}
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" onClick={doc.discardDraft}>
            {t('editor.discardDraft')}
          </Button>
        </div>
      ) : null}

      {mode === 'visual' && visualBlocked ? (
        <div
          role="status"
          data-testid="visual-fallback"
          className="flex flex-wrap items-center gap-2 border-b border-border bg-accent-subtle px-3 py-1.5 text-xs"
        >
          <AlertTriangle className="size-3.5 text-warning" />
          <span>{t('editor.visualFallback', { line: visualBlocked.line })}</span>
          <Button size="sm" variant="ghost" onClick={() => changeMode('visual')}>
            {t('editor.visualRetry')}
          </Button>
        </div>
      ) : null}

      <div className="min-h-0 flex-1">
        {inspect?.kind === 'version' ? (
          <VersionView
            key={inspect.entry.commit}
            workspaceId={workspaceId}
            branch={branch}
            path={path}
            entry={inspect.entry}
            savedContent={doc.savedContent ?? ''}
            savedSha={doc.savedSha}
            dirty={doc.dirty}
            canWrite={canWrite}
            onRestored={doc.loadServerVersion}
            onClose={onCloseInspect}
          />
        ) : inspect?.kind === 'blame' ? (
          <BlameView
            workspaceId={workspaceId}
            branch={branch}
            path={path}
            onClose={onCloseInspect}
          />
        ) : effectiveMode === 'visual' ? (
          <VisualEditor
            key={visualSeed}
            value={doc.content}
            format={format}
            readOnly={!canWrite}
            onChange={changeFromVisual}
            onUnsafe={blockVisual}
            onSave={save}
            resolveImage={resolveImage}
            {...(canWrite && { onUploadImage: uploadImage })}
          />
        ) : effectiveMode === 'diff' ? (
          <DiffView saved={doc.savedContent ?? ''} current={doc.content} />
        ) : effectiveMode === 'split' ? (
          <Group orientation="horizontal" className="h-full">
            <Panel defaultSize="50" minSize="25">
              {source}
            </Panel>
            <Separator className="w-px bg-border transition-colors hover:bg-accent data-[separator=active]:bg-accent" />
            <Panel defaultSize="50" minSize="25">
              <PreviewPane source={doc.content} format={format} topLine={topLine} />
            </Panel>
          </Group>
        ) : (
          source
        )}
      </div>

      <ConflictDialog
        open={doc.conflict !== null}
        path={path}
        onUseServer={() => void doc.loadServerVersion()}
        onOverwrite={() =>
          doc
            .overwrite()
            .catch((e: Error) => toast.error(t('common.errorGeneric', { message: e.message })))
        }
        onKeepEditing={doc.dismissConflict}
      />
    </div>
  );
}
