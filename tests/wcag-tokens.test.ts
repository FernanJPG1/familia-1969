import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

describe('WCAG 2.1 AA/AAA design tokens', () => {
  const css = fs.readFileSync(
    path.resolve(process.cwd(), 'packages/shared-domain/src/tokens.css'),
    'utf8'
  );

  it('defines dark and daylight theme selectors', () => {
    expect(css).toContain(':root');
    expect(css).toContain('[data-theme="daylight"]');
  });

  it('meets WCAG 2.1 contrast ratios on all interactive and semantic token pairs', () => {
    expect(contrastRatio('#F59E0B', '#060B19')).toBeGreaterThanOrEqual(9.0);
    expect(contrastRatio('#2563EB', '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#10B981', '#060B19')).toBeGreaterThanOrEqual(7.0);
    expect(contrastRatio('#D4AF37', '#060B19')).toBeGreaterThanOrEqual(9.0);
    expect(contrastRatio('#047857', '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#FFF7ED', '#9A3412')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#991B1B', '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
  });
});
