export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center gap-6 px-6">
      <span className="w-fit rounded-md bg-accent-subtle px-2.5 py-1 font-mono text-xs text-accent">
        Fase 0 · Fondasi
      </span>
      <h1 className="text-4xl font-semibold tracking-tight">knowledge-arch Studio</h1>
      <p className="text-lg text-muted-foreground">
        Tulis, kelola, dan publikasikan dokumentasi Markdown/MDX yang tersimpan di Git.
      </p>
      <div className="rounded-lg border bg-surface p-4 text-sm text-surface-foreground shadow-sm">
        Editor, file explorer, dan riwayat menyusul di Fase 3.
      </div>
    </main>
  );
}
