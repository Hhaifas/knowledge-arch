import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { contrastRatio } from './contrast';
import { colorTokenNames, colors } from './tokens';

const css = readFileSync(fileURLToPath(new URL('./tokens.css', import.meta.url)), 'utf8');

/** Ambil deklarasi `--ka-*` dari blok CSS pertama yang cocok dengan pola. */
function cssVars(selectorPattern: RegExp): Map<string, string> {
  const block = selectorPattern.exec(css)?.[1] ?? '';
  const vars = new Map<string, string>();
  for (const m of block.matchAll(/--ka-([\w-]+):\s*([^;]+);/g)) {
    if (m[1] && m[2]) vars.set(m[1], m[2].trim());
  }
  return vars;
}

describe('design tokens', () => {
  it('light dan dark punya set token yang sama', () => {
    expect(Object.keys(colors.light).sort()).toEqual([...colorTokenNames].sort());
    expect(Object.keys(colors.dark).sort()).toEqual([...colorTokenNames].sort());
  });

  it('tokens.css sinkron dengan tokens.ts', () => {
    const light = cssVars(/^:root\s*\{([^}]*)\}/m);
    const darkForced = cssVars(/:root\.dark\s*\{([^}]*)\}/);
    const darkSystem = cssVars(/:root:not\(\[data-theme='light'\]\):not\(\.light\)\s*\{([^}]*)\}/);
    for (const name of colorTokenNames) {
      expect(light.get(name), `light ${name}`).toBe(colors.light[name]);
      expect(darkForced.get(name), `dark ${name}`).toBe(colors.dark[name]);
      expect(darkSystem.get(name), `dark (sistem) ${name}`).toBe(colors.dark[name]);
    }
  });

  it.each(['light', 'dark'] as const)('kontras teks memenuhi WCAG AA (%s)', (scheme) => {
    const c = colors[scheme];
    expect(contrastRatio(c.foreground, c.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c['muted-foreground'], c.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c['muted-foreground'], c.muted)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c['accent-foreground'], c.accent)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.accent, c.background)).toBeGreaterThanOrEqual(4.5);
  });
});
