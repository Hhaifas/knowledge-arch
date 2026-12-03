import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.ts';
import { workspaceRemote } from './db/schema.ts';
import { gitEnv } from './git/git-env.ts';
import { secretBox } from './lib/secret-box.ts';
import { validateRemoteUrl } from './routes/remote.ts';
import { createHarness, type Harness, type TestUser } from './test/harness.ts';

let h: Harness;
let app: ReturnType<typeof createApp>;
let owner: TestUser;
let scratch: string;

function git(cwd: string, ...args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      [
        '-c',
        'user.name=Remote',
        '-c',
        'user.email=remote@example.com',
        '-c',
        'protocol.file.allow=always',
        ...args,
      ],
      { cwd, env: gitEnv(), windowsHide: true },
      (error, stdout, stderr) => (error ? reject(new Error(stderr)) : resolve(stdout.trim())),
    );
  });
}

async function call(method: string, url: string, body?: unknown) {
  const res = await app.request(url, {
    method,
    headers: {
      Cookie: owner.cookie,
      Origin: h.env.STUDIO_ORIGIN,
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

/** Workspace baru + remote bare kosong + klon kerja untuk mensimulasikan orang lain. */
async function setup(name: string) {
  const ws = (await h.request('POST', '/workspaces', { user: owner, body: { name } })).json
    .id as string;
  const bare = path.join(scratch, `${name}.git`);
  await git(scratch, 'init', '--bare', '--initial-branch=main', bare);
  const url = pathToFileURL(bare).href;
  expect((await call('PUT', `/workspaces/${ws}/remote`, { url, branch: 'main' })).status).toBe(200);
  const clone = path.join(scratch, `${name}-clone`);
  return { ws, bare, url, clone };
}

async function remoteCommit(clone: string, file: string, content: string) {
  await writeFile(path.join(clone, file), content);
  await git(clone, 'add', file);
  await git(clone, 'commit', '-m', `ubah ${file}`);
  await git(clone, 'push', 'origin', 'main');
}

beforeAll(async () => {
  h = await createHarness();
  app = createApp(h.services, { allowFileRemotes: true });
  owner = await h.signUp('Owner');
  scratch = await mkdtemp(path.join(os.tmpdir(), 'ka-remote-'));
});

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
  await h?.cleanup();
});

describe('validasi', () => {
  it('URL remote: https publik saja, tanpa kredensial', () => {
    expect(validateRemoteUrl('https://github.com/a/b.git')).toBe('https://github.com/a/b.git');
    for (const bad of [
      'http://github.com/a/b',
      'file:///etc',
      'ssh://git@github.com/a/b',
      'https://user:pass@github.com/a/b',
      'https://localhost/a',
      'https://127.0.0.1/a',
      'https://10.1.2.3/a',
      'https://192.168.1.1/a',
      'https://169.254.169.254/latest',
      'https://[::1]/a',
      'https://git.local/a',
    ]) {
      expect(() => validateRemoteUrl(bad), bad).toThrow();
    }
  });

  it('secret box: buka kembali, dan tolak data yang diubah atau kunci lain', () => {
    const box = secretBox('rahasia-aplikasi', 'remote-token');
    const sealed = box.seal('ghp_token');
    expect(sealed).not.toContain('ghp_token');
    expect(box.open(sealed)).toBe('ghp_token');
    expect(box.open(`${sealed.slice(0, -2)}xx`)).toBeNull();
    expect(secretBox('kunci-lain', 'remote-token').open(sealed)).toBeNull();
  });
});

describe('sinkronisasi remote', () => {
  it('token disimpan terenkripsi dan tidak pernah dikembalikan', async () => {
    const { ws, url } = await setup('token');
    const res = await call('PUT', `/workspaces/${ws}/remote`, { url, token: 'ghp_rahasia123' });
    expect(res.json).toMatchObject({ configured: true, hasToken: true });
    expect(JSON.stringify(res.json)).not.toContain('ghp_rahasia123');
    const rows = await h.services.db.select().from(workspaceRemote);
    expect(rows.every((r) => !r.tokenEncrypted?.includes('ghp_rahasia123'))).toBe(true);
    const removed = await call('PUT', `/workspaces/${ws}/remote`, { url, token: null });
    expect(removed.json.hasToken).toBe(false);
  });

  it('push, lalu pull fast-forward, merge, dan konflik', async () => {
    const { ws, bare, clone } = await setup('alur');
    expect((await call('POST', `/workspaces/${ws}/remote/push`)).status).toBe(200);
    expect(await git(scratch, '--git-dir', bare, 'rev-parse', 'main')).toBe(
      (await call('POST', `/workspaces/${ws}/remote/status`)).json.local,
    );

    // Orang lain menambah file di remote → pull fast-forward.
    await git(scratch, 'clone', bare, clone);
    await remoteCommit(clone, 'docs/dari-remote.md', '# Remote\n');
    const status = await call('POST', `/workspaces/${ws}/remote/status`);
    expect(status.json).toMatchObject({ ahead: 0, behind: 1 });
    const ff = await call('POST', `/workspaces/${ws}/remote/pull`);
    expect(ff.json.status).toBe('fast_forward');
    expect(
      (await h.request('GET', `/workspaces/${ws}/files/docs/dari-remote.md`, { user: owner }))
        .status,
    ).toBe(200);

    // Perubahan di dua sisi pada file berbeda → commit merge.
    const local = await h.request('PUT', `/workspaces/${ws}/files/docs/lokal.md`, {
      user: owner,
      body: { content: '# Lokal\n', baseSha: null },
    });
    expect(local.status).toBe(200);
    await remoteCommit(clone, 'docs/lain.md', '# Lain\n');
    expect((await call('POST', `/workspaces/${ws}/remote/push`)).json.error).toBe('push_rejected');
    const merged = await call('POST', `/workspaces/${ws}/remote/pull`);
    expect(merged.json.status).toBe('merged');
    expect(
      (await h.request('GET', `/workspaces/${ws}/files/docs/lain.md`, { user: owner })).status,
    ).toBe(200);
    expect(
      (await h.request('GET', `/workspaces/${ws}/files/docs/lokal.md`, { user: owner })).status,
    ).toBe(200);
    expect((await call('POST', `/workspaces/${ws}/remote/push`)).status).toBe(200);

    // Kedua sisi mengubah file yang sama → 409, branch lokal tidak berubah.
    await git(clone, 'pull', 'origin', 'main');
    await remoteCommit(clone, 'docs/intro.md', '# Versi remote\n');
    const intro = await h.request('GET', `/workspaces/${ws}/files/docs/intro.md`, { user: owner });
    await h.request('PUT', `/workspaces/${ws}/files/docs/intro.md`, {
      user: owner,
      body: { content: '# Versi lokal\n', baseSha: intro.json.sha },
    });
    const before = (await call('POST', `/workspaces/${ws}/remote/status`)).json.local;
    const conflict = await call('POST', `/workspaces/${ws}/remote/pull`);
    expect(conflict).toMatchObject({
      status: 409,
      json: { error: 'merge_conflict', paths: ['docs/intro.md'] },
    });
    expect((await call('POST', `/workspaces/${ws}/remote/status`)).json.local).toBe(before);
  });

  it('menolak isi remote berisi symlink', async () => {
    const { ws, bare, clone } = await setup('symlink');
    await call('POST', `/workspaces/${ws}/remote/push`);
    await git(scratch, 'clone', bare, clone);
    const blob = await new Promise<string>((resolve, reject) => {
      const child = execFile(
        'git',
        ['hash-object', '-w', '--stdin'],
        { cwd: clone, env: gitEnv() },
        (e, out) => (e ? reject(e) : resolve(out.trim())),
      );
      child.stdin?.end('/etc/passwd');
    });
    await git(clone, 'update-index', '--add', '--cacheinfo', `120000,${blob},docs/rahasia.md`);
    await git(clone, 'commit', '-m', 'symlink');
    await git(clone, 'push', 'origin', 'main');
    const res = await call('POST', `/workspaces/${ws}/remote/pull`);
    expect(res).toMatchObject({ status: 422, json: { error: 'unsafe_remote' } });
    expect(
      (await h.request('GET', `/workspaces/${ws}/files/docs/rahasia.md`, { user: owner })).status,
    ).toBe(404);
  });

  it('tanpa remote → 404; editor tidak boleh mengatur remote', async () => {
    const ws = (await h.request('POST', '/workspaces', { user: owner, body: { name: 'Kosong' } }))
      .json.id as string;
    expect((await call('POST', `/workspaces/${ws}/remote/pull`)).json.error).toBe(
      'remote_not_configured',
    );
    expect((await call('GET', `/workspaces/${ws}/remote`)).json).toMatchObject({
      configured: false,
    });
    const bad = await call('PUT', `/workspaces/${ws}/remote`, { url: 'https://127.0.0.1/x.git' });
    expect(bad.json.error).toBe('invalid_remote_url');
  });
});
