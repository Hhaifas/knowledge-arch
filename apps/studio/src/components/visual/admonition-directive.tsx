'use client';

import {
  NestedLexicalEditor,
  readOnly$,
  useCellValue,
  useMdastNodeUpdater,
  type DirectiveDescriptor,
} from '@mdxeditor/editor';
import type { ContainerDirective } from 'mdast-util-directive';
import type { BlockContent, DefinitionContent, Paragraph, PhrasingContent } from 'mdast';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

export const ADMONITION_TYPES = [
  'note',
  'tip',
  'info',
  'warning',
  'danger',
  'caution',
  'important',
] as const;

type Child = BlockContent | DefinitionContent;

function labelOf(node: ContainerDirective): Paragraph | undefined {
  const first = node.children[0];
  return first?.type === 'paragraph' && first.data?.directiveLabel ? first : undefined;
}

/** Judul bisa diedit sebagai teks biasa hanya bila label tidak berformat. */
function plainLabel(label: Paragraph | undefined): string | null {
  if (!label) return '';
  const children: PhrasingContent[] = label.children;
  if (children.every((c) => c.type === 'text')) {
    return children.map((c) => (c.type === 'text' ? c.value : '')).join('');
  }
  return null;
}

function AdmonitionEditor({ mdastNode }: { mdastNode: ContainerDirective }) {
  const t = useTranslations('visual.admonition');
  const update = useMdastNodeUpdater<ContainerDirective>();
  const readOnly = useCellValue(readOnly$);
  const label = labelOf(mdastNode);
  const plain = plainLabel(label);
  const [title, setTitle] = useState(plain ?? '');
  useEffect(() => setTitle(plain ?? ''), [plain]);

  const commitTitle = () => {
    if (plain === null || title === plain) return;
    const body = label ? mdastNode.children.slice(1) : mdastNode.children;
    const nextLabel: Paragraph = {
      type: 'paragraph',
      data: { directiveLabel: true },
      children: [{ type: 'text', value: title }],
    };
    update({ children: title ? [nextLabel, ...body] : body });
  };

  return (
    <div className="ka-admonition" data-type={mdastNode.name}>
      <div className="ka-admonition-head" contentEditable={false}>
        <select
          aria-label={t('type')}
          value={mdastNode.name}
          disabled={readOnly}
          onChange={(e) => update({ name: e.target.value })}
        >
          {ADMONITION_TYPES.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
        <input
          aria-label={t('title')}
          placeholder={t('titlePlaceholder')}
          value={plain === null ? '' : title}
          title={plain === null ? t('formattedTitle') : undefined}
          disabled={readOnly || plain === null}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={commitTitle}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
      </div>
      <NestedLexicalEditor<ContainerDirective>
        block
        getContent={(node) => (labelOf(node) ? node.children.slice(1) : node.children)}
        getUpdatedMdastNode={(node, children) => {
          const current = labelOf(node);
          const body = children as Child[];
          return { ...node, children: current ? [current, ...body] : body };
        }}
      />
    </div>
  );
}

export const admonitionDirectiveDescriptor: DirectiveDescriptor<ContainerDirective> = {
  name: 'admonition',
  attributes: [],
  hasChildren: true,
  type: 'containerDirective',
  testNode: (node) =>
    node.type === 'containerDirective' &&
    (ADMONITION_TYPES as readonly string[]).includes(node.name),
  Editor: AdmonitionEditor,
};
