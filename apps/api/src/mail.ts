import { createTransport } from 'nodemailer';
import type { Env } from './env.ts';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  /** `console` hanya di luar produksi: isi email (termasuk tautan) ditulis ke log. */
  readonly kind: 'smtp' | 'console' | 'memory';
  send(message: MailMessage): Promise<void>;
}

/**
 * Pengirim email untuk magic link. SMTP bila `SMTP_URL` diisi; tanpa SMTP, di luar produksi
 * email ditulis ke log API (memudahkan pengembangan), dan di produksi magic link nonaktif.
 */
export function createMailer(env: Env): Mailer | null {
  if (env.SMTP_URL) {
    const transport = createTransport(env.SMTP_URL);
    return {
      kind: 'smtp',
      async send(message) {
        await transport.sendMail({ from: env.MAIL_FROM, ...message });
      },
    };
  }
  if (env.NODE_ENV === 'production') return null;
  return {
    kind: 'console',
    send(message) {
      console.info(`[mail] Untuk ${message.to}: ${message.subject}\n${message.text}`);
      return Promise.resolve();
    },
  };
}

/** Mailer untuk test: menyimpan pesan di memori. */
export function memoryMailer(): Mailer & { sent: MailMessage[] } {
  const sent: MailMessage[] = [];
  return {
    kind: 'memory',
    sent,
    send(message) {
      sent.push(message);
      return Promise.resolve();
    },
  };
}
