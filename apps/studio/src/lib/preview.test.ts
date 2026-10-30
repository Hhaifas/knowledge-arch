import { describe, expect, it } from 'vitest';
import { extractHeadings } from './headings';
import { PREVIEW_ORIGIN, previewSandbox, previewTargetOrigin } from './preview-origin';
import { isFromPreview, isToPreview } from './preview-protocol';

describe('extractHeadings', () => {
  it('mengambil heading di luar frontmatter dan code block, dengan nomor baris', () => {
    const source = [
      '---',
      'title: X',
      '# bukan heading (frontmatter)',
      '---',
      '# Judul',
      '',
      '```md',
      '## bukan heading (kode)',
      '```',
      '## Bagian ##',
    ].join('\n');
    expect(extractHeadings(source)).toEqual([
      { level: 1, text: 'Judul', line: 5 },
      { level: 2, text: 'Bagian', line: 10 },
    ]);
  });
});

describe('protokol preview', () => {
  it('menerima pesan valid dan menolak bentuk lain', () => {
    expect(isToPreview({ type: 'render', source: '#', format: 'mdx', theme: 'dark' })).toBe(true);
    expect(isToPreview({ type: 'render', source: 1, format: 'mdx', theme: 'dark' })).toBe(false);
    expect(isToPreview({ type: 'render', source: '#', format: 'html', theme: 'dark' })).toBe(false);
    expect(isToPreview({ type: 'scroll', line: 3 })).toBe(true);
    expect(isToPreview('render')).toBe(false);
    expect(isFromPreview({ type: 'ready' })).toBe(true);
    expect(isFromPreview({ type: 'eval', code: 'x' })).toBe(false);
  });
});

describe('origin preview (D-029)', () => {
  it('origin berbeda: sandbox + allow-same-origin, postMessage ke origin preview', () => {
    expect(previewSandbox('http://localhost:3002')).toBe('allow-scripts allow-same-origin');
    expect(previewTargetOrigin('http://localhost:3002')).toBe(PREVIEW_ORIGIN);
  });

  it('origin sama dengan studio: sandbox ketat tanpa allow-same-origin', () => {
    expect(previewSandbox(PREVIEW_ORIGIN)).toBe('allow-scripts');
    expect(previewTargetOrigin(PREVIEW_ORIGIN)).toBe('*');
  });
});
