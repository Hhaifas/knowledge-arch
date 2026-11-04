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
import { EditorState, StateEffect, StateField, type Extension } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  type DecorationSet,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { allowedComponents } from '@knowledge-arch/mdx-kit';
import { lintDocument, type DocFormat } from '@knowledge-arch/mdx-kit/preview';
import { useEffect, useRef } from 'react';
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next';
import type { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { editorHighlight as highlight, editorTheme as theme } from '@/lib/codemirror-theme';
import {
  matchSlashCommand,
  slashCommandsFor,
  toSnippet,
  type SlashCommand,
} from '@/lib/slash-commands';

/** Dokumen bersama (D-039): editor terikat ke `Y.Text` room, bukan ke `value`. */
export interface SourceCollab {
  text: Y.Text;
  awareness: Awareness;
}

export interface CommentHighlight {
  id: string;
  from: number;
  to: number;
  active: boolean;
}

export interface SourceEditorHandle {
  scrollToLine(line: number): void;
  /** Seleksi utama (offset dokumen), atau null bila kosong. */
  selection(): { from: number; to: number } | null;
  /** Sorot rentang yang dikomentari (komentar inline). */
  setCommentHighlights(ranges: CommentHighlight[]): void;
  scrollToPos(pos: number): void;
  /** Teks dokumen pada rentang (offset). */
  textAt(from: number, to: number): string;
  /** Ganti rentang sebagai edit pengguna (ikut undo dan kolaborasi), lalu pilih hasilnya. */
  replace(from: number, to: number, insert: string): void;
}

const setHighlights = StateEffect.define<CommentHighlight[]>();

/** Dekorasi rentang komentar; ikut bergeser saat dokumen diedit. */
const commentHighlights = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    let next = value.map(tr.changes);
    for (const effect of tr.effects) {
      if (!effect.is(setHighlights)) continue;
      const length = tr.state.doc.length;
      next = Decoration.set(
        effect.value
          .filter((r) => r.from < r.to && r.to <= length)
          .sort((a, b) => a.from - b.from)
          .map((r) =>
            Decoration.mark({
              class: r.active ? 'cm-comment-anchor cm-comment-active' : 'cm-comment-anchor',
              attributes: { 'data-comment-id': r.id },
            }).range(r.from, r.to),
          ),
      );
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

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
  /**
   * Dengan kolaborasi, isi diambil dari `Y.Text` dan edit dikirim lewat Yjs; `value` dan
   * `onChange` tidak dipakai (pemakai membaca isi dari `Y.Text`).
   */
  collab?: SourceCollab | null;
  readOnly?: boolean;
  /** Label aksesibel area teks (terjemahan). */
  ariaLabel?: string;
  /** Klik pada teks yang dikomentari. */
  onCommentClick?: (id: string) => void;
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
  collab = null,
  readOnly = false,
  ariaLabel,
  onCommentClick,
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
    onCommentClick,
  });
  callbacks.current = {
    onChange,
    onSave,
    onTopLineChange,
    onDiagnostics,
    slashLabels,
    onUploadImage,
    onCommentClick,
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
    // Dengan kolaborasi, undo hanya membatalkan edit sendiri (Y.UndoManager), bukan edit orang lain.
    const undo: Extension[] = collab
      ? [
          yCollab(collab.text, collab.awareness, { undoManager: new Y.UndoManager(collab.text) }),
          keymap.of(yUndoManagerKeymap),
        ]
      : [history(), keymap.of(historyKeymap)];
    const state = EditorState.create({
      doc: collab ? collab.text.toString() : value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        drawSelection(),
        ...undo,
        commentHighlights,
        EditorState.readOnly.of(readOnly),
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
          ...searchKeymap,
          ...completionKeymap,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !collab) callbacks.current.onChange(update.state.doc.toString());
        }),
        EditorView.domEventHandlers({
          click: (event) => {
            const mark = (event.target as HTMLElement).closest?.('[data-comment-id]');
            const id = mark?.getAttribute('data-comment-id');
            if (id) callbacks.current.onCommentClick?.(id);
            return false;
          },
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
        EditorView.contentAttributes.of({
          'aria-label': ariaLabel ?? 'Source',
          spellcheck: 'false',
          // tabindex eksplisit: area gulir punya konten fokus (axe scrollable-region-focusable),
          // juga saat read-only (contenteditable=false) agar tetap bisa digulir dengan keyboard.
          tabindex: '0',
        }),
      ],
    });
    const editor = new EditorView({ state, parent: host.current });
    view.current = editor;
    handleRef?.({
      selection() {
        const { from, to } = editor.state.selection.main;
        return from === to ? null : { from, to };
      },
      setCommentHighlights(ranges) {
        editor.dispatch({ effects: setHighlights.of(ranges) });
      },
      textAt(from, to) {
        return editor.state.sliceDoc(from, to);
      },
      replace(from, to, insert) {
        editor.dispatch({
          changes: { from, to, insert },
          selection: { anchor: from, head: from + insert.length },
          userEvent: 'input',
          scrollIntoView: true,
        });
        editor.focus();
      },
      scrollToPos(pos) {
        const at = Math.min(pos, editor.state.doc.length);
        editor.dispatch({
          selection: { anchor: at },
          effects: EditorView.scrollIntoView(at, { y: 'center' }),
        });
      },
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
    // Sengaja tidak bergantung pada `value`: nilai awal dipakai sekali, perubahan nilai dari
    // luar ditangani efek di bawah, dan file lain dirender sebagai komponen baru (key).
  }, [format, collab, readOnly, ariaLabel]);

  // Sinkronkan perubahan dari luar (mis. muat versi server) tanpa membuat ulang editor.
  useEffect(() => {
    const editor = view.current;
    if (editor && !collab && editor.state.doc.toString() !== value) {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } });
    }
  }, [value, collab]);

  return <div ref={host} className="h-full min-h-0 overflow-hidden" />;
}
