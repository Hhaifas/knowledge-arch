/** Parser output perintah git (murni, tanpa proses). */
import type {
  BlameRange,
  BlameResult,
  ChangeStatus,
  CommitInfo,
  Entry,
  FileChange,
  HistoryEntry,
} from './types.ts';

// Field dipisah \x1f; record log diawali \x1e (lihat parseLog).
export const LOG_FORMAT = '%H%x1f%P%x1f%an%x1f%ae%x1f%aI%x1f%s';

const STATUS: Record<string, ChangeStatus> = {
  A: 'added',
  M: 'modified',
  D: 'deleted',
  R: 'renamed',
  C: 'copied',
  T: 'type',
};

/** Parse `git diff --name-status -z`: `S\0path\0` atau `R100\0lama\0baru\0`. */
export function parseNameStatus(out: string): FileChange[] {
  const parts = out.split('\0');
  const changes: FileChange[] = [];
  let i = 0;
  while (i < parts.length) {
    const code = (parts[i++] ?? '').trim();
    if (!code) continue;
    const status = STATUS[code.charAt(0)] ?? 'modified';
    if (status === 'renamed' || status === 'copied') {
      const oldPath = parts[i++] ?? '';
      changes.push({ status, path: parts[i++] ?? '', oldPath });
    } else {
      changes.push({ status, path: parts[i++] ?? '' });
    }
  }
  return changes;
}

/**
 * Parse `git log -z --format=%x1e<LOG_FORMAT> [--name-status]`. Tiap record: header, lalu
 * (bila ada name-status) `\0\n` diikuti entri name-status yang dipisah `\0`.
 */
export function parseLog(out: string): HistoryEntry[] {
  const entries: HistoryEntry[] = [];
  for (const record of out.split('\x1e')) {
    if (!record.replace(/\0/g, '').trim()) continue;
    const nul = record.indexOf('\0');
    const header = nul === -1 ? record : record.slice(0, nul);
    const [commit = '', parents = '', name = '', email = '', date = '', subject = ''] =
      header.split('\x1f');
    const change = nul === -1 ? undefined : parseNameStatus(record.slice(nul + 1))[0];
    entries.push({
      commit: commit.trim(),
      parents: parents.split(' ').filter(Boolean),
      author: { name, email },
      date,
      subject,
      path: change?.path ?? null,
      status: change?.status ?? null,
    });
  }
  return entries;
}

/** Parse `git blame --porcelain` menjadi rentang baris berurutan per commit. */
export function parseBlame(out: string): BlameResult {
  const ranges: BlameRange[] = [];
  const commits = new Map<string, CommitInfo>();
  const pending = new Map<string, Record<string, string>>();
  let current: string | null = null;
  for (const line of out.split('\n')) {
    if (line.startsWith('\t')) continue; // isi baris file
    const header = /^([0-9a-f]{40}(?:[0-9a-f]{24})?) \d+ (\d+)(?: \d+)?$/.exec(line);
    if (header) {
      const commit = header[1] ?? '';
      const lineNo = Number(header[2]);
      current = commit;
      const last = ranges.at(-1);
      if (last && last.commit === commit && last.start + last.count === lineNo) last.count += 1;
      else ranges.push({ start: lineNo, count: 1, commit });
      if (!commits.has(commit) && !pending.has(commit)) pending.set(commit, {});
      continue;
    }
    const info = current ? pending.get(current) : undefined;
    if (!current || !info) continue;
    const space = line.indexOf(' ');
    const key = space === -1 ? line : line.slice(0, space);
    info[key] = space === -1 ? '' : line.slice(space + 1);
    // `filename` selalu menjadi baris terakhir header sebuah commit.
    if (key === 'filename') {
      commits.set(current, {
        commit: current,
        parents: [],
        author: {
          name: info.author ?? '',
          email: (info['author-mail'] ?? '').replace(/^<|>$/g, ''),
        },
        date: new Date(Number(info['author-time'] ?? 0) * 1000).toISOString(),
        subject: info.summary ?? '',
      });
      pending.delete(current);
    }
  }
  return { ranges, commits };
}

export function chunk<T>(items: T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += size) batches.push(items.slice(i, i + size));
  return batches;
}

export function parseLsTree(out: string): Entry[] {
  const entries: Entry[] = [];
  for (const record of out.split('\0')) {
    if (!record) continue;
    const tab = record.indexOf('\t');
    const [mode = '', type = '', sha = ''] = record.slice(0, tab).split(' ');
    if (type !== 'blob' && type !== 'tree' && type !== 'commit') continue;
    entries.push({ path: record.slice(tab + 1), type, mode, sha });
  }
  return entries;
}
