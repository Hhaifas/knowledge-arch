export type BuildState = 'idle' | 'queued' | 'building' | 'success' | 'failed';

export interface BuildStatus {
  workspaceId: string;
  state: BuildState;
  /** Ada permintaan baru selama build berjalan; build ulang setelah selesai. */
  pending: boolean;
  requestedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
  /** Commit yang terakhir berhasil dibangun. */
  lastSuccessCommit: string | null;
  error: string | null;
}

export interface BuildJobResult {
  commit: string;
}

/** Menjalankan satu build; harus melempar error bila gagal. */
export type BuildRunner = (workspaceId: string) => Promise<BuildJobResult>;

export interface BuildQueueOptions {
  runner: BuildRunner;
  /** Jeda sejak permintaan terakhir sebelum build dimulai (D-006: 3–5 detik). */
  debounceMs: number;
  now?: () => Date;
  onError?: (workspaceId: string, error: unknown) => void;
}

/**
 * Antrean build reader (D-006): concurrency 1 untuk seluruh API, debounce per workspace,
 * dan permintaan selama build berjalan digabung menjadi satu build ulang.
 */
export class BuildQueue {
  readonly #statuses = new Map<string, BuildStatus>();
  readonly #timers = new Map<string, ReturnType<typeof setTimeout>>();
  readonly #ready: string[] = [];
  #running: string | null = null;
  #idleWaiters: (() => void)[] = [];

  constructor(private readonly options: BuildQueueOptions) {}

  status(workspaceId: string): BuildStatus {
    return { ...(this.#statuses.get(workspaceId) ?? emptyStatus(workspaceId)) };
  }

  /** Minta build; beberapa permintaan dalam jendela debounce menjadi satu build. */
  request(workspaceId: string): BuildStatus {
    const status = this.#mutable(workspaceId);
    status.requestedAt = this.#now();

    if (this.#running === workspaceId) {
      status.pending = true;
      return this.status(workspaceId);
    }
    if (this.#ready.includes(workspaceId)) return this.status(workspaceId);

    status.state = 'queued';
    status.error = null;
    clearTimeout(this.#timers.get(workspaceId));
    this.#timers.set(
      workspaceId,
      setTimeout(() => {
        this.#timers.delete(workspaceId);
        this.#ready.push(workspaceId);
        void this.#drain();
      }, this.options.debounceMs),
    );
    return this.status(workspaceId);
  }

  /** Selesai bila tidak ada build berjalan, antre, atau menunggu debounce (untuk test/shutdown). */
  whenIdle(): Promise<void> {
    if (this.#isIdle()) return Promise.resolve();
    return new Promise((resolve) => this.#idleWaiters.push(resolve));
  }

  /** Batalkan timer debounce yang belum jalan (shutdown). */
  dispose(): void {
    for (const timer of this.#timers.values()) clearTimeout(timer);
    this.#timers.clear();
  }

  async #drain(): Promise<void> {
    if (this.#running) return;
    const workspaceId = this.#ready.shift();
    if (!workspaceId) {
      this.#notifyIdle();
      return;
    }

    const status = this.#mutable(workspaceId);
    this.#running = workspaceId;
    status.state = 'building';
    status.pending = false;
    status.startedAt = this.#now();
    status.finishedAt = null;
    status.durationMs = null;
    const started = this.options.now?.().getTime() ?? Date.now();

    try {
      const result = await this.options.runner(workspaceId);
      status.state = 'success';
      status.lastSuccessCommit = result.commit;
      status.error = null;
    } catch (error) {
      status.state = 'failed';
      status.error = error instanceof Error ? error.message : String(error);
      this.options.onError?.(workspaceId, error);
    } finally {
      status.finishedAt = this.#now();
      status.durationMs = (this.options.now?.().getTime() ?? Date.now()) - started;
      this.#running = null;
    }

    if (status.pending) {
      status.pending = false;
      this.request(workspaceId);
    }
    await this.#drain();
  }

  #isIdle(): boolean {
    return !this.#running && this.#ready.length === 0 && this.#timers.size === 0;
  }

  #notifyIdle(): void {
    if (!this.#isIdle()) return;
    const waiters = this.#idleWaiters;
    this.#idleWaiters = [];
    for (const resolve of waiters) resolve();
  }

  #mutable(workspaceId: string): BuildStatus {
    let status = this.#statuses.get(workspaceId);
    if (!status) {
      status = emptyStatus(workspaceId);
      this.#statuses.set(workspaceId, status);
    }
    return status;
  }

  #now(): string {
    return (this.options.now?.() ?? new Date()).toISOString();
  }
}

function emptyStatus(workspaceId: string): BuildStatus {
  return {
    workspaceId,
    state: 'idle',
    pending: false,
    requestedAt: null,
    startedAt: null,
    finishedAt: null,
    durationMs: null,
    lastSuccessCommit: null,
    error: null,
  };
}
