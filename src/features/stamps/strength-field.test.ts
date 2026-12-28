import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StrengthField } from './strength-field';

describe('the watermark strength slider', () => {
  const slider = (opacity: number) =>
    renderToStaticMarkup(createElement(StrengthField, { opacity, onChange: () => undefined }));

  it('is a native range from 5% to 100% in steps of 5, on the brand color', () => {
    const html = slider(0.2);
    expect(html).toContain('type="range"');
    expect(html).toContain('min="5"');
    expect(html).toContain('max="100"');
    expect(html).toContain('step="5"');
    expect(html).toContain('value="20"');
    expect(html).toContain('accent-brand-600');
  });

  it('shows the strength as a percentage, with Lighter and Darker at the ends', () => {
    const html = slider(0.45);
    expect(html).toContain('>Strength<');
    expect(html).toContain('>45%<');
    expect(html).toContain('aria-valuetext="45%"');
    expect(html.indexOf('Lighter')).toBeLessThan(html.indexOf('Darker'));
    expect(html).not.toContain('0–1');
  });
});
