/**
 * A drift guard on text-layer.css. The sheet was distilled from pdf.js's own
 * and the distilling dropped the rules that keep a selection on the words: a
 * drag past a line's end then selected the rest of the page and the next
 * column, and every selected line drew a bar at the page's left edge. Only a
 * real browser shows that, so this pins the rules themselves.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { END_OF_CONTENT_CLASS, SELECTING_CLASS } from './text-layer-selecting';

const css = readFileSync(path.join(import.meta.dirname, 'text-layer.css'), 'utf8');

function rule(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start, `text-layer.css has no rule for ${selector}`).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf('}', start));
}

describe('text-layer.css', () => {
  it('parks the drag cover below the spans, unselectable', () => {
    const cover = rule(`.textLayer .${END_OF_CONTENT_CLASS}`);
    expect(cover).toContain('position: absolute');
    expect(cover).toContain('inset: 100% 0 0');
    expect(cover).toContain('z-index: 0');
    expect(cover).toContain('user-select: none');
  });

  it('stretches the cover over the page while a drag is under way', () => {
    expect(rule(`.textLayer.${SELECTING_CLASS} .${END_OF_CONTENT_CLASS}`)).toContain('top: 0');
  });

  it('never paints a selected line break', () => {
    expect(rule('.textLayer br::selection')).toContain('background: transparent');
  });
});
