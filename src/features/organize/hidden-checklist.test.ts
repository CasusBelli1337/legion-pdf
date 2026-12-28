import { describe, expect, it } from 'vitest';
import type { HiddenFinding, HiddenInfoSummary } from '@shared/types';
import {
  amountOf,
  checklistLines,
  choiceFrom,
  couldNotCheckLines,
  findingName,
  keptByChoice,
  pagesPhrase,
  scrubOptionsFor,
} from './hidden-checklist';

const FINDINGS: HiddenFinding[] = [
  { category: 'comments', count: 4, pages: [2, 3, 7], defaultOn: true },
  { category: 'attachments', count: 1, pages: [], defaultOn: true },
  {
    category: 'ocr-text',
    count: 312,
    pages: [2, 3],
    defaultOn: false,
    note: 'Removing it leaves the scan unsearchable.',
  },
  { category: 'bookmarks', count: 4, pages: [], defaultOn: false },
];

const SUMMARY: HiddenInfoSummary = {
  comments: 4,
  attachments: 1,
  findings: FINDINGS,
  passages: [],
  couldNotCheck: [
    { pages: [5, 6], reason: 'the page is one picture with no text' },
    { pages: [], reason: 'the file is encrypted' },
  ],
};

describe('page lists in plain English', () => {
  it('collapses runs and joins with "and"', () => {
    expect(pagesPhrase([4])).toBe('page 4');
    expect(pagesPhrase([3, 2])).toBe('pages 2–3');
    expect(pagesPhrase([9, 2, 3, 7, 3])).toBe('pages 2–3, 7 and 9');
    expect(pagesPhrase([])).toBe('');
  });

  it('stops a long scatter and says how many pages are left', () => {
    const odd = Array.from({ length: 10 }, (_, index) => index * 2 + 1);
    expect(pagesPhrase(odd)).toBe('pages 1, 3, 5, 7, 9, 11 and 4 more');
  });

  it('gives a count, the pages, or both – whichever means something', () => {
    expect(amountOf(FINDINGS[0] as HiddenFinding)).toBe('4 on pages 2–3 and 7');
    expect(amountOf(FINDINGS[1] as HiddenFinding)).toBe('1');
    expect(amountOf(FINDINGS[2] as HiddenFinding)).toBe('pages 2–3');
    expect(findingName(FINDINGS[3] as HiddenFinding)).toBe('Bookmarks (4)');
    expect(findingName(FINDINGS[2] as HiddenFinding)).toBe('Searchable text of a scan (pages 2–3)');
  });
});

describe('the checklist', () => {
  it('lists every finding in main’s order, ticked as main suggests', () => {
    expect(checklistLines(SUMMARY)).toEqual([
      {
        id: 'comments',
        label: 'Comments and markup',
        aside: '4 on pages 2–3 and 7',
        note: undefined,
        on: true,
      },
      { id: 'attachments', label: 'Attached files', aside: '1', note: undefined, on: true },
      {
        id: 'ocr-text',
        label: 'Searchable text of a scan (text recognition)',
        aside: 'pages 2–3',
        note: 'Removing it leaves the scan unsearchable.',
        on: false,
      },
      { id: 'bookmarks', label: 'Bookmarks', aside: '4', note: undefined, on: false },
    ]);
  });

  it('has a plain-English label for every category', () => {
    const categories = [
      'scripts',
      'hidden-layers',
      'hidden-text',
      'outside-page',
      'alt-text',
      'link-addresses',
      'unused-destinations',
      'page-labels',
      'hidden-fields',
    ] as const;
    const lines = checklistLines({
      ...SUMMARY,
      findings: categories.map((category) => ({ category, count: 2, pages: [], defaultOn: true })),
    });
    expect(lines.map((line) => line.label)).toEqual([
      'Scripts and automatic actions',
      'Hidden layers – content on layers that are switched off',
      'Text nobody can see (invisible, in the background color, tiny, covered or clipped away)',
      'Content outside the visible page',
      'Accessibility descriptions',
      'Web addresses in links',
      'Named places nothing links to',
      'Page labels',
      'Form fields nobody can see',
    ]);
  });

  it('says what could not be checked, with the pages', () => {
    expect(couldNotCheckLines(SUMMARY)).toEqual([
      'Could not check: the page is one picture with no text (pages 5–6)',
      'Could not check: the file is encrypted',
    ]);
  });
});

describe('the ticked lines become one scrub call', () => {
  it('sends exactly the ticked categories, with the comment and attachment flags to match', () => {
    const choice = choiceFrom(FINDINGS, ['comments', 'attachments']);
    expect(scrubOptionsFor(choice)).toEqual({
      clearInfoDict: true,
      clearXmp: true,
      removeAttachments: true,
      removeComments: true,
      remove: ['comments', 'attachments'],
    });
    expect(keptByChoice(choice).map((finding) => finding.category)).toEqual([
      'ocr-text',
      'bookmarks',
    ]);
  });

  it('keeps checklist order and lets nothing through that main did not find', () => {
    const choice = choiceFrom(FINDINGS, ['bookmarks', 'scripts', 'ocr-text']);
    expect(choice.remove).toEqual(['ocr-text', 'bookmarks']);
    expect(scrubOptionsFor(choice)).toMatchObject({
      removeAttachments: false,
      removeComments: false,
    });
  });

  it('removes only the always-removed items when nothing is ticked', () => {
    expect(scrubOptionsFor(choiceFrom(FINDINGS, []))).toEqual({
      clearInfoDict: true,
      clearXmp: true,
      removeAttachments: false,
      removeComments: false,
      remove: [],
    });
  });
});
