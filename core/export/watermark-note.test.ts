import { describe, expect, it } from 'vitest';
import { page, run } from './layout-testkit';
import { watermarkNote } from './watermark-note';

describe('watermarkNote', () => {
  it('names the watermark once, however many pages carry it', () => {
    const pages = [1, 2, 3].map((number) =>
      page([run('Body text.', 72, 700), run('CONFIDENTIAL', 150, 400, { role: 'watermark' })], {
        page: number,
      })
    );
    expect(watermarkNote(pages)).toBe(
      'The watermark across the pages ("CONFIDENTIAL") was left out of the text. Put one back in Word with Design > Watermark.'
    );
  });

  it('says nothing of a document without one', () => {
    expect(watermarkNote([page([run('Body text.', 72, 700)])])).toBeNull();
  });
});
