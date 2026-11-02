import { compile, type CompileOptions } from '@mdx-js/mdx';
import rehypeRaw from 'rehype-raw';
import remarkDirective from 'remark-directive';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import type { DocFormat } from './format';
import { rehypePlugins, remarkImportAllowlist, remarkPlugins } from './plugins';
import {
  normalizeLegacyAdmonitionTitles,
  rehypeSourceLines,
  remarkAdmonitions,
  remarkDropFrontmatter,
} from './preview/plugins';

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

/** Pipeline remark/rehype yang sama untuk preview studio dan lint (tanpa komponen React). */
export function pipeline(format: DocFormat): {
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

export interface MdxDiagnostic {
  line: number;
  column: number;
  message: string;
}

/**
 * Lint dasar: error sintaks MDX/Markdown dan import di luar allowlist. Tidak mengeksekusi
 * kode dokumen (hanya kompilasi), jadi aman dipakai di editor maupun di server (panel Problems).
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
