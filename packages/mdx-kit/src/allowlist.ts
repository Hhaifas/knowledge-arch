/**
 * Allowlist komponen MDX yang boleh dipakai dokumen workspace (SPEC 5.2, 8).
 * Implementasi komponennya menyusul di Fase 2; Fase 0 hanya menetapkan kontraknya.
 */
export const allowedComponents = [
  'Tabs',
  'TabItem',
  'Admonition',
  'Cards',
  'Card',
  'Steps',
] as const;

export type AllowedComponent = (typeof allowedComponents)[number];

export function isAllowedComponent(name: string): name is AllowedComponent {
  return (allowedComponents as readonly string[]).includes(name);
}
