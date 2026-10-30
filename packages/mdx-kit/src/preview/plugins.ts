import type { Element, Root as HastRoot } from 'hast';
import type { Root as MdastRoot } from 'mdast';
import { toString } from 'mdast-util-to-string';
import { visit } from 'unist-util-visit';
import { allowedImportSources } from '../plugins/import-allowlist';

const ADMONITION_TYPES = new Set([
  'note',
  'tip',
  'info',
  'warning',
  'danger',
  'caution',
  'important',
]);

/**
 * Sintaks lama Docusaurus `:::danger Judul` (judul setelah spasi) belum dikenali
 * remark-directive; ubah menjadi `:::danger[Judul]` di luar code block.
 */
export function normalizeLegacyAdmonitionTitles(source: string): string {
  let fence: string | null = null;
  return source
    .split(/(?<=\n)/)
    .map((line) => {
      const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
      if (fence) {
        if (marker && marker[0] === fence[0] && marker.length >= fence.length) fence = null;
        return line;
      }
      if (marker) {
        fence = marker;
        return line;
      }
      return line.replace(
        /^(\s*:{3,})([a-z]+) +([^\s[{][^\r\n]*?)(\r?\n?)$/,
        (match, colons: string, type: string, title: string, eol: string) =>
          ADMONITION_TYPES.has(type) ? `${colons}${type}[${title.trim()}]${eol}` : match,
      );
    })
    .join('');
}

interface DirectiveNode {
  type: string;
  name?: string;
  children?: DirectiveNode[];
  data?: { directiveLabel?: boolean; hName?: string; hProperties?: Record<string, unknown> };
}

/** `:::note[Judul]` → elemen `<admonition type title>` (dipetakan ke komponen Admonition). */
export function remarkAdmonitions() {
  return (tree: MdastRoot) => {
    visit(tree as unknown as DirectiveNode, (node: DirectiveNode) => {
      if (node.type !== 'containerDirective' || !node.name || !ADMONITION_TYPES.has(node.name)) {
        return;
      }
      const children = node.children ?? [];
      const label = children[0]?.data?.directiveLabel ? children.shift() : undefined;
      node.data = {
        ...node.data,
        hName: 'admonition',
        hProperties: {
          type: node.name === 'caution' ? 'warning' : node.name,
          ...(label && { title: toString(label as never) }),
        },
      };
    });
  };
}

/** Frontmatter tidak dirender di preview. */
export function remarkDropFrontmatter() {
  return (tree: MdastRoot) => {
    tree.children = tree.children.filter((n) => n.type !== 'yaml');
  };
}

interface EsmNode {
  type: string;
  value?: string;
  data?: { estree?: { body: EstreeStatement[] } };
}

interface EstreeStatement {
  type: string;
  source?: { value?: unknown };
  specifiers?: { local: { name: string } }[];
}

/**
 * Preview dievaluasi tanpa bundler, jadi `import` tidak bisa di-resolve. Import komponen
 * dari allowlist dibuang (komponennya sudah disediakan global); import lain (partial,
 * gambar) diganti placeholder kosong agar dokumen tetap bisa dirender.
 */
export function remarkPreviewImports() {
  return (tree: { children: EsmNode[] }) => {
    tree.children = tree.children.filter((node) => {
      if (node.type !== 'mdxjsEsm' || !node.data?.estree) return true;
      const body: EstreeStatement[] = [];
      for (const statement of node.data.estree.body) {
        if (statement.type !== 'ImportDeclaration') {
          body.push(statement);
          continue;
        }
        const source = String(statement.source?.value ?? '');
        if ((allowedImportSources as readonly string[]).includes(source)) continue;
        for (const specifier of statement.specifiers ?? []) {
          body.push(placeholderDeclaration(specifier.local.name));
        }
      }
      node.data.estree.body = body;
      return body.length > 0;
    });
  };
}

function placeholderDeclaration(name: string): EstreeStatement {
  return {
    type: 'VariableDeclaration',
    kind: 'const',
    declarations: [
      {
        type: 'VariableDeclarator',
        id: { type: 'Identifier', name },
        init: {
          type: 'ArrowFunctionExpression',
          params: [],
          body: { type: 'Literal', value: null, raw: 'null' },
          expression: true,
        },
      },
    ],
  } as unknown as EstreeStatement;
}

/** Tandai elemen blok tingkat atas dengan `data-line` (baris awal di source) untuk sinkron scroll. */
export function rehypeSourceLines() {
  return (tree: HastRoot) => {
    for (const node of tree.children) {
      if (node.type === 'element' && node.position) {
        (node as Element).properties = {
          ...(node as Element).properties,
          dataLine: node.position.start.line,
        };
      }
    }
  };
}
