import { describe, expect, it } from 'vitest';
import { BuildQueue, type BuildRunner } from './queue.ts';

const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function recordingRunner(durationMs = 20, fail: Set<string> = new Set()) {
  const calls: string[] = [];
  let active = 0;
  let maxActive = 0;
  const runner: BuildRunner = async (id) => {
    calls.push(id);
    active++;
    maxActive = Math.max(maxActive, active);
    await tick(durationMs);
    active--;
    if (fail.has(id)) throw new Error(`build ${id} gagal`);
    return { commit: `commit-${id}-${calls.length}` };
  };
  return { runner, calls, maxActive: () => maxActive };
}

describe('BuildQueue', () => {
  it('menggabungkan permintaan beruntun dalam jendela debounce menjadi satu build', async () => {
    const { runner, calls } = recordingRunner();
    const queue = new BuildQueue({ runner, debounceMs: 30 });
    queue.request('a');
    await tick(10);
    queue.request('a');
    await tick(10);
    expect(queue.request('a').state).toBe('queued');
    await queue.whenIdle();
    expect(calls).toEqual(['a']);
    expect(queue.status('a')).toMatchObject({ state: 'success', lastSuccessCommit: 'commit-a-1' });
  });

  it('concurrency 1: workspace berbeda dibangun bergiliran', async () => {
    const { runner, calls, maxActive } = recordingRunner(25);
    const queue = new BuildQueue({ runner, debounceMs: 5 });
    queue.request('a');
    queue.request('b');
    queue.request('c');
    await queue.whenIdle();
    expect(calls.sort()).toEqual(['a', 'b', 'c']);
    expect(maxActive()).toBe(1);
  });

  it('permintaan saat build berjalan memicu tepat satu build ulang', async () => {
    const { runner, calls } = recordingRunner(40);
    const queue = new BuildQueue({ runner, debounceMs: 5 });
    queue.request('a');
    await tick(20); // build pertama sedang berjalan
    expect(queue.status('a').state).toBe('building');
    queue.request('a');
    queue.request('a');
    expect(queue.status('a').pending).toBe(true);
    await queue.whenIdle();
    expect(calls).toEqual(['a', 'a']);
    expect(queue.status('a')).toMatchObject({ state: 'success', pending: false });
  });

  it('build gagal tercatat beserta pesannya, antrean tetap berjalan', async () => {
    const { runner, calls } = recordingRunner(5, new Set(['rusak']));
    const errors: string[] = [];
    const queue = new BuildQueue({ runner, debounceMs: 5, onError: (id) => errors.push(id) });
    queue.request('rusak');
    queue.request('sehat');
    await queue.whenIdle();
    expect(calls.sort()).toEqual(['rusak', 'sehat']);
    expect(queue.status('rusak')).toMatchObject({ state: 'failed', error: 'build rusak gagal' });
    expect(queue.status('sehat').state).toBe('success');
    expect(errors).toEqual(['rusak']);
    expect(queue.status('rusak').durationMs).toBeGreaterThanOrEqual(0);
  });

  it('status awal idle', () => {
    const queue = new BuildQueue({ runner: recordingRunner().runner, debounceMs: 5 });
    expect(queue.status('x')).toMatchObject({ state: 'idle', lastSuccessCommit: null });
  });
});
