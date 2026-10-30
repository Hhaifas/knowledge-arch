import { titleFromFilename } from './paths';

/**
 * Template file baru (SPEC 5.4 no. 7). Isinya Markdown biasa + admonition, sehingga aman
 * untuk `.md` maupun `.mdx` dan bisa dibuka di editor visual tanpa konversi.
 */
export const TEMPLATE_IDS = ['blank', 'tutorial', 'api', 'changelog', 'adr'] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

const yamlString = (value: string) => JSON.stringify(value);

function frontmatter(fields: Record<string, string | string[]>): string {
  const lines = Object.entries(fields).map(([key, value]) =>
    Array.isArray(value) ? `${key}: [${value.join(', ')}]` : `${key}: ${yamlString(value)}`,
  );
  return `---\n${lines.join('\n')}\n---\n\n`;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

const builders: Record<TemplateId, (title: string) => string> = {
  blank: (title) => `${frontmatter({ title })}# ${title}\n\n`,

  tutorial: (title) =>
    `${frontmatter({ title, description: `Tutorial langkah demi langkah: ${title}.`, tags: ['tutorial'] })}` +
    `# ${title}\n\n` +
    `Apa yang akan Anda capai di akhir tutorial ini.\n\n` +
    `:::info[Prasyarat]\n\n- Alat atau akses yang dibutuhkan\n- Pengetahuan dasar yang diasumsikan\n\n:::\n\n` +
    `## Langkah 1: Persiapan\n\nJelaskan langkah pertama.\n\n` +
    `\`\`\`bash\nperintah-contoh --opsi\n\`\`\`\n\n` +
    `## Langkah 2: Lakukan\n\nJelaskan langkah berikutnya.\n\n` +
    `## Langkah 3: Periksa hasil\n\nCara memastikan semuanya berhasil.\n\n` +
    `:::tip\n\nTips atau jalan pintas yang berguna.\n\n:::\n\n` +
    `## Selanjutnya\n\n- Tautan ke dokumen terkait\n`,

  api: (title) =>
    `${frontmatter({ title, description: `Referensi API: ${title}.`, tags: ['api'] })}` +
    `# ${title}\n\n` +
    `Ringkasan singkat endpoint atau fungsi ini.\n\n` +
    `## Permintaan\n\n\`\`\`http\nGET /sumber/{id}\n\`\`\`\n\n` +
    `### Parameter\n\n| Nama | Tipe | Wajib | Keterangan |\n| ---- | ---- | ----- | ---------- |\n| \`id\` | string | ya | ID sumber |\n\n` +
    `## Respons\n\n\`\`\`json\n{\n  "id": "abc",\n  "nama": "Contoh"\n}\n\`\`\`\n\n` +
    `### Kode status\n\n| Kode | Arti |\n| ---- | ---- |\n| 200 | Berhasil |\n| 404 | Tidak ditemukan |\n\n` +
    `:::warning\n\nCatatan tentang batasan, rate limit, atau perilaku khusus.\n\n:::\n`,

  changelog: (title) =>
    `${frontmatter({ title, description: 'Catatan perubahan per rilis.', tags: ['changelog'] })}` +
    `# ${title}\n\n` +
    `## [Belum dirilis]\n\n### Ditambahkan\n\n- \n\n### Diubah\n\n- \n\n### Diperbaiki\n\n- \n\n` +
    `## [1.0.0] - ${today()}\n\n### Ditambahkan\n\n- Rilis pertama.\n`,

  adr: (title) =>
    `${frontmatter({ title, description: `Catatan keputusan arsitektur: ${title}.`, tags: ['adr'] })}` +
    `# ${title}\n\n` +
    `- **Status:** Diusulkan\n- **Tanggal:** ${today()}\n\n` +
    `## Konteks\n\nMasalah atau kebutuhan yang mendorong keputusan ini.\n\n` +
    `## Keputusan\n\nApa yang diputuskan.\n\n` +
    `## Alternatif yang dipertimbangkan\n\n1. Alternatif A: kelebihan dan kekurangan.\n2. Alternatif B: kelebihan dan kekurangan.\n\n` +
    `## Konsekuensi\n\nDampak, trade-off, dan hal yang perlu dipantau.\n`,
};

/** Isi file baru dari template; judul diturunkan dari nama file. */
export function templateContent(id: TemplateId, fileName: string): string {
  return builders[id](titleFromFilename(fileName));
}
