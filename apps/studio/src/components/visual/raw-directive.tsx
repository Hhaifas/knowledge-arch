'use client';

import type { DirectiveDescriptor } from '@mdxeditor/editor';
import { RAW_DIRECTIVE, type RawSegment } from '@knowledge-arch/mdx-kit/roundtrip';
import katex from 'katex';
import { useTranslations } from 'next-intl';
import { createContext, useContext, useMemo } from 'react';

/** Teks asli konstruksi source-only, diindeks sesuai placeholder `{#rN}`. */
export const RawSegmentsContext = createContext<readonly RawSegment[]>([]);

function mathSource(raw: RawSegment): string {
  if (raw.kind === 'inlineMath') return raw.value.replace(/^\$+|\$+$/g, '');
  // Blok `$$ … $$`: buang baris pembuka dan penutup.
  return raw.value.split(/\r?\n/).slice(1, -1).join('\n');
}

const LABEL_KEYS: Record<string, string> = {
  inlineMath: 'math',
  math: 'math',
  footnoteReference: 'footnote',
  footnoteDefinition: 'footnote',
  definition: 'reference',
  linkReference: 'reference',
  imageReference: 'reference',
  html: 'html',
  mdxjsEsm: 'esm',
  mdxFlowExpression: 'expression',
  mdxTextExpression: 'expression',
  mdxJsxFlowElement: 'jsx',
  mdxJsxTextElement: 'jsx',
  list: 'list',
  textDirective: 'directive',
  leafDirective: 'directive',
  containerDirective: 'directive',
  paragraph: 'legacy',
  link: 'url',
};

function RawChip({ mdastNode }: { mdastNode: { type: string; attributes?: unknown } }) {
  const t = useTranslations('visual.raw');
  const raws = useContext(RawSegmentsContext);
  const attributes = (mdastNode.attributes ?? {}) as Record<string, string | null | undefined>;
  const raw = raws[Number(attributes.id?.slice(1))];
  const block = mdastNode.type === 'leafDirective';
  const math = raw && (raw.kind === 'math' || raw.kind === 'inlineMath');
  const html = useMemo(
    () =>
      raw && math
        ? katex.renderToString(mathSource(raw), {
            displayMode: raw.kind === 'math',
            throwOnError: false,
            trust: false,
          })
        : null,
    [raw, math],
  );
  if (!raw) return <code className="ka-raw" data-missing="" />;
  const label = t(LABEL_KEYS[raw.kind] ?? 'other');
  return (
    <span
      className="ka-raw"
      data-kind={raw.kind}
      data-block={block ? '' : undefined}
      title={t('hint', { label })}
      contentEditable={false}
    >
      {block ? <span className="ka-raw-label">{label}</span> : null}
      {html ? (
        // Keluaran KaTeX (trust: false) dari teks dokumen sendiri.
        <span className="ka-raw-math" dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <code className="ka-raw-code">{raw.value}</code>
      )}
    </span>
  );
}

export const rawDirectiveDescriptor: DirectiveDescriptor = {
  name: RAW_DIRECTIVE,
  attributes: [],
  hasChildren: false,
  testNode: (node) => node.name === RAW_DIRECTIVE,
  Editor: RawChip,
};
