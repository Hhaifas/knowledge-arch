/**
 * Render Mermaid → SVG, dimuat malas (paket mermaid besar; hanya diunduh saat ada diagram).
 * `securityLevel: 'strict'`: label HTML disanitasi dan klik/skrip di diagram dimatikan.
 */

import type Mermaid from 'mermaid';

type MermaidApi = typeof Mermaid;

let loading: Promise<MermaidApi> | null = null;
let currentTheme: 'light' | 'dark' | null = null;
let counter = 0;
// mermaid memakai state global; render paralel bisa saling menimpa, jadi diserialkan.
let queue: Promise<unknown> = Promise.resolve();

function load(): Promise<MermaidApi> {
  loading ??= import('mermaid').then((m) => m.default);
  return loading;
}

export type MermaidResult = { svg: string; error: null } | { svg: null; error: string };

export function renderMermaid(code: string, theme: 'light' | 'dark'): Promise<MermaidResult> {
  const job = queue.then(async (): Promise<MermaidResult> => {
    const mermaid = await load();
    if (currentTheme !== theme) {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: theme === 'dark' ? 'dark' : 'default',
      });
      currentTheme = theme;
    }
    try {
      await mermaid.parse(code);
      const { svg } = await mermaid.render(`ka-mermaid-${++counter}`, code);
      return { svg, error: null };
    } catch (error) {
      // mermaid kadang meninggalkan elemen sementara saat gagal.
      document.getElementById(`dka-mermaid-${counter}`)?.remove();
      return { svg: null, error: error instanceof Error ? error.message : String(error) };
    }
  });
  queue = job.catch(() => undefined);
  return job;
}
