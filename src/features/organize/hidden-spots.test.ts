import { describe, expect, it } from 'vitest';
import type { HiddenInfoSummary } from '@shared/types';
import { couldNotCheckLines } from './hidden-checklist';
import {
  changedPictureSpots,
  passagesChosen,
  uncheckedSpots,
  withoutPlacedLines,
} from './hidden-spots';

const SUMMARY: HiddenInfoSummary = {
  comments: 0,
  attachments: 0,
  findings: [],
  passages: [],
  couldNotCheck: [],
};

describe('what could not be checked, by passage', () => {
  const box = { x: 72, y: 600, width: 200, height: 14 };
  const piled = 'letters piled on top of one another';
  const kept = 'something the file hides, yet the page changes without it';
  const passages = [
    { page: 3, box, reason: piled, kind: 'piled-letters' },
    { page: 9, box, reason: piled, kind: 'piled-letters' },
    { page: 44, box, reason: kept, kind: 'shows-when-drawn' },
  ];

  it('groups the passages by reason, each with its place', () => {
    expect(uncheckedSpots(passages)).toEqual([
      {
        line: `Could not check 2 passages on pages 3 and 9: ${piled}`,
        spots: [
          { page: 3, box },
          { page: 9, box },
        ],
        redact: true,
      },
      {
        line: `Could not check 1 passage on page 44: ${kept}`,
        spots: [{ page: 44, box }],
        redact: true,
      },
    ]);
  });

  it('does not call faint text that shows "could not check", and words its removal truthfully', () => {
    const faint = 'very faint text that does show on the page';
    const [group] = uncheckedSpots([{ page: 55, box, reason: faint, kind: 'faint-shows' }], true);
    expect(group?.line).toBe(`Found 1 passage on page 55: ${faint}`);
    expect(group?.action?.label).toBe(
      'This faint text does show on the page. Remove it? The picture will change slightly here'
    );
  });

  it('keeps a plain line only for the pages that have no passage to show', () => {
    const summary = {
      ...SUMMARY,
      passages,
      couldNotCheck: [
        { pages: [3, 9], reason: piled },
        { pages: [29, 44], reason: kept },
        { pages: [5], reason: 'the page could not be read' },
      ],
    };
    expect(couldNotCheckLines(summary)).toEqual([
      `Could not check: ${kept} (page 29)`,
      'Could not check: the page could not be read (page 5)',
    ]);
  });

  it('drops from a receipt only the lines the passages list in full', () => {
    const lines = [
      'Removed: Bookmarks (4)',
      `Could not check: ${piled} (pages 3 and 9)`,
      `Could not check: ${kept} (pages 29 and 44)`,
    ];
    expect(withoutPlacedLines(lines, passages)).toEqual([
      'Removed: Bookmarks (4)',
      `Could not check: ${kept} (pages 29 and 44)`,
    ]);
  });
});

describe('what can be done about a passage', () => {
  const box = { x: 72, y: 600, width: 200, height: 14 };
  const passages = [
    { page: 3, box, reason: 'letters piled', kind: 'piled-letters' },
    { page: 29, box, reason: 'other readers hide it', kind: 'shows-when-drawn' },
    { page: 7, box, reason: 'inside a reusable graphic', kind: 'in-form' },
  ];

  it('offers, unticked, to remove the text all the same – in the words that fit the case', () => {
    const [piled, unshown, inGraphic] = uncheckedSpots(passages, true);
    expect(piled?.action).toEqual({
      id: 'passages:piled-letters',
      label: "Remove this text too – the page's picture may change slightly here",
    });
    expect(unshown?.action).toEqual({
      id: 'passages:shows-when-drawn',
      label: 'Other PDF readers will not show this, but it is in the file. Remove it?',
    });
    // The page holds only the graphic's name: this text can be redacted, not taken out.
    expect(inGraphic?.action).toBeUndefined();
    expect(inGraphic?.redact).toBe(true);
  });

  it('turns only the ticked groups into passages to remove', () => {
    expect(passagesChosen(passages, [])).toEqual([]);
    expect(passagesChosen(passages, ['passages:piled-letters', 'passages:in-form'])).toEqual([
      { page: 3, box },
    ]);
  });

  it('points at the spots where the picture changed, and at nothing when it did not', () => {
    const forced = {
      removed: [
        { page: 3, box },
        { page: 29, box },
      ],
      left: [],
      identicalPages: [29],
      changedPages: [3],
      undrawnPages: [],
    };
    expect(changedPictureSpots(forced)).toEqual([
      {
        line: 'Where the picture changed (page 3) – look at that spot:',
        spots: [{ page: 3, box }],
      },
    ]);
    expect(changedPictureSpots({ ...forced, changedPages: [] })).toEqual([]);
    expect(changedPictureSpots(undefined)).toEqual([]);
  });
});
