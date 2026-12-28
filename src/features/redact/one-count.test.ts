import { describe, expect, it } from 'vitest';
import { marksFromMatches } from './mark-geometry';
import {
  applyButtonLabel,
  destroyQuestion,
  markAllLabel,
  markSummary,
  searchSummary,
} from './redact-messages';
import { pendingMarksWaiting } from './exit-messages';
import { reportLines } from './report-text';
import { countMarks, groupMarks } from '@shared/redaction-count';
import type { RedactionBox, TextMatch } from '@shared/types';

const LINE = { x: 72, y: 700, width: 60, height: 11 };

function hit(page: number, index: number, text: string, y: number, wraps = false): TextMatch {
  const first = { ...LINE, y };
  return { page, index, text, quads: wraps ? [first, { ...LINE, y: y - 24 }] : [first] };
}

/** Four instances on two pages, the second one running over two lines. */
const FOUR: TextMatch[] = [
  hit(1, 0, 'Corinne Halvorsen-Pike', 600),
  hit(1, 1, 'Corinne Halvorsen-Pike', 500, true),
  hit(1, 2, 'Corinne Halvorsen-Pike', 300),
  hit(2, 3, 'Corinne Halvorsen-Pike', 600),
];

describe('one count of marks, on every surface', () => {
  const boxes = marksFromMatches(FOUR);
  const count = countMarks(boxes);

  it('counts an instance that wraps over two lines once', () => {
    expect(boxes).toHaveLength(5);
    expect(count).toBe(4);
    expect(groupMarks(boxes)).toHaveLength(4);
  });

  it('says the same number from the search to the report', () => {
    // The receipt's number is made in main by the same countMarks (core/redact/plan.test.ts).
    const [first] = reportLines(
      {
        verified: true,
        survivingStrings: [],
        pagesRebuilt: [1, 2],
        instancesDestroyed: countMarks(boxes),
        terms: [],
      },
      null
    );
    const said = [
      searchSummary(FOUR, true),
      markAllLabel(FOUR),
      markSummary(count),
      applyButtonLabel(count),
      pendingMarksWaiting(count),
      destroyQuestion(count, 2),
      first?.text ?? '',
    ];
    for (const words of said) expect(words).toMatch(/\b4 (instances|marks)\b/);
  });

  it('counts a box drawn by hand as one mark', () => {
    const drawn: RedactionBox = { id: 'mark-1', page: 2, rect: LINE };
    expect(countMarks([...boxes, drawn])).toBe(5);
  });

  it('keeps the hits of two searches apart, though both number from 0', () => {
    const other = marksFromMatches([hit(1, 0, '987-65-4321', 200)]);
    expect(countMarks([...boxes, ...other])).toBe(5);
    const ids = [...boxes, ...other].map((box) => box.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
