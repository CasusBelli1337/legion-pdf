import { describe, expect, it } from 'vitest';
import type { HiddenFinding, ScrubDetail } from '@shared/types';
import { CANCELLED, isReceipt, receiptOutlived } from './document-prompt';
import { flattenReceipt, scrubReceipt } from './production-receipts';

const DETAIL: ScrubDetail = {
  clearedFields: ['Document properties (Author, Title)', 'Earlier saved versions of the file (1)'],
  attachmentsFound: 1,
  attachmentsRemoved: 1,
  commentsFound: 4,
  commentsRemoved: 4,
  revisionsBefore: 2,
  unreferencedRemoved: 3,
  reported: ['The text and pictures on the pages were not changed.'],
  couldNotCheck: [],
};

const KEPT: HiddenFinding[] = [
  { category: 'bookmarks', count: 4, pages: [], defaultOn: false },
  {
    category: 'ocr-text',
    count: 312,
    pages: [2, 3],
    defaultOn: false,
    note: 'It makes a scanned page searchable.',
  },
];

describe('the Remove hidden information receipt', () => {
  it('says in the footer what went and how much was kept, briefly', () => {
    expect(scrubReceipt(DETAIL, KEPT).short).toBe(
      'Removed 2 kinds of hidden information. 2 kinds were not checked, so kept. The full list is above the page.'
    );
  });

  it('lists every removal, what was kept by choice and every reported sentence', () => {
    expect(scrubReceipt(DETAIL, KEPT).details).toEqual([
      'Removed: Document properties (Author, Title)',
      'Removed: Earlier saved versions of the file (1)',
      'Kept: Bookmarks (4) – readers of the file can use these, so they stay unless you check them.',
      'Kept: Searchable text of a scan (pages 2–3). It makes a scanned page searchable.',
      'The text and pictures on the pages were not changed.',
    ]);
  });

  it('says "by your choice" only for what the attorney unticked', () => {
    const unticked: HiddenFinding = { category: 'comments', count: 4, pages: [2], defaultOn: true };
    const { short, details } = scrubReceipt(DETAIL, [unticked, ...KEPT]);
    expect(details.filter((line) => line.includes('your choice'))).toEqual([
      'Kept by your choice: Comments and markup (4 on page 2).',
    ]);
    expect(short).toContain('You chose to keep 1. 2 kinds were not checked, so kept.');
  });

  it('never claims a removal when nothing was found', () => {
    const none = { ...DETAIL, clearedFields: [], commentsFound: 0, attachmentsFound: 0 };
    expect(scrubReceipt(none).short).toBe(
      'No hidden information was removed; the document was not changed. The full list is above the page.'
    );
    expect(scrubReceipt(none).details).toEqual(DETAIL.reported);
  });

  it('says so when comments asked for removal are still in the file', () => {
    const partial = { ...DETAIL, commentsRemoved: 1, attachmentsRemoved: 0 };
    const receipt = scrubReceipt(partial);
    expect(receipt.details).toContain('3 comments are still in the file.');
    expect(receipt.details).toContain('1 attached file is still in the file.');
    expect(receipt.short).toContain('3 comments are still in the file.');
  });

  it('does not repeat comments the attorney chose to keep as "still in the file"', () => {
    const keptComments: HiddenFinding[] = [
      { category: 'comments', count: 4, pages: [2], defaultOn: true },
    ];
    const receipt = scrubReceipt({ ...DETAIL, commentsRemoved: 0 }, keptComments);
    expect(receipt.details).toContain('Kept by your choice: Comments and markup (4 on page 2).');
    expect(receipt.details.some((line) => line.includes('still in the file'))).toBe(false);
  });

  it('passes on every could-not-check line, and flags it in the footer', () => {
    const unsure = {
      ...DETAIL,
      couldNotCheck: ['page 5 is one picture with no text', 'Could not check: page 9 (damaged)'],
    };
    const receipt = scrubReceipt(unsure);
    expect(receipt.details.slice(-2)).toEqual([
      'Could not check: page 5 is one picture with no text',
      'Could not check: page 9 (damaged)',
    ]);
    expect(receipt.short).toBe(
      'Removed 2 kinds of hidden information. Some of the file could not be checked. ' +
        'The full list is above the page.'
    );
  });
});

describe('the Flatten receipt', () => {
  it('says what was flattened, that links still work, and that hidden information stays', () => {
    expect(flattenReceipt({ annotationsFlattened: 5, notesRemoved: 3, linksKept: 2 })).toBe(
      'Flattened 5 markups into the pages. 3 sticky notes were removed, not flattened – a ' +
        'note is not page content. Undo brings them back. 2 links still work. Flatten does not ' +
        'remove hidden information – use Remove hidden information for that.'
    );
  });

  it('leaves out the parts with nothing to say', () => {
    expect(flattenReceipt({ annotationsFlattened: 1, notesRemoved: 0, linksKept: 1 })).toBe(
      'Flattened 1 markup into the pages. 1 link still works. Flatten does not remove ' +
        'hidden information – use Remove hidden information for that.'
    );
  });

  it('says plainly when there was nothing to flatten', () => {
    expect(flattenReceipt({ annotationsFlattened: 0, notesRemoved: 0, linksKept: 0 })).toBe(
      'There was nothing to flatten – this document has no markups.'
    );
    expect(flattenReceipt({ annotationsFlattened: 0, notesRemoved: 0, linksKept: 2 })).toBe(
      'There was nothing to flatten – this document has no markups. 2 links still work.'
    );
  });
});

// Lane 12's note: a file with nothing to offer is still rewritten (properties,
// a new file ID). The receipt says exactly that, never "nothing was done".
describe('Remove hidden information on a file with nothing to offer', () => {
  const nothing = { ...DETAIL, clearedFields: [], commentsFound: 0, attachmentsFound: 0 };
  it('says the properties went and nothing else was found', () => {
    const detail = { ...nothing, clearedFields: ['Document properties (Title, Author)'] };
    // The strip above the page leads with it too, not with a list of properties.
    expect(scrubReceipt(detail, [], true).conclusion).toBe(
      'Properties and metadata were removed; nothing else hidden was found.'
    );
    expect(scrubReceipt(detail, [], true).short).toMatch(
      /^Properties and metadata were removed; nothing else hidden was found\./
    );
  });

  it('says the document was not changed when not even properties were there', () => {
    expect(scrubReceipt(nothing, [], true).short).toMatch(
      /^Nothing hidden was found; the document was not changed\./
    );
  });
});

describe('a receipt and the tools chosen after it', () => {
  const receipt = {
    docId: 'doc-1',
    message: 'Remove hidden information: what changed and what is still in the file.',
    details: ['Removed: Document properties (Title)'],
    choices: [{ id: CANCELLED, label: 'Close', variant: 'quiet' as const }],
  };

  it('closes once another tool is chosen', () => {
    expect(receiptOutlived(receipt, 'organize', 'bates')).toBe(true);
    expect(receiptOutlived(receipt, 'organize', 'organize')).toBe(false);
  });

  it('leaves a question up until it is answered', () => {
    const question = { ...receipt, checklist: [], choices: [...receipt.choices] };
    expect(isReceipt(question)).toBe(false);
    expect(receiptOutlived(question, 'organize', 'bates')).toBe(false);
  });
});
