/**
 * Design tokens bersama untuk reader dan studio (SPEC 6).
 * Palet netral zinc + aksen indigo, radius 10–12px, Inter + JetBrains Mono.
 * Sumber kebenaran untuk `tokens.css`; test memastikan keduanya sinkron.
 */

export const colorTokenNames = [
  'background',
  'foreground',
  'muted',
  'muted-foreground',
  'surface',
  'surface-foreground',
  'border',
  'ring',
  'accent',
  'accent-foreground',
  'accent-subtle',
  'success',
  'warning',
  'danger',
] as const;

export type ColorTokenName = (typeof colorTokenNames)[number];
export type ColorScheme = Record<ColorTokenName, string>;

export const colors: { light: ColorScheme; dark: ColorScheme } = {
  light: {
    background: '#ffffff',
    foreground: '#18181b', // zinc-900
    muted: '#f4f4f5', // zinc-100
    'muted-foreground': '#52525b', // zinc-600
    surface: '#fafafa', // zinc-50
    'surface-foreground': '#18181b',
    border: '#e4e4e7', // zinc-200
    ring: '#6366f1', // indigo-500
    accent: '#4f46e5', // indigo-600
    'accent-foreground': '#ffffff',
    'accent-subtle': '#eef2ff', // indigo-50
    success: '#15803d',
    warning: '#b45309',
    danger: '#b91c1c',
  },
  dark: {
    background: '#09090b', // zinc-950
    foreground: '#fafafa',
    muted: '#18181b',
    'muted-foreground': '#a1a1aa', // zinc-400
    surface: '#111113',
    'surface-foreground': '#fafafa',
    border: '#27272a', // zinc-800
    ring: '#818cf8', // indigo-400
    accent: '#818cf8',
    'accent-foreground': '#09090b',
    'accent-subtle': '#1e1b4b', // indigo-950
    success: '#4ade80',
    warning: '#fbbf24',
    danger: '#f87171',
  },
};

export const radius = {
  sm: '6px',
  md: '10px',
  lg: '12px',
} as const;

export const fonts = {
  sans: "'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
  mono: "'JetBrains Mono', ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace",
} as const;

export const shadows = {
  sm: '0 1px 2px 0 rgb(0 0 0 / 0.05)',
  md: '0 4px 12px -2px rgb(0 0 0 / 0.08), 0 2px 4px -2px rgb(0 0 0 / 0.04)',
} as const;
