// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatOf } from '@knowledge-arch/mdx-kit/format';
import { parseMarkdown } from '@knowledge-arch/mdx-kit/roundtrip';
import { MDXEditor, type MDXEditorMethods } from '@mdxeditor/editor';
import { act, cleanup, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createRef, type ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/id.json';
import { SLASH_COMMANDS, toPlainMarkdown } from '@/lib/slash-commands';
import { TEMPLATE_IDS, templateContent } from '@/lib/templates';
import { VisualSession } from '@/lib/visual-session';
import { visualPlugins } from './plugins';
import { RawSegmentsContext } from './raw-directive';
import { VisualEditor } from './visual-editor';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../../..');
const roots = [
  path.join(repo, 'packages/mdx-kit/fixtures/round-trip'),
  path.join(repo, 'examples/sample-workspace/docs'),
];

function listMarkdown(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return listMarkdown(full);
    return /\.mdx?$/.test(name) && name !== 'README.md' ? [full] : [];
  });
}

const files = roots.flatMap(listMarkdown).map((f) => [path.relative(repo, f), f] as const);

/**
 * File yang sengaja dibuka di mode source (visual tidak aman). Daftar ini harus kecil dan
 * setiap entri beralasan; menambah entri berarti fitur visual mundur (D-032).
 */
const EXPECTED_SOURCE_ONLY = new Set<string>([]);

function wrap(children: ReactNode) {
  return (
    <NextIntlClientProvider locale="id" messages={messages}>
      {children}
    </NextIntlClientProvider>
  );
}

beforeAll(() => {
  // jsdom tidak punya API tata letak yang dipakai Lexical/CodeMirror/Radix.
  const rect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 };
  Range.prototype.getBoundingClientRect = () => ({ ...rect, toJSON: () => rect }) as DOMRect;
  Range.prototype.getClientRects = () =>
    Object.assign([], { item: () => null }) as unknown as DOMRectList;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

afterEach(cleanup);

/** Buka dokumen di MDXEditor dengan konfigurasi studio dan kembalikan ekspor tanpa edit. */
async function exportUnedited(session: VisualSession): Promise<string> {
  const { prepared } = session;
  if (!prepared.ok) throw new Error(`tidak bisa disiapkan: ${prepared.reason}`);
  const ref = createRef<MDXEditorMethods>();
  const errors: string[] = [];
  await act(async () => {
    render(
      wrap(
        <RawSegmentsContext.Provider value={prepared.raws}>
          <MDXEditor
            ref={ref}
            markdown={prepared.markdown}
            plugins={visualPlugins({ format: session.format, toolbar: false })}
            suppressHtmlProcessing={session.format === 'md'}
            onError={({ error }) => errors.push(error)}
          />
        </RawSegmentsContext.Provider>,
      ),
    );
  });
  if (errors.length) throw new Error(errors.join('\n'));
  const exported = ref.current?.getMarkdown();
  if (exported === undefined) throw new Error('editor tidak siap');
  return exported;
}

describe('round-trip editor visual (fixture + workspace contoh)', () => {
  it('cakupan fixture ≥ 30', () => {
    expect(files.length).toBeGreaterThanOrEqual(30);
  });

  it.each(files)('%s', async (name, file) => {
    const original = readFileSync(file, 'utf8');
    const session = new VisualSession(original, formatOf(file));
    const exported = await exportUnedited(session);
    const safety = session.init(exported);

    if (EXPECTED_SOURCE_ONLY.has(name)) {
      expect(safety.ok, `${name} diharapkan source-only`).toBe(false);
      return;
    }
    expect(safety, name).toEqual({ ok: true });

    // Buka tanpa edit → tidak ada dokumen baru.
    expect(session.update(exported)).toBeNull();

    // Edit: tambah paragraf di akhir → semua byte lama tetap, hanya paragraf baru yang muncul.
    const appended = session.update(`${exported.trimEnd()}\n\nParagraf baru dari visual.\n`) ?? '';
    expect(appended.startsWith(original.replace(/\s+$/, ''))).toBe(true);
    expect(appended).toContain('Paragraf baru dari visual.');

    // Edit satu paragraf di tengah → perubahan hanya di dalam satu blok (tanpa noise diff).
    const target = parseMarkdown(exported, session.format).children.find(
      (node) =>
        node.type === 'paragraph' &&
        !exported.slice(node.position?.start.offset, node.position?.end.offset).includes('kaRaw'),
    );
    const at = target?.position?.end.offset;
    if (at === undefined) return;
    const edited = session.update(`${exported.slice(0, at)} (diedit)${exported.slice(at)}`) ?? '';
    expect(edited).toContain(' (diedit)');
    let start = 0;
    while (original[start] === edited[start]) start++;
    let end = 0;
    while (end < original.length - start && original.at(-1 - end) === edited.at(-1 - end)) end++;
    const changed = original.slice(start, original.length - end);
    expect(changed, 'perubahan melebar ke blok lain').not.toMatch(/\n[ \t]*\r?\n/);
  });
});

describe('VisualEditor', () => {
  it.each(files)('membuka %s tanpa edit tidak pernah memicu perubahan', async (name, file) => {
    const original = readFileSync(file, 'utf8');
    const onChange = vi.fn();
    const onUnsafe = vi.fn();
    const onSave = vi.fn();
    await act(async () => {
      render(
        wrap(
          <VisualEditor
            value={original}
            format={formatOf(file)}
            readOnly={false}
            toolbar={false}
            onChange={onChange}
            onUnsafe={onUnsafe}
            onSave={onSave}
          />,
        ),
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(onChange).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
    expect(onUnsafe.mock.calls.length > 0).toBe(EXPECTED_SOURCE_ONLY.has(name));
  });

  it('read-only (sesi kolaborasi, D-011): konten tidak bisa diedit', async () => {
    const onChange = vi.fn();
    let container!: HTMLElement;
    await act(async () => {
      ({ container } = render(
        wrap(
          <VisualEditor
            value={'# Judul\n\nParagraf.\n'}
            format="md"
            readOnly
            onChange={onChange}
            onUnsafe={vi.fn()}
            onSave={vi.fn()}
          />,
        ),
      ));
    });
    const editable = container.querySelector('[contenteditable]');
    expect(editable?.getAttribute('contenteditable')).toBe('false');
    expect(container.querySelector('[role="toolbar"]')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('template dan slash menu aman di editor visual', () => {
  const cases = TEMPLATE_IDS.flatMap((id) => (['id', 'en'] as const).map((l) => [id, l] as const));
  it.each(cases)('template %s (%s) dibuka di visual tanpa perubahan', async (id, locale) => {
    const content = templateContent(id, 'catatan.md', locale);
    const session = new VisualSession(content, 'md');
    expect(session.init(await exportUnedited(session))).toEqual({ ok: true });
  });

  it.each(SLASH_COMMANDS.filter((c) => c.visual && c.markdown !== null))(
    'snippet $id dibuka di visual tanpa perubahan',
    async (command) => {
      const format = command.formats?.[0] ?? 'md';
      const doc = `# Judul\n\n${toPlainMarkdown(command.markdown ?? '')}\n`;
      const session = new VisualSession(doc, format);
      expect(session.init(await exportUnedited(session))).toEqual({ ok: true });
    },
  );
});
