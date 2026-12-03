'use client';

import { formatOf } from '@knowledge-arch/mdx-kit/preview';
import { Button, cn } from '@knowledge-arch/ui/react';
import {
  AlertTriangle,
  Columns2,
  Eye,
  GitCompareArrows,
  Save,
  SquareCode,
  Users,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Group, Panel, Separator } from 'react-resizable-panels';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useCollab, useCollabPreference } from '@/hooks/use-collab';
import { useDocument } from '@/hooks/use-document';
import { useImageUpload } from '@/hooks/use-image-upload';
import type { HistoryEntry } from '@/lib/api';
import { SLASH_COMMANDS, type SlashCommand } from '@/lib/slash-commands';
import type { UnsafeInfo } from '@/components/visual/visual-editor';
import { AiAssistMenu, useFeatures } from './ai-assist';
import { BlameView } from './blame-view';
import { ConflictDialog } from './conflict-dialog';
import { DiffView } from './diff-view';
import { EditorNotice } from './editor-notice';
import { CollabIndicator, StatusBadge } from './editor-status';
import { PreviewPane } from './preview-pane';
import {
  SourceEditor,
  type CommentHighlight,
  type SourceCollab,
  type SourceEditorHandle,
} from './source-editor';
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
  /** Seleksi di editor source (offset), null bila kosong atau bukan mode source/split. */
  selection(): { from: number; to: number } | null;
  setCommentHighlights(ranges: CommentHighlight[]): void;
  scrollToPos(pos: number): void;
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
  onCommentClick?: (id: string) => void;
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
  onCommentClick,
}: Props) {
  const t = useTranslations();
  const [collabEnabled, setCollabEnabled] = useCollabPreference();
  const collab = useCollab(workspaceId, branch, path, collabEnabled);
  const doc = useDocument(workspaceId, path, branch, collab.snapshot, collab.client);
  const { text: sharedText, awareness, peers } = collab.snapshot;
  const sourceCollab = useMemo<SourceCollab | null>(
    () => (doc.live && sharedText && awareness ? { text: sharedText, awareness } : null),
    [doc.live, sharedText, awareness],
  );
  // D-011: editor visual menulis teks utuh; selama ada penulis lain di room ia hanya-baca.
  const otherWriters = doc.live ? peers.filter((p) => !p.readOnly).length : 0;
  const [topLine, setTopLine] = useState(1);
  const [problems, setProblems] = useState(0);
  const editor = useRef<SourceEditorHandle | null>(null);
  const features = useFeatures();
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
      // Edit visual yang dihitung dari teks basi (edit orang lain sudah tiba) akan menimpa edit
      // itu: buang, lalu buat ulang editor visual dari teks terbaru (D-034).
      if (doc.live && sharedText && sharedText.toString() !== visualSync.current) {
        visualSync.current = sharedText.toString();
        setVisualSeed((n) => n + 1);
        return;
      }
      visualSync.current = next;
      doc.change(next);
    },
    [doc, sharedText],
  );
  const blockVisual = useCallback((info: UnsafeInfo) => setVisualBlocked(info), []);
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
  // Sorotan komentar diingat agar diterapkan lagi saat editor source dibuat ulang (ganti mode).
  const highlights = useRef<CommentHighlight[]>([]);
  useEffect(() => {
    registerActions({
      jump: (line) => editor.current?.scrollToLine(line),
      change: (next) => docRef.current.change(next),
      selection: () => editor.current?.selection() ?? null,
      setCommentHighlights: (ranges) => {
        highlights.current = ranges;
        editor.current?.setCommentHighlights(ranges);
      },
      scrollToPos: (pos) => editor.current?.scrollToPos(pos),
    });
    return () => registerActions(null);
  }, [registerActions]);

  const handleRef = useCallback((handle: SourceEditorHandle | null) => {
    editor.current = handle;
    handle?.setCommentHighlights(highlights.current);
  }, []);

  const slashLabels = Object.fromEntries(
    SLASH_COMMANDS.map((c) => [c.id, t(`slash.${c.id}`)]),
  ) as Record<SlashCommand['id'], string>;

  const { uploadImage, uploadForSource, resolveImage } = useImageUpload(workspaceId, branch, path);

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
      collab={sourceCollab}
      readOnly={!canWrite}
      ariaLabel={t('editor.sourceLabel')}
      {...(onCommentClick && { onCommentClick })}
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
          <CollabIndicator
            status={collab.snapshot.status}
            peers={doc.live ? peers : []}
            enabled={collabEnabled}
            onToggle={() => setCollabEnabled(!collabEnabled)}
          />
          {features.data?.aiAssist && canWrite ? (
            <AiAssistMenu
              workspaceId={workspaceId}
              target={() => editor.current}
              disabled={effectiveMode !== 'source' && effectiveMode !== 'split'}
            />
          ) : null}
          <div
            role="group"
            aria-label={t('editor.modeLabel')}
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
        <EditorNotice
          actions={
            <>
              {doc.draftNotice === 'stale' ? (
                <Button size="sm" onClick={doc.restoreStaleDraft}>
                  {t('editor.restoreDraft')}
                </Button>
              ) : null}
              <Button size="sm" variant="ghost" onClick={doc.discardDraft}>
                {t('editor.discardDraft')}
              </Button>
            </>
          }
        >
          {t(doc.draftNotice === 'restored' ? 'editor.draftRestored' : 'editor.draftStale')}
        </EditorNotice>
      ) : null}

      {mode === 'visual' && visualBlocked ? (
        <EditorNotice
          role="status"
          testId="visual-fallback"
          icon={<AlertTriangle className="text-warning" />}
          actions={
            <Button size="sm" variant="ghost" onClick={() => changeMode('visual')}>
              {t('editor.visualRetry')}
            </Button>
          }
        >
          {t('editor.visualFallback', { line: visualBlocked.line })}
        </EditorNotice>
      ) : null}

      {doc.live && collab.snapshot.external ? (
        <EditorNotice
          role="alert"
          testId="collab-external"
          icon={<AlertTriangle className="text-danger" />}
          actions={
            <Button size="sm" variant="ghost" onClick={() => changeMode('diff')}>
              {t('editor.collab.viewDiff')}
            </Button>
          }
        >
          {t('editor.collab.external')}
        </EditorNotice>
      ) : null}

      {doc.live && collab.snapshot.removed ? (
        <EditorNotice role="alert" icon={<AlertTriangle className="text-danger" />}>
          {t('editor.collab.removed')}
        </EditorNotice>
      ) : null}

      {effectiveMode === 'visual' && canWrite && otherWriters > 0 ? (
        <EditorNotice
          role="status"
          testId="visual-collab-readonly"
          icon={<Users />}
          actions={
            <Button size="sm" variant="ghost" onClick={() => changeMode('source')}>
              {t('editor.mode.source')}
            </Button>
          }
        >
          {t('editor.collab.visualReadOnly')}
        </EditorNotice>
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
            readOnly={!canWrite || otherWriters > 0}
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
