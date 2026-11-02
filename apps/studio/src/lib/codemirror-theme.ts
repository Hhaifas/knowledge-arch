import { HighlightStyle } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';

/** Tema CodeMirror bersama (editor source, Mermaid, diff) di atas design tokens. */
export const editorHighlight = HighlightStyle.define([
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

export const editorTheme = EditorView.theme({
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
  // Teks yang dikomentari (komentar inline).
  '.cm-comment-anchor': {
    backgroundColor: 'color-mix(in srgb, var(--ka-warning) 14%, transparent)',
    borderBottom: '2px solid color-mix(in srgb, var(--ka-warning) 55%, transparent)',
    cursor: 'pointer',
  },
  '.cm-comment-active': {
    backgroundColor: 'color-mix(in srgb, var(--ka-warning) 30%, transparent)',
  },
  '.cm-tooltip': {
    border: '1px solid var(--ka-border)',
    backgroundColor: 'var(--ka-background)',
    borderRadius: 'var(--ka-radius-sm)',
  },
});
