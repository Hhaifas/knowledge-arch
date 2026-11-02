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

/** Teks template per bahasa antarmuka (i18n, SPEC 6). */
const TEXT = {
  id: {
    tutorialDesc: (t: string) => `Tutorial langkah demi langkah: ${t}.`,
    tutorialIntro: 'Apa yang akan Anda capai di akhir tutorial ini.',
    prereq: 'Prasyarat',
    prereqItems: ['Alat atau akses yang dibutuhkan', 'Pengetahuan dasar yang diasumsikan'],
    step1: 'Langkah 1: Persiapan',
    step1Body: 'Jelaskan langkah pertama.',
    command: 'perintah-contoh --opsi',
    step2: 'Langkah 2: Lakukan',
    step2Body: 'Jelaskan langkah berikutnya.',
    step3: 'Langkah 3: Periksa hasil',
    step3Body: 'Cara memastikan semuanya berhasil.',
    tip: 'Tips atau jalan pintas yang berguna.',
    next: 'Selanjutnya',
    nextItem: 'Tautan ke dokumen terkait',
    apiDesc: (t: string) => `Referensi API: ${t}.`,
    apiIntro: 'Ringkasan singkat endpoint atau fungsi ini.',
    request: 'Permintaan',
    resource: '/sumber/{id}',
    params: 'Parameter',
    paramTable:
      '| Nama | Tipe | Wajib | Keterangan |\n| ---- | ---- | ----- | ---------- |\n| `id` | string | ya | ID sumber |',
    response: 'Respons',
    sample: '{\n  "id": "abc",\n  "nama": "Contoh"\n}',
    status: 'Kode status',
    statusTable: '| Kode | Arti |\n| ---- | ---- |\n| 200 | Berhasil |\n| 404 | Tidak ditemukan |',
    apiWarning: 'Catatan tentang batasan, rate limit, atau perilaku khusus.',
    changelogDesc: 'Catatan perubahan per rilis.',
    unreleased: 'Belum dirilis',
    added: 'Ditambahkan',
    changed: 'Diubah',
    fixed: 'Diperbaiki',
    firstRelease: 'Rilis pertama.',
    adrDesc: (t: string) => `Catatan keputusan arsitektur: ${t}.`,
    adrProposed: 'Diusulkan',
    adrDate: 'Tanggal',
    context: 'Konteks',
    contextBody: 'Masalah atau kebutuhan yang mendorong keputusan ini.',
    decision: 'Keputusan',
    decisionBody: 'Apa yang diputuskan.',
    alternatives: 'Alternatif yang dipertimbangkan',
    alternativesBody:
      '1. Alternatif A: kelebihan dan kekurangan.\n2. Alternatif B: kelebihan dan kekurangan.',
    consequences: 'Konsekuensi',
    consequencesBody: 'Dampak, trade-off, dan hal yang perlu dipantau.',
  },
  en: {
    tutorialDesc: (t: string) => `Step-by-step tutorial: ${t}.`,
    tutorialIntro: 'What you will achieve by the end of this tutorial.',
    prereq: 'Prerequisites',
    prereqItems: ['Tools or access you need', 'Background knowledge assumed'],
    step1: 'Step 1: Prepare',
    step1Body: 'Describe the first step.',
    command: 'example-command --option',
    step2: 'Step 2: Do it',
    step2Body: 'Describe the next step.',
    step3: 'Step 3: Check the result',
    step3Body: 'How to verify that everything worked.',
    tip: 'A useful tip or shortcut.',
    next: 'Next steps',
    nextItem: 'Links to related documents',
    apiDesc: (t: string) => `API reference: ${t}.`,
    apiIntro: 'A short summary of this endpoint or function.',
    request: 'Request',
    resource: '/resources/{id}',
    params: 'Parameters',
    paramTable:
      '| Name | Type | Required | Description |\n| ---- | ---- | -------- | ----------- |\n| `id` | string | yes | Resource ID |',
    response: 'Response',
    sample: '{\n  "id": "abc",\n  "name": "Example"\n}',
    status: 'Status codes',
    statusTable: '| Code | Meaning |\n| ---- | ------- |\n| 200 | Success |\n| 404 | Not found |',
    apiWarning: 'Notes about limits, rate limiting, or special behavior.',
    changelogDesc: 'Release-by-release change log.',
    unreleased: 'Unreleased',
    added: 'Added',
    changed: 'Changed',
    fixed: 'Fixed',
    firstRelease: 'First release.',
    adrDesc: (t: string) => `Architecture decision record: ${t}.`,
    adrProposed: 'Proposed',
    adrDate: 'Date',
    context: 'Context',
    contextBody: 'The problem or need that drives this decision.',
    decision: 'Decision',
    decisionBody: 'What was decided.',
    alternatives: 'Alternatives considered',
    alternativesBody: '1. Alternative A: pros and cons.\n2. Alternative B: pros and cons.',
    consequences: 'Consequences',
    consequencesBody: 'Impact, trade-offs, and things to monitor.',
  },
} as const;

export type TemplateLocale = keyof typeof TEXT;
type Text = (typeof TEXT)[TemplateLocale];

const fence = (lang: string, body: string) => `\`\`\`${lang}\n${body}\n\`\`\`\n\n`;

const builders: Record<TemplateId, (title: string, x: Text) => string> = {
  blank: (title) => `${frontmatter({ title })}# ${title}\n\n`,

  tutorial: (title, x) =>
    `${frontmatter({ title, description: x.tutorialDesc(title), tags: ['tutorial'] })}` +
    `# ${title}\n\n` +
    `${x.tutorialIntro}\n\n` +
    `:::info[${x.prereq}]\n\n${x.prereqItems.map((i) => `- ${i}`).join('\n')}\n\n:::\n\n` +
    `## ${x.step1}\n\n${x.step1Body}\n\n` +
    fence('bash', x.command) +
    `## ${x.step2}\n\n${x.step2Body}\n\n` +
    `## ${x.step3}\n\n${x.step3Body}\n\n` +
    `:::tip\n\n${x.tip}\n\n:::\n\n` +
    `## ${x.next}\n\n- ${x.nextItem}\n`,

  api: (title, x) =>
    `${frontmatter({ title, description: x.apiDesc(title), tags: ['api'] })}` +
    `# ${title}\n\n` +
    `${x.apiIntro}\n\n` +
    `## ${x.request}\n\n${fence('http', `GET ${x.resource}`)}` +
    `### ${x.params}\n\n${x.paramTable}\n\n` +
    `## ${x.response}\n\n${fence('json', x.sample)}` +
    `### ${x.status}\n\n${x.statusTable}\n\n` +
    `:::warning\n\n${x.apiWarning}\n\n:::\n`,

  changelog: (title, x) =>
    `${frontmatter({ title, description: x.changelogDesc, tags: ['changelog'] })}` +
    `# ${title}\n\n` +
    `## [${x.unreleased}]\n\n### ${x.added}\n\n- \n\n### ${x.changed}\n\n- \n\n### ${x.fixed}\n\n- \n\n` +
    `## [1.0.0] - ${today()}\n\n### ${x.added}\n\n- ${x.firstRelease}\n`,

  adr: (title, x) =>
    `${frontmatter({ title, description: x.adrDesc(title), tags: ['adr'] })}` +
    `# ${title}\n\n` +
    `- **Status:** ${x.adrProposed}\n- **${x.adrDate}:** ${today()}\n\n` +
    `## ${x.context}\n\n${x.contextBody}\n\n` +
    `## ${x.decision}\n\n${x.decisionBody}\n\n` +
    `## ${x.alternatives}\n\n${x.alternativesBody}\n\n` +
    `## ${x.consequences}\n\n${x.consequencesBody}\n`,
};

/** Isi file baru dari template; judul diturunkan dari nama file, teks mengikuti bahasa UI. */
export function templateContent(
  id: TemplateId,
  fileName: string,
  locale: TemplateLocale = 'id',
): string {
  return builders[id](titleFromFilename(fileName), TEXT[locale]);
}
