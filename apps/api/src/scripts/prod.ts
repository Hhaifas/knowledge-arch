/**
 * Mode produksi ringan tanpa Docker (D-053): `build` = `next build` studio dengan env dari
 * `.env` root, `start [all|api|studio]` = API tanpa watch dan/atau `next start`. Reader produksi
 * hanyalah file statis di DATA_DIR/sites/<id> hasil antrean build API, tanpa server di sini.
 *
 * Dijalankan langsung oleh Node (type stripping), tanpa tsx, agar proses induk tetap kecil.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import {
  checkStart,
  checkStudioBuild,
  studioBuildEnv,
  type PreflightResult,
  type StartTarget,
  type StudioBuildEnv,
} from './prod-preflight.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const apiDir = path.join(repoRoot, 'apps', 'api');
const studioDir = path.join(repoRoot, 'apps', 'studio');
const buildIdFile = path.join(studioDir, '.next', 'BUILD_ID');
const stampFile = path.join(studioDir, '.next', 'ka-build-env.json');

/** Muat `.env` root tanpa menimpa variabel yang sudah diset di shell. */
function loadDotEnv(): void {
  const file = path.join(repoRoot, '.env');
  if (!existsSync(file)) return;
  for (const [key, value] of Object.entries(parseEnv(readFileSync(file, 'utf8')))) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

function report(label: string, result: PreflightResult): void {
  for (const warning of result.warnings) console.warn(`[${label}] peringatan: ${warning}`);
  if (result.errors.length === 0) return;
  console.error(`[${label}] dibatalkan, perbaiki env berikut (lihat documents/RUNBOOK.md):`);
  for (const error of result.errors) console.error(`  - ${error.replaceAll('\n', '\n    ')}`);
  process.exit(1);
}

function nextBin(): string {
  return createRequire(path.join(studioDir, 'package.json')).resolve('next/dist/bin/next');
}

function readStamp(): StudioBuildEnv | null {
  try {
    return JSON.parse(readFileSync(stampFile, 'utf8')) as StudioBuildEnv;
  } catch {
    return null;
  }
}

interface Proc {
  name: string;
  child: ChildProcess;
}

function run(name: string, args: string[], cwd: string, env: NodeJS.ProcessEnv): Proc {
  // stdin diabaikan: pipe stdin yang diwariskan bisa membuat proses Node anak macet (D-051).
  const child = spawn(process.execPath, args, {
    cwd,
    env,
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  child.on('error', (error) => {
    console.error(`[prod] ${name} gagal dijalankan:`, error);
    process.exit(1);
  });
  return { name, child };
}

function build(): void {
  report('build:prod', checkStudioBuild(process.env));
  const env = { ...process.env, NODE_ENV: 'production' };
  const values = studioBuildEnv(process.env);
  console.log('[build:prod] next build studio; nilai berikut tertanam di hasil build:');
  for (const [key, value] of Object.entries(values)) console.log(`  ${key}=${value}`);
  const { child } = run('next build', [nextBin(), 'build'], studioDir, env);
  child.on('exit', (code) => {
    if (code !== 0) process.exit(code ?? 1);
    writeFileSync(stampFile, `${JSON.stringify(values, null, 2)}\n`);
    console.log('[build:prod] selesai. Jalankan: pnpm start:prod');
  });
}

/** Alamat yang dibuka pengguna; mode produksi tidak punya dev server reader di :3001. */
function printUrls(target: StartTarget): void {
  const lines: string[] = [];
  if (target !== 'api')
    lines.push(`studio : http://localhost:${process.env.STUDIO_PORT || '3002'}`);
  if (target !== 'studio') {
    lines.push(`api    : http://localhost:${process.env.API_PORT || '4000'}`);
    const sitesPort = process.env.SITES_PORT || '3003';
    lines.push(
      sitesPort === '0'
        ? 'reader : SITES_PORT=0, situs hasil build disajikan server lain'
        : `reader : http://localhost:${sitesPort}/sites/<id>/ (situs hasil build; daftarnya di landing studio /welcome)`,
    );
  }
  console.log(`[prod] ${lines.join('\n[prod] ')}`);
}

/** Folder workspace di DATA_DIR (relatif terhadap apps/api, seperti API saat berjalan). */
function workspaceIds(dataDir: string): string[] {
  try {
    return readdirSync(path.resolve(apiDir, dataDir, 'workspaces'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

function start(target: StartTarget): void {
  const gitAvailable = target !== 'studio' && spawnSync('git', ['--version']).status === 0;
  report(
    `start:${target === 'all' ? 'prod' : target}`,
    checkStart(process.env, {
      target,
      studioBuilt: existsSync(buildIdFile),
      studioBuiltWith: readStamp(),
      gitAvailable,
      workspaceIds,
    }),
  );
  const env = { ...process.env, NODE_ENV: 'production' };
  const procs: Proc[] = [];
  if (target !== 'studio') {
    procs.push(run('api', ['--import', 'tsx', 'src/server.ts'], apiDir, env));
  }
  if (target !== 'api') {
    const args = [nextBin(), 'start', '--port', process.env.STUDIO_PORT || '3002'];
    if (process.env.STUDIO_HOST) args.push('--hostname', process.env.STUDIO_HOST);
    procs.push(run('studio', args, studioDir, env));
  }
  printUrls(target);
  const stopAll = (code: number) => {
    for (const { child } of procs) if (child.exitCode === null) child.kill();
    process.exit(code);
  };
  // Satu proses berhenti = hentikan semuanya, jangan tinggalkan setengah stack berjalan.
  for (const { name, child } of procs) {
    child.on('exit', (code, signal) => {
      if (procs.length > 1) {
        console.error(
          `[prod] ${name} berhenti (${signal ?? `kode ${code}`}); menghentikan sisanya.`,
        );
      }
      stopAll(code ?? 1);
    });
  }
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => stopAll(0));
}

loadDotEnv();
const [command, target = 'all'] = process.argv.slice(2);
if (command === 'build') {
  build();
} else if (command === 'start' && (target === 'all' || target === 'api' || target === 'studio')) {
  start(target);
} else {
  console.error('Pemakaian: node apps/api/src/scripts/prod.ts build | start [all|api|studio]');
  process.exit(1);
}
