/// <reference types="node" />
/**
 * The redaction search over whole small documents, through pdfjs: what it must
 * find, what it must only offer, and what it must admit it cannot see.
 */

import { describe, expect, it } from 'vitest';
import { fixturePdf, line, openFixture } from '../../lib/glyphs/pdf-fixtures.testkit';
import type { FixturePage } from '../../lib/glyphs/pdf-fixtures.testkit';
import type { DocumentText } from '../../lib/glyphs/document-text';
import { PageTooLargeError } from '../../lib/page-guard';
import { surveyDocument } from './document-survey';
import type { SearchSurvey } from './document-survey';

async function survey(pages: readonly FixturePage[], query: string): Promise<SearchSurvey> {
  const fixture = await openFixture(await fixturePdf(pages));
  try {
    return await surveyDocument(fixture.text, query, { related: true });
  } finally {
    await fixture.close();
  }
}

const texts = (found: SearchSurvey): string[] => found.matches.map((match) => match.text);
const offered = (found: SearchSurvey): string[] => found.related.map((place) => place.shown);

describe('what the search must find', () => {
  it('finds an accented name typed without its accents, and the reverse', async () => {
    // WinAnsi: \\351 is e-acute, \\361 n-tilde.
    const pages = [
      { content: line(72, 700, 'Declaration of Jos\\351 Mu\\361oz and of Jose Munoz') },
    ];
    expect(texts(await survey(pages, 'Jose Munoz'))).toEqual(['José Muñoz', 'Jose Munoz']);
    expect(texts(await survey(pages, 'JOSÉ MUÑOZ'))).toHaveLength(2);
  });

  it('finds a name set in full-width letters', async () => {
    const wide = ['Ｖ', 'ａ', 'ｌ', 'ｅ'];
    const pages = [
      {
        content: 'BT /W 14 Tf 72 700 Td (ABCD) Tj ET',
        type3: { W: { glyphNames: ['g1', 'g2', 'g3', 'g4'], toUnicode: wide } },
      },
    ];
    const found = await survey(pages, 'Vale');
    expect(found.matches).toHaveLength(1);
    expect(found.matches[0]?.quads[0]?.width).toBeCloseTo(4 * 8.4);
  });

  it('finds text inside a form XObject and in a Type 3 font', async () => {
    const pages = [
      {
        content: 'q 1 0 0 1 40 0 cm /Fm1 Do Q\nBT /T3 20 Tf 72 500 Td (ABBA) Tj ET',
        form: line(72, 700, 'Inside a reusable graphic: Winterbourne'),
        type3: { T3: { glyphNames: ['A', 'B'] } },
      },
    ];
    const inForm = await survey(pages, 'Winterbourne');
    expect(inForm.matches).toHaveLength(1);
    // The form is drawn 40 points to the right of where its own text says.
    expect(inForm.matches[0]?.quads[0]?.x).toBeGreaterThan(72 + 40 + 100);
    expect(texts(await survey(pages, 'abba'))).toEqual(['ABBA']);
  });

  it('finds a name whose second line is drawn after a line of the other column', async () => {
    // Two columns drawn row by row: the file's order is left, right, left, right.
    const pages = [
      {
        content:
          line(72, 700, 'the witness Bartholomew') +
          line(330, 700, 'unrelated words on the right') +
          line(72, 686, 'Featherstonehaugh signed it') +
          line(330, 686, 'and more of the same'),
      },
    ];
    const found = await survey(pages, 'Bartholomew Featherstonehaugh');
    expect(texts(found)).toEqual(['Bartholomew Featherstonehaugh']);
    expect(found.matches[0]?.quads).toHaveLength(2);
  });

  it('finds hidden text and says it is hidden', async () => {
    const pages = [
      {
        picture: true,
        content:
          line(72, 700, 'Plain to see: Ashford') +
          'BT /F1 12 Tf 3 Tr 72 660 Td (Invisible Ashford) Tj 0 Tr ET\n' +
          'BT /F1 12 Tf 1 1 1 rg 72 620 Td (White Ashford) Tj 0 0 0 rg ET\n' +
          line(-400, 580, 'Off the page Ashford') +
          line(80, 520, 'Under a picture Ashford') +
          'q 300 0 0 40 72 505 cm /Im1 Do Q\n' +
          // A scan's recognized words: invisible text OVER a picture is the page's ordinary text.
          'q 300 0 0 40 72 400 cm /Im1 Do Q\n' +
          'BT /F1 12 Tf 3 Tr 80 415 Td (Recognized Ashford) Tj 0 Tr ET\n',
      },
    ];
    const found = await survey(pages, 'Ashford');
    expect(found.matches).toHaveLength(6);
    // Text off the page is not in pdfjs' own text; it is read from the glyphs and comes last.
    expect(found.matches.map((match) => [match.text, match.hidden === true])).toEqual([
      ['Ashford', false],
      ['Ashford', true],
      ['Ashford', true],
      ['Ashford', true],
      ['Ashford', false],
      ['Ashford', true],
    ]);
    // The hit off the page is marked with a small box ON the page, at the nearest edge.
    expect(found.matches[5]?.quads).toMatchObject([{ x: 0, width: 12, height: 12 }]);
  });
});

describe('what the search only offers', () => {
  it('offers a name that runs from the foot of one column to the head of the next', async () => {
    const pages = [
      {
        content:
          line(72, 114, 'left column, last lines') +
          line(72, 100, 'sworn by Bartholomew') +
          line(330, 700, 'Featherstonehaugh on the day') +
          line(330, 686, 'right column goes on'),
      },
    ];
    const found = await survey(pages, 'Bartholomew Featherstonehaugh');
    expect(found.matches).toEqual([]);
    expect(offered(found)).toContain(
      'Bartholomew Featherstonehaugh (runs on into the next column)'
    );
    expect(found.related[0]?.match.quads).toHaveLength(2);
  });

  it('offers both halves of a name split across two pages', async () => {
    const pages = [
      { content: line(72, 700, 'First page text') + line(72, 100, 'the statement of Perrin') },
      { content: line(72, 700, 'Vale was taken in March') + line(72, 680, 'and filed') },
    ];
    const found = await survey(pages, 'Perrin Vale');
    expect(found.matches).toEqual([]);
    expect(found.related.map((place) => [place.page, place.shown])).toEqual([
      [1, 'Perrin (continues on the next page)'],
      [2, 'Vale (continued from the page before)'],
    ]);
  });
});

describe('what the search must admit it cannot see', () => {
  it('names a page whose text does not come out as letters', async () => {
    // A Type 3 font with made-up glyph names and no /ToUnicode: the page shows shapes, the file says nothing.
    const names = ['g1', 'g2', 'g3', 'g4', 'g5', 'g6'];
    const pages = [
      { content: line(72, 700, 'An ordinary page about Ashford') },
      {
        content: 'BT /X 14 Tf 72 700 Td (ABCDEFABCDEF) Tj ET',
        type3: {
          X: { glyphNames: names, toUnicode: names.map((_, i) => String.fromCharCode(0xe000 + i)) },
        },
      },
    ];
    const found = await survey(pages, 'Ashford');
    expect(found.unreadablePages).toEqual([2]);
    expect(found.matches).toHaveLength(1);
  });

  it('finds right-to-left text, boxing the whole run when its letters cannot be tied', async () => {
    const hebrew = ['א', 'ב', 'ג', 'ד'];
    const pages = [
      {
        // Drawn left to right on the page in visual order: dalet gimel bet alef.
        content: 'BT /H 14 Tf 72 700 Td (DCBA) Tj ET',
        type3: { H: { glyphNames: ['h1', 'h2', 'h3', 'h4'], toUnicode: hebrew } },
      },
    ];
    const found = await survey(pages, hebrew.join(''));
    expect(found.matches).toHaveLength(1);
    const quad = found.matches[0]?.quads[0];
    expect(quad?.x).toBeLessThanOrEqual(72);
    expect((quad?.x ?? 0) + (quad?.width ?? 0)).toBeGreaterThanOrEqual(72 + 4 * 8.4 - 0.01);
  });
});

/** The fixture's text with `page` refusing every read, as the page guard makes a page too large to draw. */
function refusing(text: DocumentText, page: number): DocumentText {
  const guard =
    <T>(read: (number: number) => Promise<T>) =>
    (number: number): Promise<T> =>
      number === page ? Promise.reject(new PageTooLargeError(page)) : read(number);
  return {
    pageCount: text.pageCount,
    items: guard(text.items),
    plain: guard(text.plain),
    searchText: guard(text.searchText),
    map: guard(text.map),
    fullSearchText: guard(text.fullSearchText),
    pictureShare: guard(text.pictureShare),
  };
}

describe('a page too large to draw', () => {
  const pages = [
    { content: line(72, 700, 'Ashford signed on page one') },
    { content: line(72, 700, 'Ashford on the page that cannot be drawn') },
    { content: line(72, 700, 'Ashford again on page three') },
  ];

  it.each([false, true])(
    'is left out of the search (related places %s) and named, while the rest is searched',
    async (related) => {
      const fixture = await openFixture(await fixturePdf(pages));
      try {
        const found = await surveyDocument(refusing(fixture.text, 2), 'Ashford', { related });
        expect(found.matches.map((match) => match.page)).toEqual([1, 3]);
        expect(found.pagesLeftOut).toEqual([2]);
      } finally {
        await fixture.close();
      }
    }
  );

  it('still fails the search on any other reading failure', async () => {
    const fixture = await openFixture(await fixturePdf(pages));
    try {
      const broken = { ...fixture.text, plain: () => Promise.reject(new Error('worker gone')) };
      await expect(surveyDocument(broken, 'Ashford', { related: false })).rejects.toThrow(
        'worker gone'
      );
    } finally {
      await fixture.close();
    }
  });
});

describe('a scan under a typed header, told from a page that is only short', () => {
  const header = line(72, 760, 'Case No. 26CV-0117 Page 4');

  it('says nothing about a caption page or a proof of service', async () => {
    const pages = [
      {
        content:
          line(72, 700, 'PROOF OF SERVICE') + line(72, 680, 'I served Marisela Vantongeren.'),
      },
      // A signature or a seal is a picture too, and still not a scan.
      { content: `${header}q 150 0 0 60 72 300 cm /Im1 Do Q`, picture: true },
    ];
    expect((await survey(pages, 'Vantongeren')).sparsePages).toEqual([]);
  });

  it('says so when a picture covers the page, in one piece or in strips', async () => {
    const strips = [0, 1, 2, 3]
      .map((row) => `q 612 0 0 180 0 ${row * 180} cm /Im1 Do Q\n`)
      .join('');
    const pages = [
      { content: `q 612 0 0 792 0 0 cm /Im1 Do Q\n${header}`, picture: true },
      { content: `${strips}${header}`, picture: true },
    ];
    expect((await survey(pages, 'Vantongeren')).sparsePages).toEqual([1, 2]);
  });
});
