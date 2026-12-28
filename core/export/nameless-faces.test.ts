import { StandardFontEmbedder } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { LayoutTextRun, PageLayout } from '@shared/types';
import { LETTER, run } from './layout-testkit';
import { faceOfRuns, isNameless, withNamedFaces } from './nameless-faces';
import { wordFontFor } from './styles';

const SENTENCES = [
  'Plaintiff Halverson Dynamics, Inc. answers as follows:',
  'The motion is made on the grounds stated below.',
  'Defendant objects to each interrogatory as overbroad.',
  'Dated: March 3, 2026 at Sacramento, California.',
];

/** Runs as wide as the named standard face sets them — what a printer driver's nameless font carries. */
function runsIn(metrics: string, fontKey: string): LayoutTextRun[] {
  const embedder = StandardFontEmbedder.for(
    metrics as Parameters<typeof StandardFontEmbedder.for>[0]
  );
  return SENTENCES.map((text, index) =>
    run(text, 72, 700 - 24 * index, { fontKey, width: embedder.widthOfTextAtSize(text, 12) })
  );
}

describe('nameless faces', () => {
  it('knows a printer driver’s font names from real ones', () => {
    expect(isNameless('CIDFont+F1')).toBe(true);
    expect(isNameless('ABCDEF+F12')).toBe(true);
    expect(isNameless('T1_0')).toBe(true);
    expect(isNameless('')).toBe(true);
    expect(isNameless('TimesNewRomanPSMT')).toBe(false);
    expect(isNameless('ABCDEF+Garamond')).toBe(false);
  });

  it('tells Times from its bold, and Arial, by the widths of the runs', () => {
    expect(faceOfRuns(runsIn('Times-Roman', 'f1'))).toMatchObject({ bold: false, family: 'serif' });
    expect(faceOfRuns(runsIn('Times-Bold', 'f2'))).toMatchObject({ bold: true, family: 'serif' });
    expect(faceOfRuns(runsIn('Times-Italic', 'f3'))).toMatchObject({ italic: true, bold: false });
    expect(faceOfRuns(runsIn('Helvetica', 'f4'))).toMatchObject({ family: 'sans-serif' });
  });

  it('leaves a face it cannot tell alone, and never hands Word the driver’s name', () => {
    const odd = runsIn('Times-Roman', 'f1').map((entry) => ({
      ...entry,
      width: entry.width * 1.2,
    }));
    expect(faceOfRuns(odd)).toBeNull();
    expect(wordFontFor({ name: 'CIDFont+F1', family: 'serif', bold: false, italic: false })).toBe(
      'Times New Roman'
    );
  });

  it('renames the nameless fonts of a document and keeps the named ones', () => {
    const fonts = {
      f1: { name: 'CIDFont+F1', family: 'serif', bold: false, italic: false },
      f2: { name: 'CIDFont+F2', family: 'serif', bold: false, italic: false },
      named: { name: 'Garamond', family: 'serif', bold: false, italic: false },
    };
    const layout: PageLayout = {
      page: 1,
      size: LETTER,
      rotation: 0,
      fonts,
      runs: [...runsIn('Times-Roman', 'f1'), ...runsIn('Times-Bold', 'f2')],
      images: [],
      rules: [],
      printedPageNumber: null,
    };
    const [named] = withNamedFaces([layout]);
    expect(wordFontFor(named!.fonts.f1!)).toBe('Times New Roman');
    expect(named!.fonts.f2).toMatchObject({ bold: true });
    expect(named!.fonts.named).toEqual(fonts.named);
  });
});
