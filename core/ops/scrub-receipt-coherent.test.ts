/**
 * Red team round 6, the receipt's wording: one receipt must not contradict
 * itself. It described the file as it was before the removal in one line and
 * as it is now in the next; every line now describes the file as it is.
 */

import { describe, expect, it } from 'vitest';
import { loadPdf } from './pdf-io';
import { inspectHiddenInformation, scrubMetadata } from './scrub';
import { forensicHits } from './scrub-forensics.testkit';
import { RenderBook } from './scrub-render-book';
import { nodeRenderPort } from './scrub-render.testkit';
import { type HiddenCheck } from './scrub-text';
import { rawPage, textAt } from './scrub-text-raw.testkit';

const OPTIONS = { clearInfoDict: true, clearXmp: true, removeAttachments: true };
const STRIPS = '0.5 g 60 596 500 4.6 re f 60 600.6 500 4.6 re f 60 605.2 500 4.6 re f';
const SLIVERS = `${textAt('ZQXTHREESTRIPSASHFORD')}\n${STRIPS}`;
const EMPTY_CLIP = `q W n\n${textAt('ZQXEMPTYCLIPASHFORD', { y: 400 })}\nQ`;

function drawing(): HiddenCheck {
  return { book: new RenderBook(), run: { port: nodeRenderPort } };
}

describe('the receipt after "Remove this text too"', () => {
  it('does not say the picture changed and then that nothing a reader sees changed', async () => {
    const bytes = await rawPage(SLIVERS);
    const looked = await inspectHiddenInformation(bytes, drawing());
    expect(looked.passages.map((passage) => passage.kind)).toEqual(['barely-shows']);
    const removePassages = looked.passages.map(({ page, box }) => ({ page, box }));
    const result = await scrubMetadata(bytes, { ...OPTIONS, removePassages }, drawing());
    expect(forensicHits(result.bytes, 'ZQXTHREESTRIPSASHFORD')).toBe(0);
    const { reported, couldNotCheck, passages } = result.detail;
    expect(reported).toContain(
      'The picture changed on page 1 where that text was taken out – look at that page. Undo puts it back.'
    );
    expect(reported.at(-1)).toBe(
      'Apart from the text you asked to be removed on page 1, the text and pictures a reader ' +
        'can see were not changed – use Redact to remove words from a page.'
    );
    expect(reported.filter((line) => line.includes('were not changed'))).toHaveLength(1);
    // The passage that was just removed is not listed as still in the file.
    expect(couldNotCheck.join(' ')).not.toContain('the text is in the file');
    expect(passages).toBeUndefined();
  });
});

describe('what is left in place is said of the file as drawing showed it', () => {
  it('does not call text that shows here "text nobody can see"', async () => {
    const bytes = await rawPage([EMPTY_CLIP, textAt('ZQXWHITEASHFORD', { pre: '1 g' })]);
    const result = await scrubMetadata(bytes, OPTIONS, drawing());
    // The white text went; the text only other readers hide stayed, and is said once, for what it is.
    expect(forensicHits(result.bytes, 'ZQXWHITEASHFORD')).toBe(0);
    expect(forensicHits(result.bytes, 'ZQXEMPTYCLIPASHFORD')).toBeGreaterThan(0);
    expect(result.detail.couldNotCheck.join(' ')).toContain('other PDF readers will not show');
    expect(result.detail.reported.join(' ')).not.toContain('text nobody can see');
    expect(result.detail.passages?.map((passage) => passage.kind)).toEqual(['shows-when-drawn']);
    expect((await loadPdf(result.bytes)).getPageCount()).toBe(1);
  });
});
