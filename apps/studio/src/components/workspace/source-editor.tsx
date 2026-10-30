'use client';

import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  snippet,
  type Completion,
  type CompletionContext,
  type CompletionResult,
  type CompletionSource,
} from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { yamlFrontmatter } from '@codemirror/lang-yaml';
import { bracketMatching, syntaxHighlighting } from '@codemirror/language';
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
import { useEffect, useRef } from 'react';
import { editorHighlight as highlight, editorTheme as theme } from '@/lib/codemirror-theme';
import {
  matchSlashCommand,
  slashCommandsFor,
  toSnippet,
  type SlashCommand,
} from '@/lib/slash-commands';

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
  /** Label slash menu (terjemahan) per perintah. */
  slashLabels?: Record<SlashCommand['id'], string>;
  /**
   * Unggah gambar (paste, drop, slash menu) → teks markdown yang disisipkan, atau null bila
   * gagal. Tanpa ini, menempel/menjatuhkan file tidak melakukan apa-apa.
   */
  onUploadImage?: (file: File) => Promise<string | null>;
}

function imageFiles(list: FileList | null | undefined): File[] {
  return [...(list ?? [])].filter((f) => f.type.startsWith('image/'));
}

/** Pilih file gambar lewat dialog sistem. */
function pickImage(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/gif,image/webp,image/avif';
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
}

/**
 * Slash menu (SPEC 5.4 no. 4): `/` di awal baris membuka daftar sisipan. Isi yang sama
 * dengan editor visual (lib/slash-commands), ditambah math yang hanya bisa di source.
 */
function slashCompletions(
  format: DocFormat,
  labels: () => Record<SlashCommand['id'], string> | undefined,
  onImage: (view: EditorView, at: number) => void,
): CompletionSource {
  return (context: CompletionContext): CompletionResult | null => {
    const match = context.matchBefore(/^\s*\/[\w-]*/);
    const names = labels();
    if (!match || !names) return null;
    const slash = match.from + match.text.indexOf('/');
    const query = match.text.slice(match.text.indexOf('/') + 1);
    const options = slashCommandsFor(format, 'source')
      .filter((c) => matchSlashCommand(c, names[c.id], query))
      .map((c): Completion => ({
        label: names[c.id],
        detail: `/${c.id}`,
        type: 'keyword',
        // Ganti seluruh `/query`, termasuk garis miringnya.
        apply: (view, completion, _from, to) => {
          if (c.markdown !== null) {
            snippet(toSnippet(c.markdown))(view, completion, slash, to);
            return;
          }
          view.dispatch({ changes: { from: slash, to, insert: '' } });
          onImage(view, slash);
        },
      }));
    return { from: slash + 1, options, filter: false };
  };
}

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
  slashLabels,
  onUploadImage,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  // Callback terbaru tanpa membuat ulang editor setiap render.
  const callbacks = useRef({
    onChange,
    onSave,
    onTopLineChange,
    onDiagnostics,
    slashLabels,
    onUploadImage,
  });
  callbacks.current = {
    onChange,
    onSave,
    onTopLineChange,
    onDiagnostics,
    slashLabels,
    onUploadImage,
  };

  useEffect(() => {
    if (!host.current) return;
    const mdLanguage = markdown({ base: markdownLanguage, codeLanguages: languages });
    // Unggah gambar lalu sisipkan tautannya di posisi `at` (dipetakan bila dokumen berubah).
    const insertImages = (v: EditorView, files: File[], at: number) => {
      const upload = callbacks.current.onUploadImage;
      if (!upload || files.length === 0) return;
      void (async () => {
        let pos = at;
        for (const file of files) {
          const text = await upload(file);
          if (!text || !v.dom.isConnected) continue;
          pos = Math.min(pos, v.state.doc.length);
          v.dispatch({
            changes: { from: pos, insert: text },
            selection: { anchor: pos + text.length },
          });
          pos += text.length;
        }
      })();
    };
    const sources: CompletionSource[] = [
      slashCompletions(
        format,
        () => callbacks.current.slashLabels,
        (v, at) => {
          void pickImage().then((file) => file && insertImages(v, [file], at));
        },
      ),
    ];
    if (format === 'mdx') sources.push(componentCompletions);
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
        autocompletion({ override: sources }),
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
          paste: (event, v) => {
            const files = imageFiles(event.clipboardData?.files);
            if (files.length === 0 || !callbacks.current.onUploadImage) return false;
            event.preventDefault();
            insertImages(v, files, v.state.selection.main.head);
            return true;
          },
          drop: (event, v) => {
            const files = imageFiles(event.dataTransfer?.files);
            if (files.length === 0 || !callbacks.current.onUploadImage) return false;
            event.preventDefault();
            const at =
              v.posAtCoords({ x: event.clientX, y: event.clientY }) ?? v.state.selection.main.head;
            insertImages(v, files, at);
            return true;
          },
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
