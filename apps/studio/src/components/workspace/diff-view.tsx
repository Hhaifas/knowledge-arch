'use client';

import { MergeView } from '@codemirror/merge';
import { syntaxHighlighting } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { EditorView, lineNumbers } from '@codemirror/view';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import { editorHighlight, editorTheme } from '@/lib/codemirror-theme';

interface Props {
  /** Kiri: versi lama (mis. versi tersimpan terakhir di server). */
  saved: string;
  /** Kanan: versi baru (mis. isi editor, termasuk perubahan yang belum disimpan). */
  current: string;
  /** Label kolom; default versi tersimpan ↔ versi saat ini. */
  labels?: [string, string];
}

/** Diff berdampingan dua versi teks (read-only). */
export function DiffView({ saved, current, labels }: Props) {
  const t = useTranslations('editor');
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!host.current) return;
    const extensions = [
      lineNumbers(),
      EditorView.lineWrapping,
      syntaxHighlighting(editorHighlight),
      editorTheme,
      EditorState.readOnly.of(true),
      EditorView.editable.of(false),
    ];
    const view = new MergeView({
      a: { doc: saved, extensions },
      b: { doc: current, extensions },
      parent: host.current,
      collapseUnchanged: { margin: 3, minSize: 6 },
      gutter: true,
    });
    return () => view.destroy();
  }, [saved, current]);

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="diff-view">
      <div className="grid shrink-0 grid-cols-2 border-b border-border text-xs text-muted-foreground">
        <span className="truncate px-4 py-1.5">{labels?.[0] ?? t('diffSaved')}</span>
        <span className="truncate border-l border-border px-4 py-1.5">
          {labels?.[1] ?? t('diffCurrent')}
        </span>
      </div>
      {saved === current ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">{t('diffEmpty')}</p>
      ) : null}
      <div ref={host} className="ka-diff min-h-0 flex-1 overflow-auto" />
    </div>
  );
}
