import { compile } from '@mdx-js/mdx';
import remarkGfm from 'remark-gfm';
import { describe, expect, it } from 'vitest';
import { rehypeTaskListLabels } from './task-list-labels';

async function render(md: string): Promise<string> {
  const out = await compile(md, {
    remarkPlugins: [remarkGfm],
    rehypePlugins: [rehypeTaskListLabels],
  });
  return String(out);
}

describe('rehypeTaskListLabels', () => {
  it('checkbox task list mendapat aria-label dari teks item', async () => {
    const code = await render('- [x] Tulis **dokumen**\n- [ ] Tinjau\n  - [ ] Sub tugas\n');
    expect(code).toContain('"aria-label": "Tulis dokumen"');
    expect(code).toContain('"aria-label": "Tinjau"');
    expect(code).toContain('"aria-label": "Sub tugas"');
  });

  it('daftar biasa tidak berubah', async () => {
    expect(await render('- satu\n- dua\n')).not.toContain('aria-label');
  });
});
