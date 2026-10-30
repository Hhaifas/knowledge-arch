'use client';

import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { syntaxHighlighting } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import {
  readOnly$,
  useCellValue,
  useCodeBlockEditorContext,
  type CodeBlockEditorDescriptor,
  type CodeBlockEditorProps,
} from '@mdxeditor/editor';
import { useTheme } from 'next-themes';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { MermaidDiagram } from '@/components/mermaid-diagram';
import { editorHighlight, editorTheme } from '@/lib/codemirror-theme';

export { MERMAID_TEMPLATE } from '@/lib/slash-commands';

/** Blok ```mermaid: kode di kiri, SVG live di kanan (mermaid dimuat malas). */
function MermaidBlockEditor({ code }: CodeBlockEditorProps) {
  const t = useTranslations('visual.mermaid');
  const { setCode } = useCodeBlockEditorContext();
  const readOnly = useCellValue(readOnly$);
  const { resolvedTheme } = useTheme();
  const host = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(code);
  const setCodeRef = useRef(setCode);
  setCodeRef.current = setCode;

  useEffect(() => {
    if (!host.current) return;
    const view = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: code,
        extensions: [
          lineNumbers(),
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          syntaxHighlighting(editorHighlight),
          editorTheme,
          EditorView.lineWrapping,
          EditorState.readOnly.of(readOnly),
          EditorView.contentAttributes.of({ 'aria-label': t('code'), spellcheck: 'false' }),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return;
            const next = update.state.doc.toString();
            setCurrent(next);
            setCodeRef.current(next);
          }),
        ],
      }),
    });
    return () => view.destroy();
    // Nilai awal dipakai sekali; selanjutnya CodeMirror memegang isi blok.
  }, [readOnly]);

  return (
    <div
      className="ka-mermaid-block"
      // Keystroke milik CodeMirror, jangan diteruskan ke Lexical.
      onKeyDown={(e) => {
        if (!((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's')) e.stopPropagation();
      }}
    >
      <div className="ka-mermaid-code">
        <span className="ka-mermaid-tag">mermaid</span>
        <div ref={host} />
      </div>
      <MermaidDiagram
        code={current}
        theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
        errorLabel={t('error')}
      />
    </div>
  );
}

export const mermaidCodeBlockDescriptor: CodeBlockEditorDescriptor = {
  priority: 10,
  match: (language) => language === 'mermaid',
  Editor: MermaidBlockEditor,
};
