/**
 * Plugin remark: `import`/`export ... from` di MDX hanya boleh dari allowlist (SPEC 5.2, 8).
 * Diizinkan: modul tema/komponen yang terdaftar, dan file relatif (gambar atau partial
 * .md/.mdx) yang tetap berada di dalam root workspace. `import()` dinamis dan `require()`
 * ditolak. Ini lapisan higiene, bukan sandbox: build tetap harus terisolasi (D-008).
 */

export const allowedImportSources = [
  '@theme/Tabs',
  '@theme/TabItem',
  '@theme/Admonition',
  '@knowledge-arch/mdx-kit',
] as const;

const RELATIVE_ASSET = /\.(png|jpe?g|gif|svg|webp|avif|md|mdx)$/i;

export interface ImportAllowlistOptions {
  /** Root workspace absolut; import relatif tidak boleh keluar dari sini. */
  rootDir?: string;
}

interface EstreeNode {
  type: string;
  source?: { value?: unknown } | null;
  callee?: { type?: string; name?: string };
  [key: string]: unknown;
}

interface MdastNode {
  type: string;
  data?: { estree?: { body?: EstreeNode[] } };
  position?: unknown;
}

interface FileLike {
  path?: string;
  fail(reason: string, place?: unknown): never;
}

export function checkImportSource(
  source: string,
  filePath: string | undefined,
  rootDir: string | undefined,
): string | null {
  if ((allowedImportSources as readonly string[]).includes(source)) return null;
  if (source.startsWith('./') || source.startsWith('../')) {
    if (!RELATIVE_ASSET.test(source)) {
      return `Import relatif hanya untuk gambar atau partial .md/.mdx: "${source}"`;
    }
    if (filePath && rootDir && !isInside(rootDir, filePath, source)) {
      return `Import keluar dari root workspace: "${source}"`;
    }
    return null;
  }
  return `Import tidak diizinkan: "${source}". Yang diizinkan: ${allowedImportSources.join(', ')}, atau file relatif.`;
}

export function remarkImportAllowlist(options: ImportAllowlistOptions = {}) {
  return (tree: { children: MdastNode[] }, file: FileLike) => {
    for (const node of tree.children) {
      if (node.type !== 'mdxjsEsm') continue;
      for (const statement of node.data?.estree?.body ?? []) {
        const source = statement.source?.value;
        if (typeof source === 'string') {
          const problem = checkImportSource(source, file.path, options.rootDir);
          if (problem) file.fail(problem, node.position);
        }
        const forbidden = findForbiddenCall(statement);
        if (forbidden) file.fail(`${forbidden} tidak diizinkan di MDX`, node.position);
      }
    }
  };
}

function findForbiddenCall(node: unknown): string | null {
  if (!node || typeof node !== 'object') return null;
  const n = node as EstreeNode;
  if (n.type === 'ImportExpression') return 'import() dinamis';
  if (
    n.type === 'CallExpression' &&
    n.callee?.type === 'Identifier' &&
    n.callee.name === 'require'
  ) {
    return 'require()';
  }
  for (const [key, value] of Object.entries(n)) {
    if (key === 'loc' || key === 'range' || key === 'position') continue;
    const found = Array.isArray(value)
      ? value.map(findForbiddenCall).find(Boolean)
      : findForbiddenCall(value);
    if (found) return found;
  }
  return null;
}

/** Resolusi path gaya URL agar jalan di Node maupun browser (preview studio). */
function isInside(rootDir: string, filePath: string, source: string): boolean {
  const toUrlPath = (p: string) => p.replaceAll('\\', '/').replace(/^([A-Za-z]):/, '/$1:');
  const root = new URL(`file://${toUrlPath(rootDir).replace(/\/?$/, '/')}`);
  const resolved = new URL(source, new URL(`file://${toUrlPath(filePath)}`));
  return resolved.pathname.toLowerCase().startsWith(root.pathname.toLowerCase());
}
