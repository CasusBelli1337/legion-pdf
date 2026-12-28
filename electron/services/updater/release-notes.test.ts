import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NOTE_LINE_LIMIT, releaseNoteLines } from './release-notes';

const RELEASES = join(import.meta.dirname, '..', '..', '..', 'docs', 'releases');

describe('releaseNoteLines', () => {
  it('turns a GitHub release body (HTML) into plain lines', () => {
    const html =
      '<h2>What is new</h2><ul><li>Bates stamps keep their <strong>prefix</strong></li>' +
      '<li>Faster OCR &amp; export</li></ul><p>Thanks!</p>';
    expect(releaseNoteLines(html)).toEqual([
      'What is new',
      '- Bates stamps keep their prefix',
      '- Faster OCR & export',
    ]);
  });

  it('reads Markdown notes from a latest.yml', () => {
    const markdown = '## Fixes\n\n* Printing no longer doubles pages\n**Saving** is faster\n';
    expect(releaseNoteLines(markdown)).toEqual([
      'Fixes',
      '- Printing no longer doubles pages',
      'Saving is faster',
    ]);
  });

  it(`stops at ${NOTE_LINE_LIMIT} lines`, () => {
    expect(releaseNoteLines('one\ntwo\nthree\nfour\nfive')).toEqual(['one', 'two', 'three']);
  });

  it('shortens a very long line instead of letting it run on', () => {
    const [line] = releaseNoteLines('word '.repeat(80));
    expect(line?.length).toBeLessThanOrEqual(140);
    expect(line?.endsWith('...')).toBe(true);
  });

  it('takes the newest entry of a full changelog', () => {
    const changelog = [
      { version: '0.8.1', note: '<p>Newest fix</p>' },
      { version: '0.8.0', note: '<p>Older</p>' },
    ];
    expect(releaseNoteLines(changelog)).toEqual(['Newest fix']);
  });

  it('never passes markup or script through to the popover', () => {
    const hostile = '<script>alert(1)</script><img src=x onerror=alert(2)>Safe text';
    expect(releaseNoteLines(hostile)).toEqual(['Safe text']);
  });

  it.each([null, undefined, '', '   ', 42, {}, [], [{ version: '1.0.0', note: null }]])(
    'has nothing to show for %j',
    (notes) => {
      expect(releaseNoteLines(notes)).toEqual([]);
    }
  );
});

// docs/releases/<version>.md is what scripts/release-github.sh publishes; its first lines are the card.
describe('the release notes we publish', () => {
  const files = readdirSync(RELEASES).filter((name) => /^\d+\.\d+\.\d+\.md$/.test(name));

  it.each(files)('%s opens with three whole lines for the update card', (name) => {
    const notes = readFileSync(join(RELEASES, name), 'utf8');
    const lines = releaseNoteLines(notes);
    expect(lines).toHaveLength(NOTE_LINE_LIMIT);
    for (const line of lines) expect(line.endsWith('...')).toBe(false);
    expect(notes).not.toContain('\u2014');
  });
});
