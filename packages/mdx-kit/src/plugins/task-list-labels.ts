import type { Element, ElementContent, Root } from 'hast';
import { visit } from 'unist-util-visit';

const MAX_LABEL = 120;

/** Teks item daftar, tanpa sub-daftar di dalamnya. */
function itemText(nodes: ElementContent[]): string {
  return nodes
    .map((node) => {
      if (node.type === 'text') return node.value;
      if (node.type === 'element' && node.tagName !== 'ul' && node.tagName !== 'ol') {
        return itemText(node.children);
      }
      return '';
    })
    .join('');
}

/**
 * Checkbox task list GFM (`- [x] ...`) tidak punya label sehingga gagal audit aksesibilitas
 * (WCAG 4.1.2, Lighthouse "label"). Beri `aria-label` dari teks item-nya.
 */
export function rehypeTaskListLabels() {
  return (tree: Root) => {
    visit(tree, 'element', (li: Element) => {
      if (li.tagName !== 'li') return;
      const box = li.children
        .flatMap((c) => (c.type === 'element' && c.tagName === 'p' ? c.children : [c]))
        .find(
          (c): c is Element =>
            c.type === 'element' && c.tagName === 'input' && c.properties.type === 'checkbox',
        );
      if (!box || box.properties.ariaLabel) return;
      const text = itemText(li.children).replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL);
      if (text) box.properties.ariaLabel = text;
    });
  };
}
