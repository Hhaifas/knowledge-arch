import { z } from 'zod';
import { readerSiteUrl } from './reader-url';

/**
 * Jembatan panel Reader di dashboard analitik (D-059). Situs reader berisi JS penulis, jadi
 * studio hanya **menerima** pesan dari origin situs yang diharapkan dan tidak pernah mengirim
 * perintah ke situs; navigasi dilakukan dengan mengganti `src` iframe.
 */

/**
 * Sandbox iframe Reader. `allow-same-origin` diperlukan situs (pencarian lokal, mode gelap di
 * localStorage) dan aman karena origin situs berbeda dari studio, sehingga situs tetap tidak bisa
 * menyentuh halaman studio. Tanpa `allow-top-navigation`: situs tidak bisa membawa pergi studio.
 */
export const READER_FRAME_SANDBOX =
  'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox';

const ReaderPageMessage = z.object({
  type: z.literal('ka:reader-page'),
  version: z.literal(1),
  site: z.string().max(64).nullable(),
  path: z.string().startsWith('/').max(512),
  source: z
    .string()
    .max(512)
    .regex(/^docs\/.+\.mdx?$/i)
    .refine((s) => !s.split('/').includes('..'))
    .nullable(),
  title: z.string().max(200),
});

export type ReaderPage = z.infer<typeof ReaderPageMessage>;

/** Origin situs reader workspace (dari template `NEXT_PUBLIC_READER_URL`); null bila tidak valid. */
export function readerOrigin(template: string, workspaceId: string): string | null {
  try {
    return new URL(readerSiteUrl(template, workspaceId, '/')).origin;
  } catch {
    return null;
  }
}

/** Pesan valid dari situs yang diharapkan, atau null untuk semua yang lain (diabaikan). */
export function parseReaderMessage(
  event: Pick<MessageEvent, 'origin' | 'data'>,
  expectedOrigin: string | null,
): ReaderPage | null {
  if (!expectedOrigin || event.origin !== expectedOrigin) return null;
  const parsed = ReaderPageMessage.safeParse(event.data);
  return parsed.success ? parsed.data : null;
}
