/**
 * Red team round 6, the low findings on faint text.
 *
 * (a) Called without a renderer, the scrub removed a pale grey watermark (247
 *     of 255) that is plainly legible: likeness of colour alone must never
 *     remove anything. It is named, and only drawing the page settles it.
 * (b) Drawn, the same watermark was offered as "something other PDF readers
 *     will not show", which is false: it is faint text that shows.
 * (c) Text two levels off white IS removed once drawing finds it unseeable,
 *     and the receipt counts that kind apart.
 */

import { describe, expect, it } from 'vitest';
import { scrubMetadata } from './scrub';
import { FAINT_LABEL } from './scrub-choices';
import { hiddenFindings } from './scrub-findings';
import { forensicHits } from './scrub-forensics.testkit';
import { loadPdf } from './pdf-io';
import { RenderBook } from './scrub-render-book';
import { nodeRenderPort } from './scrub-render.testkit';
import { scanHiddenText, type HiddenCheck } from './scrub-text';
import { rawPage, textAt } from './scrub-text-raw.testkit';

const OPTIONS = { clearInfoDict: true, clearXmp: true, removeAttachments: true };

function grey(level: number): string {
  return `${(level / 255).toFixed(5)} g`;
}

const WATERMARK = textAt('ZQXWATERMARK', { pre: grey(247), size: 40 });
const NEARLY_WHITE = textAt('ZQXNEARLYWHITE', { pre: grey(253) });
const WHITE = textAt('ZQXPUREWHITE', { pre: '1 g', y: 500 });

function drawing(): HiddenCheck {
  return { book: new RenderBook(), run: { port: nodeRenderPort } };
}

describe('faint text, read from the file alone (no renderer)', () => {
  it('does not remove a pale grey watermark: it is named instead', async () => {
    const bytes = await rawPage([WATERMARK, WHITE]);
    const result = await scrubMetadata(bytes, OPTIONS);
    expect(forensicHits(result.bytes, 'ZQXWATERMARK')).toBeGreaterThan(0);
    expect(result.detail.couldNotCheck).toContain(
      'text almost the color of what is behind it – too faint to tell from the file alone if it shows (page 1)'
    );
    // Text in exactly the paper's colour is not a matter of likeness: it still goes.
    expect(forensicHits(result.bytes, 'ZQXPUREWHITE')).toBe(0);
    expect(result.detail.clearedFields).toContain('Text nobody can see (1)');
  });

  it('does not remove text two levels off white either, and points at it', async () => {
    const document = await loadPdf(await rawPage(NEARLY_WHITE));
    const scan = await scanHiddenText(document);
    expect(scan.hiddenText.count).toBe(0);
    expect(scan.passages.map((passage) => passage.kind)).toEqual(['too-faint']);
    const result = await scrubMetadata(await rawPage(NEARLY_WHITE), OPTIONS);
    expect(forensicHits(result.bytes, 'ZQXNEARLYWHITE')).toBeGreaterThan(0);
  });
});

describe('faint text, with the pages drawn', () => {
  it('keeps the watermark and names it for what it is', async () => {
    const bytes = await rawPage(WATERMARK);
    const result = await scrubMetadata(bytes, OPTIONS, drawing());
    expect(forensicHits(result.bytes, 'ZQXWATERMARK')).toBeGreaterThan(0);
    const said = result.detail.couldNotCheck.join(' | ');
    expect(said).toContain('very faint text that does show on the page');
    expect(said).not.toContain('other PDF readers');
    expect(result.detail.passages?.map((passage) => passage.kind)).toEqual(['faint-shows']);
  });

  it('removes text two levels off white and counts it as too faint to see', async () => {
    const bytes = await rawPage([NEARLY_WHITE, WHITE]);
    const findings = await hiddenFindings(await loadPdf(bytes), drawing());
    const line = findings.findings.find((finding) => finding.category === 'hidden-text');
    expect(line).toMatchObject({ count: 2, pages: [1] });
    expect(line?.note).toBe(
      '1 passage is too faint to see (page 1): within 2 of 255 brightness levels of what is behind it.'
    );
    const result = await scrubMetadata(bytes, OPTIONS, drawing());
    expect(forensicHits(result.bytes, 'ZQXNEARLYWHITE')).toBe(0);
    expect(forensicHits(result.bytes, 'ZQXPUREWHITE')).toBe(0);
    expect(result.detail.clearedFields).toContain('Text nobody can see (1)');
    expect(result.detail.clearedFields).toContain(`${FAINT_LABEL} (1)`);
    expect(FAINT_LABEL).toBe(
      'Text too faint to see – within 2 of 255 brightness levels of what is behind it'
    );
  });
});
