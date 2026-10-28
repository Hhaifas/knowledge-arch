/**
 * Mutex per kunci (mis. per workspace): pemanggil dengan kunci sama dijalankan
 * berurutan sesuai urutan datang, kunci berbeda berjalan paralel. In-process saja,
 * jadi hanya aman untuk satu instance API (D-010).
 */
export class KeyedMutex {
  readonly #tails = new Map<string, Promise<void>>();

  async runExclusive<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.#tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => current);
    this.#tails.set(key, tail);

    await previous;
    try {
      return await task();
    } finally {
      release();
      // Bersihkan bila tidak ada antrean baru di belakang kita.
      if (this.#tails.get(key) === tail) this.#tails.delete(key);
    }
  }

  /** Jumlah kunci yang sedang punya antrean (untuk test/diagnostik). */
  get size(): number {
    return this.#tails.size;
  }
}
