import type { TreeEntry } from './api';
import { basename, dirname } from './paths';

export interface TreeNode {
  name: string;
  path: string;
  type: 'file' | 'dir';
  sha: string;
  children: TreeNode[];
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function sortNodes(nodes: TreeNode[]): TreeNode[] {
  nodes.sort((a, b) =>
    a.type === b.type ? collator.compare(a.name, b.name) : a.type === 'dir' ? -1 : 1,
  );
  for (const node of nodes) sortNodes(node.children);
  return nodes;
}

/** Ubah daftar datar dari `GET /tree` menjadi pohon: folder dulu, lalu urutan alami nama. */
export function buildTree(entries: TreeEntry[]): TreeNode[] {
  const byPath = new Map<string, TreeNode>();
  const roots: TreeNode[] = [];

  const ensureDir = (path: string): TreeNode | null => {
    if (!path) return null;
    let node = byPath.get(path);
    if (!node) {
      node = { name: basename(path), path, type: 'dir', sha: '', children: [] };
      byPath.set(path, node);
      attach(node);
    }
    return node;
  };
  const attach = (node: TreeNode) => {
    const parent = ensureDir(dirname(node.path));
    (parent ? parent.children : roots).push(node);
  };

  for (const entry of entries) {
    const existing = byPath.get(entry.path);
    if (existing) {
      existing.sha = entry.sha; // folder yang sudah dibuat implisit oleh anaknya
      continue;
    }
    const node: TreeNode = {
      name: basename(entry.path),
      path: entry.path,
      type: entry.type,
      sha: entry.sha,
      children: [],
    };
    byPath.set(entry.path, node);
    attach(node);
  }
  return sortNodes(roots);
}

/** Path semua folder leluhur, untuk membuka tree sampai file tertentu. */
export function ancestorDirs(path: string): string[] {
  const parts = path.split('/');
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'));
}
