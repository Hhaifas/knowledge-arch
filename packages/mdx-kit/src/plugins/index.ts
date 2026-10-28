import rehypeKatex from 'rehype-katex';
import remarkMath from 'remark-math';

export {
  allowedImportSources,
  checkImportSource,
  remarkImportAllowlist,
  type ImportAllowlistOptions,
} from './import-allowlist';

/**
 * Plugin remark/rehype tambahan yang dipakai reader dan preview studio (D-007).
 * Docusaurus sudah menyertakan GFM, admonition (directive), dan heading id; preview
 * studio menambahkan padanannya sendiri di Fase 3.
 */
export const remarkPlugins = [remarkMath];
export const rehypePlugins = [rehypeKatex];
