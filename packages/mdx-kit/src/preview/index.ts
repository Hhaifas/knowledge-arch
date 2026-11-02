import { evaluate, type EvaluateOptions } from '@mdx-js/mdx';
import type { MDXContent } from 'mdx/types';
import * as runtime from 'react/jsx-runtime';
import { Card, Cards } from '../components/Cards';
import { Steps } from '../components/Steps';
import type { DocFormat } from '../format';
import { pipeline } from '../lint';
import { Admonition, TabItem, Tabs } from './components';
import { normalizeLegacyAdmonitionTitles, remarkPreviewImports } from './plugins';

export { Admonition, TabItem, Tabs } from './components';
export { normalizeLegacyAdmonitionTitles } from './plugins';
export type { MDXContent as PreviewContent } from 'mdx/types';

export { formatOf, type DocFormat } from '../format';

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

export { lintDocument, type MdxDiagnostic } from '../lint';
