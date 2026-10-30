export type DocFormat = 'md' | 'mdx';

/** `.mdx` → MDX, selain itu Markdown biasa (sama dengan `markdown.format: 'detect'` di reader). */
export function formatOf(path: string): DocFormat {
  return path.toLowerCase().endsWith('.mdx') ? 'mdx' : 'md';
}
