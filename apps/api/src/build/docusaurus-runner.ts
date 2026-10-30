import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { constants as osConstants, setPriority } from 'node:os';
import path from 'node:path';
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
}

const LOG_TAIL = 4000;

/**
 * Build satu workspace dengan Docusaurus di proses terpisah (D-006, D-008):
 * batas waktu dan memori, env minimal, folder generated sendiri (tidak bentrok dengan
 * dev server), lalu tukar hasil ke data/sites/<id> hanya bila build sukses.
 */
export function createDocusaurusRunner(options: DocusaurusRunnerOptions): BuildRunner {
  const require = createRequire(path.join(options.readerDir, 'package.json'));
  const docusaurusBin = path.join(
    path.dirname(require.resolve('@docusaurus/core/package.json')),
    'bin',
    'docusaurus.mjs',
  );

  return async (workspaceId) => {
    const { worktree } = options.storage.paths(workspaceId);
    const commit = await options.storage.headCommit(workspaceId, 'main');
    const workDir = path.join(options.sitesDir, '.work', workspaceId);
    const outDir = path.join(workDir, 'out');
    const finalDir = path.join(options.sitesDir, workspaceId);

    await rm(workDir, { recursive: true, force: true });
    await mkdir(workDir, { recursive: true });

    await runProcess(
      process.execPath,
      [docusaurusBin, 'build', '--out-dir', outDir],
      {
        cwd: options.readerDir,
        timeoutMs: options.timeoutMs,
        env: {
          ...pickEnv(['PATH', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA']),
          NODE_ENV: 'production',
          NODE_OPTIONS: `--max-old-space-size=${options.maxMemoryMb}`,
          WORKSPACE_PATH: worktree,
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
      child.kill();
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
