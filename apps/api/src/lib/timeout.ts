/** Error untuk operasi yang melewati batas waktu (mis. inisialisasi DB yang macet). */
export class TimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TimeoutError';
  }
}

/**
 * Tolak bila `promise` belum selesai dalam `ms`. Operasi aslinya tidak dibatalkan; pemanggil
 * yang menerima TimeoutError diharapkan keluar (dipakai saat start-up).
 */
export async function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(`${message} (batas ${ms} ms)`)), ms);
    timer.unref();
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
