import { describe, expect, it } from 'vitest';
import { KeyedMutex } from './keyed-mutex.ts';

const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('KeyedMutex', () => {
  it('menjalankan tugas dengan kunci sama secara berurutan', async () => {
    const mutex = new KeyedMutex();
    const log: string[] = [];
    let active = 0;
    let maxActive = 0;

    await Promise.all(
      [30, 5, 15].map((ms, i) =>
        mutex.runExclusive('ws-1', async () => {
          active++;
          maxActive = Math.max(maxActive, active);
          log.push(`mulai ${i}`);
          await tick(ms);
          log.push(`selesai ${i}`);
          active--;
        }),
      ),
    );

    expect(maxActive).toBe(1);
    expect(log).toEqual(['mulai 0', 'selesai 0', 'mulai 1', 'selesai 1', 'mulai 2', 'selesai 2']);
    expect(mutex.size).toBe(0);
  });

  it('kunci berbeda berjalan paralel', async () => {
    const mutex = new KeyedMutex();
    let active = 0;
    let maxActive = 0;
    await Promise.all(
      ['a', 'b'].map((key) =>
        mutex.runExclusive(key, async () => {
          active++;
          maxActive = Math.max(maxActive, active);
          await tick(10);
          active--;
        }),
      ),
    );
    expect(maxActive).toBe(2);
  });

  it('error pada satu tugas tidak mengunci antrean', async () => {
    const mutex = new KeyedMutex();
    await expect(mutex.runExclusive('k', () => Promise.reject(new Error('gagal')))).rejects.toThrow(
      'gagal',
    );
    await expect(mutex.runExclusive('k', () => Promise.resolve('lanjut'))).resolves.toBe('lanjut');
    expect(mutex.size).toBe(0);
  });
});
