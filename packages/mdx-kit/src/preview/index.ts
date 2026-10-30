import { compile, evaluate, type CompileOptions, type EvaluateOptions } from '@mdx-js/mdx';
import type { MDXContent } from 'mdx/types';
import * as runtime from 'react/jsx-runtime';
import rehypeRaw from 'rehype-raw';
import remarkDirective from 'remark-directive';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import { Card, Cards } from '../components/Cards';
import { Steps } from '../components/Steps';
import { rehypePlugins, remarkImportAllowlist, remarkPlugins } from '../plugins';
import { Admonition, TabItem, Tabs } from './components';
import {
  normalizeLegacyAdmonitionTitles,
  rehypeSourceLines,
  remarkAdmonitions,
  remarkDropFrontmatter,
  remarkPreviewImports,
} from './plugins';

export { Admonition, TabItem, Tabs } from './components';
export { normalizeLegacyAdmonitionTitles } from './plugins';
export type { MDXContent as PreviewContent } from 'mdx/types';

export type DocFormat = 'md' | 'mdx';

/** `.mdx` → MDX, selain itu Markdown biasa (sama dengan `markdown.format: 'detect'` di reader). */
export function formatOf(path: string): DocFormat {
  return path.toLowerCase().endsWith('.mdx') ? 'mdx' : 'md';
}

/** Komponen global di preview; sama dengan allowlist reader (mdx-kit/allowlist.ts). */
export const previewComponents = {
  Tabs,
  TabItem,
  Admonition,
  admonition: Admonition,
  Cards,
  Card,
  Steps,
};

// Elemen MDX yang harus dilewatkan rehype-raw tanpa diubah (format md tidak memakainya,
// tetapi aman disebut).
const passThrough = [
  'mdxjsEsm',
  'mdxFlowExpression',
  'mdxJsxFlowElement',
  'mdxJsxTextElement',
  'mdxTextExpression',
];

type Plugins = NonNullable<CompileOptions['remarkPlugins']>;

function pipeline(format: DocFormat): {
  format: DocFormat;
  remarkPlugins: Plugins;
  rehypePlugins: Plugins;
} {
  const rehype: Plugins = format === 'md' ? [[rehypeRaw, { passThrough }]] : [];
  return {
    format,
    remarkPlugins: [
      remarkFrontmatter,
      remarkDropFrontmatter,
      remarkGfm,
      remarkDirective,
      remarkAdmonitions,
      ...remarkPlugins,
    ],
    rehypePlugins: [...rehype, ...rehypePlugins, rehypeSourceLines],
  };
}

/**
 * Kompilasi + evaluasi dokumen menjadi komponen React. MDX adalah kode: fungsi ini hanya
 * boleh dipanggil di dalam iframe sandbox (preview studio), bukan di halaman utama.
 */
export async function renderPreview(source: string, format: DocFormat): Promise<MDXContent> {
  const options = pipeline(format);
  const { default: Content } = await evaluate(normalizeLegacyAdmonitionTitles(source), {
    ...runtime,
    ...options,
    remarkPlugins: [...options.remarkPlugins, remarkPreviewImports],
  } as EvaluateOptions);
  return Content;
}

export interface MdxDiagnostic {
  line: number;
  column: number;
  message: string;
}

/**
 * Lint dasar untuk editor source: error sintaks MDX/Markdown dan import di luar allowlist.
 * Tidak mengeksekusi kode dokumen (hanya kompilasi).
 */
export async function lintDocument(source: string, format: DocFormat): Promise<MdxDiagnostic[]> {
  const options = pipeline(format);
  try {
    await compile(normalizeLegacyAdmonitionTitles(source), {
      ...options,
      remarkPlugins: [...options.remarkPlugins, remarkImportAllowlist],
    });
    return [];
  } catch (error) {
    const e = error as { line?: number; column?: number; reason?: string; message?: string };
    return [
      {
        line: e.line ?? 1,
        column: e.column ?? 1,
        message: e.reason ?? e.message ?? String(error),
      },
    ];
  }
}
