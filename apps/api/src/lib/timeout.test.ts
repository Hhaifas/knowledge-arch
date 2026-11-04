import { describe, expect, it } from 'vitest';
import { TimeoutError, withTimeout } from './timeout.ts';

describe('withTimeout', () => {
  it('meneruskan hasil bila selesai tepat waktu', async () => {
    await expect(withTimeout(Promise.resolve(42), 1000, 'x')).resolves.toBe(42);
  });

  it('meneruskan error asli', async () => {
    await expect(withTimeout(Promise.reject(new Error('rusak')), 1000, 'x')).rejects.toThrow(
      'rusak',
    );
  });

  it('menolak dengan pesan jelas bila macet', async () => {
    const hang = new Promise<never>(() => undefined);
    const result = withTimeout(hang, 20, 'Inisialisasi database macet');
    await expect(result).rejects.toBeInstanceOf(TimeoutError);
    await expect(result).rejects.toThrow('Inisialisasi database macet (batas 20 ms)');
  });
});
