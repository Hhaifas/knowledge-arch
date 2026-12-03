/** Escape teks untuk HTML (isi elemen dan nilai atribut bertanda kutip). */
export const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
