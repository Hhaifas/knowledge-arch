import { $createListItemNode, $createListNode, $isListItemNode, $isListNode } from '@lexical/list';
import {
  addExportVisitor$,
  addImportVisitor$,
  addToMarkdownExtension$,
  realmPlugin,
  rootEditor$,
  type LexicalExportVisitor,
  type MdastImportVisitor,
} from '@mdxeditor/editor';
import { $getRoot, $isLineBreakNode, type LexicalNode } from 'lexical';
import type { List } from 'mdast';

/**
 * Perbaikan perilaku bawaan MDXEditor yang mengubah isi dokumen (ditemukan lewat fixture
 * round-trip, D-032). Lexical harus satu instance dengan milik MDXEditor (versi dipin sama).
 */

/** Bawaan mengabaikan `start`: `5. Lima` berubah menjadi `1. Lima`. */
const listImportVisitor: MdastImportVisitor<List> = {
  testNode: 'list',
  priority: 10,
  visitNode({ mdastNode, lexicalParent, actions }) {
    const type = mdastNode.children.some((item) => typeof item.checked === 'boolean')
      ? 'check'
      : mdastNode.ordered
        ? 'number'
        : 'bullet';
    const list = $createListNode(type, mdastNode.start ?? 1);
    if ($isListItemNode(lexicalParent)) {
      const holder = $createListItemNode();
      holder.append(list);
      lexicalParent.insertAfter(holder);
    } else {
      (lexicalParent as unknown as { append(node: LexicalNode): void }).append(list);
    }
    actions.visitChildren(mdastNode, list);
  },
};

const listExportVisitor: LexicalExportVisitor<LexicalNode, List> = {
  testLexicalNode: $isListNode,
  priority: 10,
  visitLexicalNode({ lexicalNode, actions }) {
    if (!$isListNode(lexicalNode)) return;
    const ordered = lexicalNode.getListType() === 'number';
    actions.addAndStepInto('list', {
      ordered,
      ...(ordered && lexicalNode.getStart() !== 1 ? { start: lexicalNode.getStart() } : {}),
      spread: false,
    });
  },
};

/** Bawaan mengekspor hard break sebagai teks `\n` biasa (soft break). */
const lineBreakExportVisitor: LexicalExportVisitor<LexicalNode, never> = {
  testLexicalNode: $isLineBreakNode,
  priority: 10,
  visitLexicalNode({ mdastParent, actions }) {
    actions.appendToParent(mdastParent, { type: 'break' });
  },
};

/**
 * Tanpa ekstensi math, `\$5` diekspor sebagai `$5` dan berubah menjadi math saat dibaca
 * reader. Pola unsafe yang sama dengan mdast-util-math.
 */
const escapeDollar = {
  unsafe: [
    { character: '$', inConstruct: 'phrasing' as const },
    { atBreak: true, character: '$' },
  ],
};

export const fidelityPlugin = realmPlugin({
  init(realm) {
    realm.pubIn({
      [addImportVisitor$]: [listImportVisitor],
      [addExportVisitor$]: [listExportVisitor, lineBreakExportVisitor],
      [addToMarkdownExtension$]: escapeDollar,
    });
  },
  /**
   * `getMarkdown()` baru berisi hasil ekspor setelah update Lexical pertama; sebelum itu masih
   * teks masukan. Paksa satu ekspor sinkron saat inisialisasi agar baseline sesi visual selalu
   * hasil normalisasi editor, bukan teks asli (bila tidak, edit pertama ikut menormalisasi
   * seluruh dokumen). Ditemukan lewat e2e; jsdom + act() menyamarkannya.
   */
  postInit(realm) {
    realm.getValue(rootEditor$)?.update(() => $getRoot().markDirty(), { discrete: true });
  },
});
