import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { constants as osConstants, setPriority } from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import type { WorkspaceStorage } from '../git/storage.ts';
import type { BuildRunner } from './queue.ts';

export interface DocusaurusRunnerOptions {
  storage: WorkspaceStorage;
  /** Folder apps/reader (berisi docusaurus.config.ts). */
  readerDir: string;
  /** Output: <sitesDir>/<workspaceId>. */
  sitesDir: string;
  timeoutMs: number;
  maxMemoryMb: number;
  /** Aktifkan Docusaurus Faster (D-025). */
  faster: boolean;
  /** Jumlah worker thread SSG (D-038). */
  ssgWorkers: number;
  /** null = semua workspace boleh dibangun; selain itu hanya ID ini (SPEC 8). */
  approved: readonly string[] | null;
  /** Template `baseUrl` situs; `{id}` diganti ID workspace (D-048). Default `/`. */
  baseUrl?: string;
  /**
   * Origin studio yang boleh menerima pesan navigasi situs (`postMessage`, D-059). Kosong = situs
   * tidak pernah mengirim pesan ke halaman induk.
   */
  studioOrigin?: string;
  /**
   * Tujuan tautan navbar "← Beranda" (D-063, D-065). Kosong = landing studio
   * (`<studioOrigin>/welcome`); tanpa studio juga = tidak ada tautan.
   */
  portalUrl?: string;
}

/**
 * Nilai `BUILD_PORTAL_URL` (D-063): path di origin situs (`/`, bukan `//host`) atau URL
 * http/https; kosong = landing studio (D-065). Reader memvalidasi ulang saat build.
 */
export const portalUrlSchema = z
  .union([
    z.literal(''),
    z.string().regex(/^\/(?!\/)[A-Za-z0-9_./~-]*$/, 'Contoh: / atau https://docs.example.com/'),
    z.url({ protocol: /^https?$/ }),
  ])
  .default('');

/** Tujuan tautan "← Beranda" di situs: override `BUILD_PORTAL_URL`, atau landing studio. */
export function landingUrl(portalUrl: string | undefined, studioOrigin: string | undefined) {
  if (portalUrl) return portalUrl;
  return studioOrigin ? `${studioOrigin.replace(/\/$/, '')}/welcome` : '';
}

/** `baseUrl` situs untuk satu workspace dari template (mis. `/{id}/`). */
export function siteBaseUrl(template: string | undefined, workspaceId: string): string {
  return (template ?? '/').replaceAll('{id}', workspaceId);
}

/** Kebijakan SPEC 8: build hanya untuk workspace yang disetujui (bila diaktifkan). */
export function isBuildApproved(approved: readonly string[] | null, workspaceId: string): boolean {
  return approved === null || approved.includes(workspaceId);
}

/** Tolak workspace yang belum disetujui sebelum runner apa pun (lokal atau builder) berjalan. */
export function guardApproved(runner: BuildRunner, approved: readonly string[] | null): BuildRunner {
  return (workspaceId) =>
    isBuildApproved(approved, workspaceId)
      ? runner(workspaceId)
      : Promise.reject(
          new Error('Workspace ini belum disetujui untuk build (BUILD_APPROVED_WORKSPACES)'),
        );
}

const LOG_TAIL = 4000;

/**
 * Build satu workspace dengan Docusaurus di proses terpisah (D-006, D-008, D-043):
 * batas waktu (seluruh pohon proses dihentikan) dan memori, env minimal tanpa secret
 * (`KA_ISOLATED_BUILD` membuat reader tidak memuat `.env` root), folder
 * generated sendiri (tidak bentrok dengan dev server), lalu tukar hasil ke data/sites/<id>
 * hanya bila build sukses. Isolasi filesystem dan jaringan: jalankan di container builder
 * (`builder-server.ts`, D-048).
 */
export function createDocusaurusRunner(options: DocusaurusRunnerOptions): BuildRunner {
  const require = createRequire(path.join(options.readerDir, 'package.json'));
  const docusaurusBin = path.join(
    path.dirname(require.resolve('@docusaurus/core/package.json')),
    'bin',
    'docusaurus.mjs',
  );

  return async (workspaceId) => {
    // Pertahanan berlapis: route juga menolak, tetapi publish/pull memicu build otomatis.
    if (!isBuildApproved(options.approved, workspaceId)) {
      throw new Error('Workspace ini belum disetujui untuk build (BUILD_APPROVED_WORKSPACES)');
    }
    const { worktree } = options.storage.paths(workspaceId);
    const commit = await options.storage.headCommit(workspaceId, 'main');
    const workDir = path.join(options.sitesDir, '.work', workspaceId);
    const outDir = path.join(workDir, 'out');
    const finalDir = path.join(options.sitesDir, workspaceId);

    await prepareWorkDir(workDir);

    await runProcess(
      process.execPath,
      [docusaurusBin, 'build', '--out-dir', outDir],
      {
        cwd: options.readerDir,
        timeoutMs: options.timeoutMs,
        env: {
          // Hanya variabel sistem yang dibutuhkan toolchain (swc/rspack memakai LOCALAPPDATA);
          // tidak ada secret aplikasi.
          ...pickEnv([
            'PATH',
            'SYSTEMROOT',
            'WINDIR',
            'TEMP',
            'TMP',
            'TMPDIR',
            'HOME',
            'USERPROFILE',
            'APPDATA',
            'LOCALAPPDATA',
          ]),
          NODE_ENV: 'production',
          NODE_OPTIONS: `--max-old-space-size=${options.maxMemoryMb}`,
          KA_ISOLATED_BUILD: '1',
          WORKSPACE_PATH: worktree,
          READER_BASE_URL: siteBaseUrl(options.baseUrl, workspaceId),
          // Kunjungan dikirim ke origin situs sendiri (listener situs atau proxy nginx, D-057).
          KA_SITE_ID: workspaceId,
          KA_ANALYTICS_URL: '/__ka/hit',
          KA_STUDIO_ORIGIN: options.studioOrigin ?? '',
          KA_PORTAL_URL: landingUrl(options.portalUrl, options.studioOrigin),
          DOCUSAURUS_GENERATED_FILES_DIR_NAME: path.join(workDir, 'generated'),
          DOCUSAURUS_FASTER: options.faster ? 'true' : 'false',
          DOCUSAURUS_SSG_WORKER_THREAD_COUNT: String(options.ssgWorkers),
        },
      },
    );

    // Tukar hasil: lama → .old, baru → final, hapus lama. Rename folder aman di Windows.
    const oldDir = `${finalDir}.old`;
    await rm(oldDir, { recursive: true, force: true });
    if (existsSync(finalDir)) await rename(finalDir, oldDir);
    await rename(outDir, finalDir);
    await rm(oldDir, { recursive: true, force: true });
    await rm(workDir, { recursive: true, force: true });
    return { commit };
  };
}

/**
 * Folder kerja build yang bersih, dengan `package.json` tanpa `type` sebagai batas scope (D-067).
 * Tanpa ini, folder kerja di dalam repo (`DATA_DIR` bawaan = `<repo>/data`) mewarisi
 * `"type": "module"` dari `package.json` root: rspack memperlakukan file hasil generate
 * Docusaurus (`registry.js`) sebagai ESM murni, tidak mengubah `require.resolveWeak`, dan SSR
 * gagal dengan "require.resolveWeak is not a function".
 */
export async function prepareWorkDir(workDir: string): Promise<void> {
  await rm(workDir, { recursive: true, force: true });
  await mkdir(workDir, { recursive: true });
  await writeFile(path.join(workDir, 'package.json'), '{}\n');
}

/** Hentikan proses beserta turunannya. */
function killTree(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
    } else {
      process.kill(-pid, 'SIGKILL');
    }
  } catch {
    // Proses sudah selesai.
  }
}

function pickEnv(keys: string[]): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && keys.includes(key.toUpperCase())) env[key] = value;
  }
  return env;
}

function runProcess(
  command: string,
  args: string[],
  options: { cwd: string; env: Record<string, string>; timeoutMs: number },
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      // Grup proses sendiri (POSIX) agar seluruh pohon bisa dihentikan saat batas waktu.
      detached: process.platform !== 'win32',
    });
    // Build adalah kerja latar: jangan merebut CPU dari API/studio (D-038).
    if (child.pid !== undefined) {
      try {
        setPriority(child.pid, osConstants.priority.PRIORITY_BELOW_NORMAL);
      } catch {
        // Tidak fatal: build tetap jalan dengan prioritas normal.
      }
    }
    let output = '';
    const collect = (chunk: Buffer) => {
      output = (output + chunk.toString('utf8')).slice(-LOG_TAIL);
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);

    const timer = setTimeout(() => {
      killTree(child.pid);
      reject(new Error(`Build melebihi batas waktu ${Math.round(options.timeoutMs / 1000)} detik`));
    }, options.timeoutMs);

    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`Build gagal (exit ${code}):\n${output.trim()}`));
    });
  });
}
