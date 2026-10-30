'use client';

import type { DocFormat } from '@knowledge-arch/mdx-kit/format';
import {
  BlockTypeSelect,
  BoldItalicUnderlineToggles,
  ButtonWithTooltip,
  CodeMirrorEditor,
  CodeToggle,
  CreateLink,
  InsertAdmonition,
  InsertCodeBlock,
  InsertFrontmatter,
  InsertImage,
  InsertTable,
  InsertThematicBreak,
  ListsToggle,
  Separator,
  UndoRedo,
  codeBlockPlugin,
  codeMirrorPlugin,
  directivesPlugin,
  frontmatterPlugin,
  headingsPlugin,
  imagePlugin,
  insertCodeBlock$,
  jsxPlugin,
  linkDialogPlugin,
  linkPlugin,
  listsPlugin,
  markdownShortcutPlugin,
  quotePlugin,
  tablePlugin,
  thematicBreakPlugin,
  toolbarPlugin,
  usePublisher,
  type CodeBlockEditorDescriptor,
  type ImagePreviewHandler,
  type ImageUploadHandler,
  type RealmPlugin,
} from '@mdxeditor/editor';
import { Workflow } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { admonitionDirectiveDescriptor } from './admonition-directive';
import { fidelityPlugin } from './fidelity-plugin';
import { jsxComponentDescriptors } from './jsx-component';
import { MERMAID_TEMPLATE, mermaidCodeBlockDescriptor } from './mermaid-block';
import { rawDirectiveDescriptor } from './raw-directive';
import { slashMenuPlugin } from './slash-menu';

const CODE_LANGUAGES: Record<string, string> = {
  '': 'Teks',
  text: 'Teks',
  bash: 'Bash',
  sh: 'Shell',
  powershell: 'PowerShell',
  js: 'JavaScript',
  jsx: 'JSX',
  ts: 'TypeScript',
  tsx: 'TSX',
  json: 'JSON',
  yaml: 'YAML',
  md: 'Markdown',
  mdx: 'MDX',
  css: 'CSS',
  html: 'HTML',
  python: 'Python',
  py: 'Python',
  go: 'Go',
  java: 'Java',
  sql: 'SQL',
  diff: 'Diff',
  mermaid: 'Mermaid',
};

/** Bahasa/meta apa pun tetap bisa dibuka (descriptor bawaan menolak bahasa asing + meta). */
const fallbackCodeBlockDescriptor: CodeBlockEditorDescriptor = {
  priority: 0,
  match: () => true,
  Editor: CodeMirrorEditor,
};

function InsertMermaid() {
  const t = useTranslations('visual.mermaid');
  const insertCodeBlock = usePublisher(insertCodeBlock$);
  return (
    <ButtonWithTooltip
      title={t('insert')}
      onClick={() => insertCodeBlock({ language: 'mermaid', code: MERMAID_TEMPLATE })}
    >
      <Workflow className="size-4" />
    </ButtonWithTooltip>
  );
}

function Toolbar() {
  return (
    <>
      <UndoRedo />
      <Separator />
      <BoldItalicUnderlineToggles options={['Bold', 'Italic']} />
      <CodeToggle />
      <Separator />
      <BlockTypeSelect />
      <ListsToggle />
      <Separator />
      <CreateLink />
      <InsertImage />
      <InsertTable />
      <InsertThematicBreak />
      <Separator />
      <InsertCodeBlock />
      <InsertMermaid />
      <InsertAdmonition />
      <InsertFrontmatter />
    </>
  );
}

export interface VisualPluginOptions {
  format: DocFormat;
  /** Toolbar dan slash menu dimatikan di test headless dan saat read-only. */
  toolbar: boolean;
  /** Unggah gambar (drag-drop, paste, dialog gambar) → URL relatif untuk dokumen. */
  imageUploadHandler?: ImageUploadHandler;
  /** URL tampilan untuk `src` gambar di dokumen (mis. path relatif → endpoint API). */
  imagePreviewHandler?: ImagePreviewHandler;
}

/**
 * Konfigurasi MDXEditor yang sama untuk studio dan test round-trip. Setiap perubahan di sini
 * harus lulus fixture suite (`visual-roundtrip.test.tsx`).
 */
export function visualPlugins({
  format,
  toolbar,
  imageUploadHandler = null,
  imagePreviewHandler = null,
}: VisualPluginOptions): RealmPlugin[] {
  const plugins: RealmPlugin[] = [
    headingsPlugin(),
    listsPlugin(),
    quotePlugin(),
    thematicBreakPlugin(),
    // Autolink Lexical mengubah URL polos menjadi tautan eksplisit (isi berubah); reader
    // sudah menautkan URL polos lewat GFM.
    linkPlugin({ disableAutoLink: true }),
    linkDialogPlugin(),
    imagePlugin({ imageUploadHandler, imagePreviewHandler }),
    tablePlugin(),
    frontmatterPlugin(),
    codeBlockPlugin({
      defaultCodeBlockLanguage: '',
      codeBlockEditorDescriptors: [mermaidCodeBlockDescriptor, fallbackCodeBlockDescriptor],
    }),
    codeMirrorPlugin({ codeBlockLanguages: CODE_LANGUAGES, autoLoadLanguageSupport: false }),
    directivesPlugin({
      directiveDescriptors: [rawDirectiveDescriptor, admonitionDirectiveDescriptor],
    }),
    markdownShortcutPlugin(),
    fidelityPlugin(),
  ];
  if (format === 'mdx') plugins.push(jsxPlugin({ jsxComponentDescriptors }));
  if (toolbar) {
    plugins.push(
      toolbarPlugin({ toolbarContents: () => <Toolbar /> }),
      slashMenuPlugin({ format }),
    );
  }
  return plugins;
}
