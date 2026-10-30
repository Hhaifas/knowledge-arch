import type { DocFormat } from '@knowledge-arch/mdx-kit/format';

export const MERMAID_TEMPLATE = 'flowchart LR\n  A[Mulai] --> B{Cek}\n  B -->|Ya| C[Selesai]';

/** Penanda posisi kursor setelah sisip; di source menjadi placeholder snippet CodeMirror. */
const CURSOR = '\u0001';

export interface SlashCommand {
  id:
    | 'note'
    | 'tip'
    | 'warning'
    | 'tabs'
    | 'code'
    | 'table'
    | 'image'
    | 'mermaid'
    | 'math'
    | 'heading'
    | 'quote';
  /** Kata kunci tambahan untuk pencarian (label sudah otomatis ikut). */
  keywords: string[];
  /** Markdown yang disisipkan; `image` ditangani khusus (unggah gambar). */
  markdown: string | null;
  /** Hanya untuk format ini (mis. Tabs butuh MDX). */
  formats?: DocFormat[];
  /** Tersedia di editor visual (math hanya bisa diedit di source, D-032). */
  visual: boolean;
}

/**
 * Isi slash menu (SPEC 5.4 no. 4): `/` menyisipkan admonition, tabs, code block, tabel,
 * gambar, diagram Mermaid, dan math. Satu daftar untuk editor source dan visual.
 */
export const SLASH_COMMANDS: SlashCommand[] = [
  { id: 'heading', keywords: ['judul', 'h2'], markdown: `## ${CURSOR}`, visual: true },
  {
    id: 'note',
    keywords: ['admonition', 'catatan', 'callout'],
    markdown: `:::note\n\n${CURSOR}\n\n:::`,
    visual: true,
  },
  {
    id: 'tip',
    keywords: ['admonition', 'saran'],
    markdown: `:::tip\n\n${CURSOR}\n\n:::`,
    visual: true,
  },
  {
    id: 'warning',
    keywords: ['admonition', 'peringatan', 'bahaya'],
    markdown: `:::warning\n\n${CURSOR}\n\n:::`,
    visual: true,
  },
  {
    id: 'tabs',
    keywords: ['tab', 'tabitem'],
    markdown:
      `<Tabs>\n  <TabItem value="a" label="Tab A" default>\n\n${CURSOR}\n\n  </TabItem>\n` +
      `  <TabItem value="b" label="Tab B">\n\nIsi tab B\n\n  </TabItem>\n</Tabs>`,
    formats: ['mdx'],
    visual: true,
  },
  {
    id: 'code',
    keywords: ['kode', 'snippet', 'pre'],
    markdown: `\`\`\`bash\n${CURSOR}\n\`\`\``,
    visual: true,
  },
  {
    id: 'table',
    keywords: ['tabel', 'grid'],
    markdown: `| Kolom 1 | Kolom 2 |\n| ------- | ------- |\n| ${CURSOR} |  |`,
    visual: true,
  },
  { id: 'image', keywords: ['gambar', 'foto', 'upload', 'unggah'], markdown: null, visual: true },
  {
    id: 'mermaid',
    keywords: ['diagram', 'flowchart', 'grafik'],
    markdown: `\`\`\`mermaid\n${MERMAID_TEMPLATE}${CURSOR}\n\`\`\``,
    visual: true,
  },
  {
    id: 'math',
    keywords: ['rumus', 'katex', 'latex'],
    markdown: `$$\n${CURSOR}\n$$`,
    visual: false,
  },
  { id: 'quote', keywords: ['kutipan', 'blockquote'], markdown: `> ${CURSOR}`, visual: true },
];

export function slashCommandsFor(format: DocFormat, mode: 'source' | 'visual'): SlashCommand[] {
  return SLASH_COMMANDS.filter(
    (c) => (!c.formats || c.formats.includes(format)) && (mode === 'source' || c.visual),
  );
}

/** Snippet CodeMirror (`${}` = posisi kursor). `$`/`#` diikuti `{` di-escape. */
export function toSnippet(markdown: string): string {
  return markdown.replace(/([$#])\{/g, '\\$1{').replace(CURSOR, '${}');
}

/** Markdown tanpa penanda kursor (untuk editor visual). */
export function toPlainMarkdown(markdown: string): string {
  return markdown.replace(CURSOR, '');
}

/** Cocokkan query slash menu dengan label terjemahan dan kata kunci. */
export function matchSlashCommand(command: SlashCommand, label: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [label, command.id, ...command.keywords].some((k) => k.toLowerCase().includes(q));
}
