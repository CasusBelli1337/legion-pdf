import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { buildDocx, documentXmlOf } from './index';
import {
  charactersLeftOutNote,
  cleanPages,
  hasIllegalCharacters,
  readableDocx,
  withoutIllegalCharacters,
} from './clean-text';
import { page, run } from './layout-testkit';

describe('characters a Word file cannot hold', () => {
  it('are taken out and everything else is kept', () => {
    expect(withoutIllegalCharacters('a\u0001b\u000Bc\tD\u00E9\uFFFF')).toBe('abc\tD\u00E9');
    expect(withoutIllegalCharacters('ok \uD83D\uDE00 \uD83D')).toBe('ok \uD83D\uDE00 ');
    expect(hasIllegalCharacters('plain text, tabs\tand all')).toBe(false);
  });

  it('are counted over the pages', () => {
    const layout = page([run('\u0001 Check one \u0001', 72, 700), run('Plain line', 72, 680)]);
    const cleaned = cleanPages([layout]);
    expect(cleaned.removed).toBe(2);
    expect(cleaned.layouts[0]!.runs[0]!.text).toBe(' Check one ');
    expect(cleaned.layouts[0]!.runs[1]).toBe(layout.runs[1]);
  });

  it('never reach the Word file: a form glyph with no letter behind it', async () => {
    const layout = page([
      run('\u0001 The defendant was served by personal delivery.', 72, 700),
      run('Second line of the form, long enough to be a paragraph.', 72, 680),
    ]);
    const build = await buildDocx([layout]);
    const xml = await documentXmlOf(build.bytes);
    expect(hasIllegalCharacters(xml)).toBe(false);
    expect(xml).toContain('The defendant was served by personal delivery.');
    expect(build.notes.join(' ')).toContain('1 symbol has no letter');
  });
});

describe('readableDocx', () => {
  it('takes a character Word cannot read out of a built file and counts it', async () => {
    const zip = new JSZip();
    zip.file('word/document.xml', '<w:t>fine</w:t>');
    zip.file('word/footer2.xml', '<w:t>Page \u0000 of 28</w:t>');
    const built = await zip.generateAsync({ type: 'uint8array' });
    const { bytes, removed } = await readableDocx(built);
    expect(removed).toBe(1);
    const after = await JSZip.loadAsync(bytes);
    expect(await after.file('word/footer2.xml')?.async('string')).toBe('<w:t>Page  of 28</w:t>');
    expect(charactersLeftOutNote(1)).toBe('1 character a Word file cannot hold was left out.');
  });

  it('hands back the same bytes when there is nothing to take out', async () => {
    const zip = new JSZip();
    zip.file('word/document.xml', '<w:t>fine</w:t>');
    const built = await zip.generateAsync({ type: 'uint8array' });
    expect((await readableDocx(built)).bytes).toBe(built);
  });
});
