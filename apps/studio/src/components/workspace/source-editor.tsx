'use client';

import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  type CompletionContext,
} from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { yamlFrontmatter } from '@codemirror/lang-yaml';
import { HighlightStyle, bracketMatching, syntaxHighlighting } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { linter, lintGutter, type Diagnostic } from '@codemirror/lint';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { EditorState } from '@codemirror/state';
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { allowedComponents } from '@knowledge-arch/mdx-kit';
import { lintDocument, type DocFormat } from '@knowledge-arch/mdx-kit/preview';
import { tags } from '@lezer/highlight';
import { useEffect, useRef } from 'react';

export interface SourceEditorHandle {
  scrollToLine(line: number): void;
}

interface Props {
  value: string;
  format: DocFormat;
  onChange(value: string): void;
  onSave(): void;
  onTopLineChange?(line: number): void;
  onDiagnostics?(count: number): void;
  handleRef?: (handle: SourceEditorHandle | null) => void;
}

const highlight = HighlightStyle.define([
  { tag: tags.heading, fontWeight: '650', color: 'var(--ka-foreground)' },
  { tag: tags.strong, fontWeight: '650' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: [tags.link, tags.url], color: 'var(--ka-accent)' },
  { tag: [tags.monospace, tags.string], color: 'var(--ka-success)' },
  { tag: [tags.keyword, tags.tagName, tags.typeName], color: 'var(--ka-accent)' },
  { tag: [tags.attributeName, tags.propertyName], color: 'var(--ka-warning)' },
  {
    tag: [tags.comment, tags.meta, tags.processingInstruction],
    color: 'var(--ka-muted-foreground)',
  },
  { tag: [tags.number, tags.bool, tags.atom], color: 'var(--ka-danger)' },
]);

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '14px', backgroundColor: 'var(--ka-background)' },
  '.cm-scroller': { fontFamily: 'var(--ka-font-mono)', lineHeight: '1.65' },
  '.cm-content': { padding: '16px 0', caretColor: 'var(--ka-accent)' },
  '.cm-line': { padding: '0 16px' },
  '.cm-gutters': {
    backgroundColor: 'var(--ka-background)',
    color: 'var(--ka-muted-foreground)',
    border: 'none',
  },
  '.cm-activeLine, .cm-activeLineGutter': {
    backgroundColor: 'color-mix(in srgb, var(--ka-muted) 70%, transparent)',
  },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
    backgroundColor: 'color-mix(in srgb, var(--ka-accent) 22%, transparent) !important',
  },
  '.cm-tooltip': {
    border: '1px solid var(--ka-border)',
    backgroundColor: 'var(--ka-background)',
    borderRadius: 'var(--ka-radius-sm)',
  },
});

/** Autocomplete `<Kompo…` → komponen allowlist mdx-kit (hanya di .mdx). */
function componentCompletions(context: CompletionContext) {
  const word = context.matchBefore(/<[A-Z]?\w*/);
  if (!word || (word.from === word.to && !context.explicit)) return null;
  return {
    from: word.from + 1,
    options: allowedComponents.map((name) => ({ label: name, type: 'class' })),
  };
}

export function SourceEditor({
  value,
  format,
  onChange,
  onSave,
  onTopLineChange,
  onDiagnostics,
  handleRef,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  // Callback terbaru tanpa membuat ulang editor setiap render.
  const callbacks = useRef({ onChange, onSave, onTopLineChange, onDiagnostics });
  callbacks.current = { onChange, onSave, onTopLineChange, onDiagnostics };

  useEffect(() => {
    if (!host.current) return;
    const mdLanguage = markdown({ base: markdownLanguage, codeLanguages: languages });
    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        drawSelection(),
        history(),
        bracketMatching(),
        closeBrackets(),
        highlightSelectionMatches(),
        EditorView.lineWrapping,
        yamlFrontmatter({ content: mdLanguage }),
        syntaxHighlighting(highlight),
        theme,
        ...(format === 'mdx' ? [autocompletion({ override: [componentCompletions] })] : []),
        lintGutter(),
        linter(
          async (v): Promise<Diagnostic[]> => {
            const doc = v.state.doc;
            const found = await lintDocument(doc.toString(), format);
            callbacks.current.onDiagnostics?.(found.length);
            return found.map((d) => {
              const line = doc.line(Math.min(Math.max(d.line, 1), doc.lines));
              const from = Math.min(line.from + Math.max(d.column - 1, 0), line.to);
              return { from, to: line.to, severity: 'error', message: d.message };
            });
          },
          { delay: 600 },
        ),
        keymap.of([
          {
            key: 'Mod-s',
            preventDefault: true,
            run: () => {
              callbacks.current.onSave();
              return true;
            },
          },
          indentWithTab,
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          ...searchKeymap,
          ...completionKeymap,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) callbacks.current.onChange(update.state.doc.toString());
        }),
        EditorView.domEventHandlers({
          scroll: (_event, v) => {
            const block = v.lineBlockAtHeight(v.scrollDOM.scrollTop);
            callbacks.current.onTopLineChange?.(v.state.doc.lineAt(block.from).number);
          },
        }),
        EditorView.contentAttributes.of({ 'aria-label': 'Editor source', spellcheck: 'false' }),
      ],
    });
    const editor = new EditorView({ state, parent: host.current });
    view.current = editor;
    handleRef?.({
      scrollToLine(line) {
        const doc = editor.state.doc;
        const pos = doc.line(Math.min(Math.max(line, 1), doc.lines)).from;
        editor.dispatch({
          selection: { anchor: pos },
          effects: EditorView.scrollIntoView(pos, { y: 'start', yMargin: 24 }),
        });
        editor.focus();
      },
    });
    return () => {
      handleRef?.(null);
      editor.destroy();
      view.current = null;
    };
    // Sengaja hanya bergantung pada format: nilai awal dipakai sekali, perubahan nilai dari
    // luar ditangani efek di bawah, dan file lain dirender sebagai komponen baru (key).
  }, [format]);

  // Sinkronkan perubahan dari luar (mis. muat versi server) tanpa membuat ulang editor.
  useEffect(() => {
    const editor = view.current;
    if (editor && editor.state.doc.toString() !== value) {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } });
    }
  }, [value]);

  return <div ref={host} className="h-full min-h-0 overflow-hidden" />;
}
