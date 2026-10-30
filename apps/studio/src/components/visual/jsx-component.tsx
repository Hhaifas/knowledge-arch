'use client';

import { allowedComponents } from '@knowledge-arch/mdx-kit';
import {
  NestedLexicalEditor,
  readOnly$,
  useCellValue,
  useMdastNodeUpdater,
  type JsxComponentDescriptor,
  type JsxEditorProps,
} from '@mdxeditor/editor';
import type { MdxJsxAttribute, MdxJsxFlowElement, MdxJsxTextElement } from 'mdast-util-mdx-jsx';
import { useEffect, useState } from 'react';

type JsxNode = MdxJsxFlowElement | MdxJsxTextElement;

function attributeText(attribute: MdxJsxAttribute): string {
  const { value } = attribute;
  if (value === null || value === undefined) return '';
  return typeof value === 'string' ? value : value.value;
}

/**
 * Satu atribut. Nilai disimpan saat blur agar mdast tidak diperbarui di setiap ketukan.
 * Atribut boolean (`default`) dan ekspresi (`cols={3}`) dipertahankan jenisnya.
 */
function AttributeField({
  attribute,
  readOnly,
  onCommit,
}: {
  attribute: MdxJsxAttribute;
  readOnly: boolean;
  onCommit(next: MdxJsxAttribute): void;
}) {
  const original = attributeText(attribute);
  const [text, setText] = useState(original);
  useEffect(() => setText(original), [original]);
  const expression = typeof attribute.value === 'object' && attribute.value !== null;
  const flag = attribute.value === null || attribute.value === undefined;

  if (flag) {
    return (
      <span className="ka-jsx-attr" data-flag="">
        {attribute.name}
      </span>
    );
  }
  return (
    <label className="ka-jsx-attr" data-expression={expression ? '' : undefined}>
      <span>{attribute.name}=</span>
      <input
        value={text}
        disabled={readOnly}
        size={Math.max(4, Math.min(text.length + 1, 32))}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        onBlur={() => {
          if (text === original) return;
          onCommit({
            ...attribute,
            value: expression ? { type: 'mdxJsxAttributeValueExpression', value: text } : text,
          });
        }}
      />
    </label>
  );
}

function ComponentEditor({ mdastNode }: JsxEditorProps) {
  const node = mdastNode as JsxNode;
  const update = useMdastNodeUpdater<JsxNode>();
  const readOnly = useCellValue(readOnly$);

  return (
    <div className="ka-jsx" data-kind={node.type === 'mdxJsxTextElement' ? 'text' : 'flow'}>
      <div className="ka-jsx-head" contentEditable={false}>
        <span className="ka-jsx-name">&lt;{node.name}&gt;</span>
        {node.attributes.map((attribute, index) =>
          attribute.type === 'mdxJsxAttribute' ? (
            <AttributeField
              key={`${attribute.name}-${index}`}
              attribute={attribute}
              readOnly={readOnly}
              onCommit={(next) =>
                update({ attributes: node.attributes.map((a, i) => (i === index ? next : a)) })
              }
            />
          ) : (
            <span key={index} className="ka-jsx-attr" data-flag="">
              {`{${attribute.value}}`}
            </span>
          ),
        )}
      </div>
      <NestedLexicalEditor<JsxNode>
        block={node.type === 'mdxJsxFlowElement'}
        getContent={(n) => n.children}
        getUpdatedMdastNode={(n, children) => ({ ...n, children }) as JsxNode}
      />
    </div>
  );
}

/** Komponen dari allowlist mdx-kit; komponen lain dilindungi sebagai teks mentah. */
export const jsxComponentDescriptors: JsxComponentDescriptor[] = allowedComponents.map((name) => ({
  name,
  kind: 'flow',
  props: [],
  hasChildren: true,
  Editor: ComponentEditor,
}));
