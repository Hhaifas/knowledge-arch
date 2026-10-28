import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { UnsafePathError, normalizeWorkspacePath, resolveInsideRoot } from './path-safety.ts';

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (error) {
    if (error instanceof UnsafePathError) return error.code;
    throw error;
  }
  return undefined;
}

describe('normalizeWorkspacePath', () => {
  it.each([
    ['docs/intro.md', 'docs/intro.md'],
    ['docs/getting-started/a b.mdx', 'docs/getting-started/a b.mdx'],
    ['docs/', 'docs'],
    ['README.md', 'README.md'],
    ['.github/workflows/ci.yml', '.github/workflows/ci.yml'],
    ['docs/-draft.md', 'docs/-draft.md'],
    ['docs/catatan…ünïcode.md', 'docs/catatan…ünïcode.md'],
  ])('menerima %j', (input, expected) => {
    expect(normalizeWorkspacePath(input)).toBe(expected);
  });

  it.each([
    ['', 'empty'],
    ['a/'.repeat(600), 'too_long'],
    ['/etc/passwd', 'absolute'],
    ['C:/Windows/system.ini', 'absolute'],
    ['c:secret', 'absolute'],
    ['docs\\..\\..\\secret', 'backslash'],
    ['..\\secret', 'backslash'],
    ['docs/\u0000.md', 'control_char'],
    ['docs/a\nb.md', 'control_char'],
    ['..', 'traversal'],
    ['../secret', 'traversal'],
    ['docs/../../secret', 'traversal'],
    ['docs/../intro.md', 'traversal'],
    ['docs//intro.md', 'empty_segment'],
    ['./docs', 'dot_segment'],
    ['docs/./intro.md', 'dot_segment'],
    ['.git/config', 'reserved_segment'],
    ['docs/.GIT/hooks/pre-commit', 'reserved_segment'],
    ['docs/CON', 'windows_reserved'],
    ['docs/nul.md', 'windows_reserved'],
    ['docs/com1.txt', 'windows_reserved'],
    ['docs/intro.md.', 'trailing_dot_or_space'],
    ['docs /intro.md', 'trailing_dot_or_space'],
  ])('menolak %j (%s)', (input, code) => {
    expect(codeOf(() => normalizeWorkspacePath(input))).toBe(code);
  });

  it('tidak menolak nama yang hanya mirip nama perangkat', () => {
    expect(normalizeWorkspacePath('docs/console.md')).toBe('docs/console.md');
    expect(normalizeWorkspacePath('docs/.gitkeep')).toBe('docs/.gitkeep');
  });
});

describe('resolveInsideRoot', () => {
  const root = path.resolve('workspace-root');

  it('menghasilkan path absolut di dalam root', () => {
    expect(resolveInsideRoot(root, 'docs/intro.md')).toBe(path.join(root, 'docs', 'intro.md'));
  });

  it('menolak traversal dan path absolut', () => {
    expect(codeOf(() => resolveInsideRoot(root, '../luar.md'))).toBe('traversal');
    expect(codeOf(() => resolveInsideRoot(root, '/luar.md'))).toBe('absolute');
    expect(codeOf(() => resolveInsideRoot(root, 'D:/luar.md'))).toBe('absolute');
  });
});
