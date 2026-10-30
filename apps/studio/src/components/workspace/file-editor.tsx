'use client';

import { formatOf } from '@knowledge-arch/mdx-kit/preview';
import { Button, cn } from '@knowledge-arch/ui/react';
import {
  AlertTriangle,
  CircleCheck,
  CircleDot,
  Columns2,
  Loader2,
  Save,
  SquareCode,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Group, Panel, Separator } from 'react-resizable-panels';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useDocument, type SaveStatus } from '@/hooks/use-document';
import { ConflictDialog } from './conflict-dialog';
import { PreviewPane } from './preview-pane';
import { SourceEditor, type SourceEditorHandle } from './source-editor';

export type EditorMode = 'source' | 'split';

interface Props {
  workspaceId: string;
  path: string;
  canWrite: boolean;
  mode: EditorMode;
  onModeChange(mode: EditorMode): void;
  /** Isi terkini untuk panel outline dan URL reader. */
  onContentChange(content: string): void;
  registerJump(jump: ((line: number) => void) | null): void;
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
  path,
  canWrite,
  mode,
  onModeChange,
  onContentChange,
  registerJump,
}: Props) {
  const t = useTranslations();
  const doc = useDocument(workspaceId, path);
  const [topLine, setTopLine] = useState(1);
  const [problems, setProblems] = useState(0);
  const editor = useRef<SourceEditorHandle | null>(null);
  const format = formatOf(path);

  useEffect(() => {
    if (doc.content !== null) onContentChange(doc.content);
  }, [doc.content, onContentChange]);

  const handleRef = useCallback(
    (handle: SourceEditorHandle | null) => {
      editor.current = handle;
      registerJump(handle ? (line) => handle.scrollToLine(line) : null);
    },
    [registerJump],
  );

  const save = useCallback(() => {
    if (!canWrite) return;
    doc.save().catch((e: Error) => toast.error(t('common.errorGeneric', { message: e.message })));
  }, [canWrite, doc, t]);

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
            {(
              [
                ['source', SquareCode],
                ['split', Columns2],
              ] as const
            ).map(([value, Icon]) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => onModeChange(value)}
                className={cn(
                  'flex h-6 items-center gap-1 rounded-sm px-2 text-xs text-muted-foreground [&_svg]:size-3.5',
                  mode === value && 'bg-muted text-foreground',
                )}
              >
                <Icon />
                {t(`editor.mode.${value}`)}
              </button>
            ))}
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

      <div className="min-h-0 flex-1">
        {mode === 'split' ? (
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
