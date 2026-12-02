import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, workspaceMember } from './db/schema.ts';
import { MAX_FILE_BYTES } from './routes/schemas.ts';
import { createHarness, type Harness, type TestUser } from './test/harness.ts';

let h: Harness;
let editor: TestUser;
let viewer: TestUser;
let wsId: string;

const ws = (p: string) => `/workspaces/${wsId}${p}`;

const PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

beforeAll(async () => {
  h = await createHarness();
  editor = await h.signUp('Editor');
  viewer = await h.signUp('Viewer');
  const res = await h.request('POST', '/workspaces', { user: editor, body: { name: 'Unggah' } });
  wsId = res.json.id;
  await h.services.db
    .insert(workspaceMember)
    .values({ workspaceId: wsId, userId: viewer.id, role: 'viewer' });
});

afterAll(async () => {
  await h?.cleanup();
});

async function upload(user: TestUser, files: File[], dir = 'docs/unggah', branch?: string) {
  const form = new FormData();
  for (const file of files) form.append('files', file);
  form.set('dir', dir);
  if (branch) form.set('branch', branch);
  const res = await h.app.request(ws('/files:upload'), {
    method: 'POST',
    headers: { Cookie: user.cookie, Origin: h.env.STUDIO_ORIGIN },
    body: form,
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

describe('POST /workspaces/:id/files:upload', () => {
  it('mengunggah dokumen dan gambar dalam satu commit', async () => {
    const res = await upload(editor, [
      new File(['# Panduan\r\n'], 'Panduan Awal.md'),
      new File(['<Tabs />\n'], 'komponen.mdx'),
      new File([PNG], 'Diagram.PNG'),
    ]);
    expect(res.status).toBe(201);
    const files = res.json.files as { path: string; contentType: string }[];
    expect(files.map((f) => f.path)).toEqual([
      'docs/unggah/Panduan Awal.md',
      'docs/unggah/komponen.mdx',
      'docs/unggah/diagram.png',
    ]);
    expect(files[2]?.contentType).toBe('image/png');

    const read = await h.request('GET', ws(`/files/${encodeURI('docs/unggah/Panduan Awal.md')}`), {
      user: viewer,
    });
    expect(read.json.content).toBe('# Panduan\r\n');

    const history = await h.request('GET', ws('/history?limit=1'), { user: viewer });
    expect(history.json.entries[0].commit).toBe(res.json.commit);

    const rows = await h.services.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'file.upload'));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.userId).toBe(editor.id);
  });

  it('satu file: pesan commit menyebut path-nya', async () => {
    const res = await upload(editor, [new File(['x'], 'sendiri.md')], 'docs');
    expect(res.status).toBe(201);
    const history = await h.request('GET', ws('/history?limit=1'), { user: viewer });
    expect(history.json.entries[0].subject).toBe('docs: unggah docs/sendiri.md');
  });

  it('nama bentrok → 409 files_exist, tidak ada yang ditulis', async () => {
    const res = await upload(editor, [
      new File(['baru'], 'lain.md'),
      new File(['timpa'], 'Panduan Awal.md'),
    ]);
    expect(res.status).toBe(409);
    expect(res.json).toMatchObject({
      error: 'files_exist',
      paths: ['docs/unggah/Panduan Awal.md'],
    });
    const missing = await h.request('GET', ws('/files/docs/unggah/lain.md'), { user: viewer });
    expect(missing.status).toBe(404);
  });

  it('menolak viewer, tipe lain, SVG, non-UTF-8, path tidak aman, dan file besar', async () => {
    expect((await upload(viewer, [new File(['x'], 'a.md')])).status).toBe(403);
    expect((await upload(editor, [new File(['MZ'], 'a.exe')])).json).toMatchObject({
      error: 'unsupported_type',
      file: 'a.exe',
    });
    expect((await upload(editor, [new File(['<svg/>'], 'x.svg')])).status).toBe(415);
    const latin1 = await upload(editor, [new File([Uint8Array.from([0xe9, 0x0a])], 'a.md')]);
    expect(latin1.status).toBe(415);
    expect(latin1.json.error).toBe('invalid_encoding');
    expect((await upload(editor, [new File(['x'], 'a.md')], '../luar')).status).toBe(400);
    expect((await upload(editor, [])).status).toBe(400);

    const big = new File([new Uint8Array(MAX_FILE_BYTES + 1).fill(0x41)], 'besar.md');
    expect((await upload(editor, [big])).status).toBe(413);
  });

  it('unggah ke branch lain tidak mengubah main', async () => {
    await h.request('POST', ws('/branches'), { user: editor, body: { name: 'draf' } });
    const res = await upload(editor, [new File(['x'], 'draf.md')], 'docs', 'draf');
    expect(res.status).toBe(201);
    const onMain = await h.request('GET', ws('/files/docs/draf.md?ref=main'), { user: viewer });
    expect(onMain.status).toBe(404);
    const onDraf = await h.request('GET', ws('/files/docs/draf.md?ref=draf'), { user: viewer });
    expect(onDraf.status).toBe(200);
  });

  it('terdaftar di OpenAPI', async () => {
    const res = await h.request('GET', '/openapi.json');
    expect(Object.keys(res.json.paths)).toContain('/workspaces/{id}/files:upload');
  });
});
