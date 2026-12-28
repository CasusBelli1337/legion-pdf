import { describe, expect, it } from 'vitest';
import { LocalFiles, offeredNote, usedNote } from './local-files';

describe('the local files a converted page asked for, by name', () => {
  it('says nothing when the page asked for none', () => {
    const report = new LocalFiles().report();

    expect(report).toEqual({ used: [], offered: [] });
    expect(offeredNote(report)).toEqual([]);
    expect(usedNote(report)).toEqual([]);
  });

  it('lists each file once, in name order, however often it was asked for', () => {
    const files = new LocalFiles();
    files.use('statement_files/style.css');
    files.use('statement_files/logo.png');
    files.use('statement_files/logo.png');
    files.offer('other-client-scan.png');
    files.offer('hard.png');
    files.offer('hard.png');

    expect(files.report()).toEqual({
      used: ['statement_files/logo.png', 'statement_files/style.css'],
      offered: ['hard.png', 'other-client-scan.png'],
    });
  });

  it('names every file in the receipt sentences, with the verb agreeing', () => {
    expect(offeredNote({ used: [], offered: ['hard.png', 'other-client-scan.png'] })).toEqual([
      '2 files beside the page were asked for and not loaded: hard.png, other-client-scan.png.',
    ]);
    expect(offeredNote({ used: [], offered: ['hard.png'] })).toEqual([
      '1 file beside the page was asked for and not loaded: hard.png.',
    ]);
    expect(usedNote({ used: ['statement_files/logo.png'], offered: [] })).toEqual([
      '1 local file was loaded into this PDF: statement_files/logo.png.',
    ]);
    expect(usedNote({ used: ['a_files/a.png', 'b.png'], offered: [] })).toEqual([
      '2 local files were loaded into this PDF: a_files/a.png, b.png.',
    ]);
  });
});
