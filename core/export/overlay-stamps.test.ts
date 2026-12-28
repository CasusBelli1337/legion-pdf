import { describe, expect, it } from 'vitest';
import type { PageLayout } from '@shared/types';
import { FONTS, page, run } from './layout-testkit';
import { withOverlaysOut } from './overlay-stamps';

const STAMP = run('FILED', 400, 772, { fontKey: 'arial', role: 'stamp', sizePt: 10 });

const BODY = Array.from({ length: 12 }, (_, index) =>
  run(
    `Line ${index} of the fictional paper, in the paper's own face, runs to here.`,
    72,
    700 - 24 * index
  )
);

function withExtra(...extra: ReturnType<typeof run>[]): PageLayout {
  return page([STAMP, ...BODY, ...extra], { fonts: FONTS });
}

const roles = (layout: PageLayout, text: string): string | undefined =>
  layout.runs.find((entry) => entry.text === text)?.role;

const stampsOut = (pages: PageLayout[]): PageLayout[] => withOverlaysOut(pages).layouts;

describe('a clerk’s overlays', () => {
  it('are stamps: another face, written across a line without being on it', () => {
    const [layout] = stampsOut([withExtra(run('8:30 am', 300, 665, { fontKey: 'arial' }))]);
    expect(roles(layout!, '8:30 am')).toBe('stamp');
    expect(layout!.runs.filter((entry) => entry.role === 'body')).toHaveLength(12);
  });

  it('are stamps when they carry on under the e-filing stamp', () => {
    const stamp = run('ELECTRONICALLY FILED', 400, 760, {
      fontKey: 'arial',
      role: 'stamp',
      sizePt: 10,
    });
    const tail = run('by phone at 555-0100.', 400, 748, { fontKey: 'arial', sizePt: 10 });
    const [layout] = stampsOut([withExtra(stamp, tail)]);
    expect(roles(layout!, 'by phone at 555-0100.')).toBe('stamp');
  });

  it('are not made of another face ON a line, or on a line of its own', () => {
    const onLine = run('/s/ Ottoline Thistlewood', 560, 676, { fontKey: 'arial' });
    const ownLine = run('A line of its own in another face.', 72, 380, { fontKey: 'courier' });
    const [layout] = stampsOut([withExtra(onLine, ownLine)]);
    expect(roles(layout!, '/s/ Ottoline Thistlewood')).toBe('body');
    expect(roles(layout!, 'A line of its own in another face.')).toBe('body');
  });

  it('never touch the document’s own face, wherever it sits', () => {
    const [layout] = stampsOut([withExtra(run('raised note', 300, 665))]);
    expect(roles(layout!, 'raised note')).toBe('body');
  });

  it('are left alone in a document no court stamped: an e-signed date is the signer’s', () => {
    const signed = page([...BODY, run('Oct 30, 2025', 300, 665, { fontKey: 'arial' })], {
      fonts: FONTS,
    });
    const result = withOverlaysOut([signed]);
    expect(result.marked).toBe(0);
    expect(roles(result.layouts[0]!, 'Oct 30, 2025')).toBe('body');
  });

  it('are counted for the receipt', () => {
    expect(
      withOverlaysOut([withExtra(run('8:30 am', 300, 665, { fontKey: 'arial' }))]).marked
    ).toBe(1);
  });

  it('take the court’s filing banner across the top edge with them', () => {
    const banner = [
      run('Electronically FILED by Superior Court of Sample County, on 1/2/2099', 18, 770, {
        sizePt: 8,
      }),
      run('Reviewed By: A. Clerk', 420, 770, { sizePt: 8 }),
    ];
    const result = withOverlaysOut([page([...BODY, ...banner], { fonts: FONTS })]);
    expect(result.layouts[0]!.runs.filter((entry) => entry.role === 'stamp')).toHaveLength(2);
    expect(result.layouts[0]!.runs.filter((entry) => entry.role === 'body')).toHaveLength(12);
  });

  it('take visible type laid over the margin of a scanned page with them', () => {
    const scan = Array.from({ length: 12 }, (_, index) =>
      run(
        `Recognised line ${index} of the scanned page, under its picture.`,
        72,
        700 - 24 * index,
        {
          hidden: true,
        }
      )
    );
    const label = run('CASE LABEL TYPED OVER THE SCAN', 124, 755);
    const [layout] = stampsOut([page([...scan, label], { fonts: FONTS })]);
    expect(roles(layout!, 'CASE LABEL TYPED OVER THE SCAN')).toBe('stamp');
    expect(layout!.runs.filter((entry) => entry.role === 'body')).toHaveLength(12);
  });
});
