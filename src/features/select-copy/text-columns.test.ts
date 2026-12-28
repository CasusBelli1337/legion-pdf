/**
 * Live QA 2026-12-27, D6. A drag across a pleading's caption copied
 * "Plaintiff, PLAINTIFF'S OPPOSITION vs. TO DEFENDANT'S MOTION", two columns
 * came out interleaved line by line, and Select All broke a block quote into
 * one paragraph per line. N5 of the same run: a transcript's questions and
 * answers ran together.
 */

import { describe, expect, it } from 'vitest';
import { classifyPage } from './page-classifier';
import { smartTextFor } from './smart-text';
import { pageOf, selectWholePage } from './synthetic-pages';
import type { Placed } from './synthetic-pages';

function copied(placed: readonly Placed[]): string {
  return smartTextFor([selectWholePage(classifyPage(pageOf(1, placed)))]);
}

/** Lines of 12 pt type, 16 pt apart, starting at `top`. */
function column(x: number, top: number, lines: readonly string[]): Placed[] {
  return lines.map((text, index) => ({ text, x, y: top - index * 16, size: 12 }));
}

const LEFT = [
  'Left column begins with the',
  'schedule for the upper orchard con-',
  'tinues with the list of equipment.',
];
const RIGHT = [
  'Right column covers the incident',
  'reporting line, which is staffed at',
  'all hours during harvest.',
];

describe('two side-by-side blocks are read one after the other', () => {
  it('reads the left column to its end before the right, and heals its hyphens', () => {
    const text = copied([
      { text: 'Harvest Safety Bulletin', x: 72, y: 730, size: 16 },
      ...column(72, 690, LEFT),
      ...column(330, 690, RIGHT),
    ]);

    expect(text).toBe(
      'Harvest Safety Bulletin\n\n' +
        'Left column begins with the schedule for the upper orchard continues ' +
        'with the list of equipment.\n\n' +
        'Right column covers the incident reporting line, which is staffed at all ' +
        'hours during harvest.'
    );
  });

  it('reads a caption as the parties, then the title', () => {
    const parties: Placed[] = [
      { text: 'AIKO NAKASHIMA,', x: 90, y: 504 },
      { text: 'Plaintiff,', x: 120, y: 480 },
      { text: 'vs.', x: 105, y: 456 },
      { text: 'BRIGHTWATER ORCHARDS, LLC,', x: 90, y: 432 },
      { text: 'Defendant.', x: 120, y: 408 },
    ];
    const title = column(340, 504, []).concat(
      ['Case No. 26CV-000777', 'PLAINTIFF’S OPPOSITION', 'TO DEFENDANT’S MOTION', 'TO STRIKE'].map(
        (text, index) => ({ text, x: 340, y: 504 - index * 24 })
      )
    );
    const text = copied([...parties, ...title, { text: 'I. INTRODUCTION', x: 250, y: 360 }]);
    const partiesEnd = text.indexOf('Defendant.');

    expect(text).not.toContain('Plaintiff, PLAINTIFF');
    expect(text.indexOf('BRIGHTWATER ORCHARDS, LLC,')).toBeLessThan(partiesEnd);
    expect(text.slice(partiesEnd)).toBe(
      'Defendant.\n\nCase No. 26CV-000777 PLAINTIFF’S OPPOSITION TO DEFENDANT’S MOTION ' +
        'TO STRIKE\n\nI. INTRODUCTION'
    );
  });

  it('lets a sentence run on from the foot of one column into the next', () => {
    const text = copied([
      ...column(72, 690, ['The crew checks each ladder and', 'signs the log before anyone']),
      ...column(330, 690, ['climbs, and the foreman keeps', 'the log for three years.']),
    ]);

    expect(text).toBe(
      'The crew checks each ladder and signs the log before anyone climbs, and the ' +
        'foreman keeps the log for three years.'
    );
  });

  it('gives a longer left column its last lines before the right column starts', () => {
    const text = copied([
      ...column(72, 690, ['Alpha one of the left side.', 'Alpha two.', 'Alpha three.']),
      ...column(330, 690, ['Bravo one of the right side.', 'Bravo two.']),
    ]);

    expect(text.indexOf('Alpha three.')).toBeLessThan(text.indexOf('Bravo one'));
  });
});

describe('what is NOT two blocks is still read across', () => {
  it('keeps a table of contents with its page numbers', () => {
    const text = copied([
      ...column(90, 600, ['Introduction', 'Legal standard', 'Argument']),
      ...column(480, 600, ['1', '3', '7']),
    ]);

    expect(text).toBe('Introduction 1 Legal standard 3 Argument 7');
  });

  it('reads a three-column table row by row', () => {
    const text = copied([
      ...column(72, 600, ['June 3', 'June 9']),
      ...column(250, 600, ['Ladder inspected', 'Rung reported cracked']),
      ...column(450, 600, ['Okafor', 'Delgado']),
    ]);

    expect(text).toBe('June 3 Ladder inspected Okafor June 9 Rung reported cracked Delgado');
  });

  it('does not treat one line with a wide blank as two columns', () => {
    const text = copied([
      { text: 'Dated: June 3, 2025', x: 90, y: 300 },
      { text: 'FERREIRA LAW', x: 340, y: 300 },
      { text: 'The motion should be denied in its entirety for the reasons above.', x: 90, y: 276 },
    ]);

    expect(text.startsWith('Dated: June 3, 2025 FERREIRA LAW')).toBe(true);
  });
});

describe('a block quote stays one paragraph', () => {
  it('breaks before and after the quote, never inside it', () => {
    const text = copied([
      ...column(90, 600, [
        'proves malice. The statute defines the term this way and no other way at all:',
      ]),
      ...column(126, 568, [
        '“Malice” means conduct which is intended by the defendant to cause',
        'injury to the plaintiff or despicable conduct which is carried on by the',
        'defendant with a willful and conscious disregard of the rights or safety',
        'of others.',
      ]),
      ...column(90, 488, [
        '(Civ. Code, § 3294, subd. (c)(1).) A pleading that alleges actual knowledge',
        'of a dangerous condition satisfies this standard and nothing more is needed.',
      ]),
    ]);

    expect(text).toBe(
      'proves malice. The statute defines the term this way and no other way at all:\n\n' +
        '“Malice” means conduct which is intended by the defendant to cause injury to ' +
        'the plaintiff or despicable conduct which is carried on by the defendant with ' +
        'a willful and conscious disregard of the rights or safety of others.\n\n' +
        '(Civ. Code, § 3294, subd. (c)(1).) A pleading that alleges actual knowledge of ' +
        'a dangerous condition satisfies this standard and nothing more is needed.'
    );
  });
});

describe('a heading keeps apart from the paragraph under it', () => {
  it('breaks between a centred heading and an indented first line', () => {
    const text = copied([
      { text: 'I. INTRODUCTION', x: 250, y: 360 },
      {
        text: 'Defendant moves to strike the prayer for punitive damages, but the com-',
        x: 126,
        y: 336,
      },
      { text: 'plaint pleads that the orchard manager knew the ladder was broken.', x: 90, y: 312 },
      {
        text: 'It should be denied for that reason alone, and for the others below.',
        x: 90,
        y: 288,
      },
    ]);

    expect(text.startsWith('I. INTRODUCTION\n\nDefendant moves to strike')).toBe(true);
  });
});

describe('each turn of a transcript starts its own line', () => {
  it('puts every question, answer and speaker on a line of its own', () => {
    const text = copied(
      column(100, 700, [
        'Q. Did anyone tell you the ladder had been',
        'inspected before you climbed it?',
        'A. No one did.',
        'MR. ARBUTHNOT: Objection. Vague.',
        'THE WITNESS: I can answer.',
        'Q. Please do.',
      ])
    );

    expect(text).toBe(
      'Q. Did anyone tell you the ladder had been inspected before you climbed it?\n' +
        'A. No one did.\n' +
        'MR. ARBUTHNOT: Objection. Vague.\n' +
        'THE WITNESS: I can answer.\n' +
        'Q. Please do.'
    );
  });

  it('does not break before a sentence that merely starts with the article A', () => {
    const text = copied(
      column(100, 700, [
        'The complaint alleges actual knowledge of the cracked rung.',
        'A pleading that does so is enough.',
      ])
    );

    expect(text).not.toContain('\n');
  });
});
