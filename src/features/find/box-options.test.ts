import { describe, expect, it } from 'vitest';
import type { ToolEntry } from '../../app/tool-catalog';
import {
  boxKeyAction,
  boxOptions,
  initialHighlight,
  MAX_TOOLS,
  moveHighlight,
  rankTools,
  textRowLabel,
  type BoxContext,
  type BoxOption,
} from './box-options';

function tool(id: string, title: string, hint = '', needsDocument = true): ToolEntry {
  return { id, title, hint, needsDocument, icon: (() => null) as never, run: () => undefined };
}

const REDACT = tool('redact', 'Redact', 'Permanently remove text and images');
const SCRUB = tool('scrub', 'Remove hidden information', 'Often used with redaction');
const COMBINE = tool('combine', 'Combine files', 'Merge PDFs', false);

const IDLE: BoxContext = {
  isOpen: true,
  highlighted: null,
  canSearch: true,
  hasHitsForQuery: false,
  hasHits: false,
};

describe('the rows under the find box', () => {
  it('puts a match in the name before a match in what the tool does', () => {
    expect(rankTools('redact', [SCRUB, REDACT]).map((entry) => entry.id)).toEqual([
      'redact',
      'scrub',
    ]);
  });

  it('keeps the list short', () => {
    const many = Array.from({ length: 10 }, (_, index) => tool(`t${index}`, `Page tool ${index}`));
    expect(rankTools('page', many)).toHaveLength(MAX_TOOLS);
  });

  it('offers the tools, then the search of this document, once something is typed', () => {
    const rows = boxOptions('redact', [REDACT, SCRUB], true);
    expect(rows.map((row) => row.kind)).toEqual(['tool', 'tool', 'text']);
    expect(boxOptions('  ', [REDACT], true)).toEqual([]);
  });

  it('with nothing open: tools only, and the ones that need a document dimmed', () => {
    const rows = boxOptions('e', [REDACT, COMBINE], false);
    expect(rows).toEqual([
      { kind: 'tool', tool: REDACT, enabled: false },
      { kind: 'tool', tool: COMBINE, enabled: true },
    ]);
  });
});

describe('the highlight', () => {
  const withDocument = boxOptions('redact', [REDACT, SCRUB], true);

  it('starts on nothing with a document open, so Enter searches the text', () => {
    expect(initialHighlight(withDocument, true)).toBe(-1);
  });

  it('starts on the first tool that can run with nothing open', () => {
    expect(initialHighlight(boxOptions('e', [REDACT, COMBINE], false), false)).toBe(1);
  });

  it('walks the rows with the arrows and wraps at both ends', () => {
    expect(moveHighlight(-1, 1, withDocument)).toBe(0);
    expect(moveHighlight(0, 1, withDocument)).toBe(1);
    expect(moveHighlight(2, 1, withDocument)).toBe(0);
    expect(moveHighlight(-1, -1, withDocument)).toBe(2);
    expect(moveHighlight(0, -1, withDocument)).toBe(2);
  });

  it('steps over a dimmed tool', () => {
    const rows = boxOptions('e', [REDACT, COMBINE], false);
    expect(moveHighlight(1, 1, rows)).toBe(1);
    expect(moveHighlight(-1, -1, rows)).toBe(1);
    expect(moveHighlight(-1, 1, boxOptions('e', [REDACT], false))).toBe(-1);
  });
});

describe('what a key does in the find box', () => {
  const toolRow: BoxOption = { kind: 'tool', tool: REDACT, enabled: true };

  it('Enter with no tool highlighted searches the text, as find always has', () => {
    expect(boxKeyAction({ key: 'Enter' }, IDLE)).toBe('search');
    expect(boxKeyAction({ key: 'Enter' }, { ...IDLE, highlighted: { kind: 'text' } })).toBe(
      'search'
    );
  });

  it('Enter steps through the hits once they are for what is typed', () => {
    const found = { ...IDLE, isOpen: false, hasHitsForQuery: true, hasHits: true };
    expect(boxKeyAction({ key: 'Enter' }, found)).toBe('next');
    expect(boxKeyAction({ key: 'Enter', shiftKey: true }, found)).toBe('previous');
  });

  it('Enter searches again when the words changed since the last search', () => {
    expect(boxKeyAction({ key: 'Enter' }, { ...IDLE, hasHits: true })).toBe('search');
  });

  it('Enter on a highlighted tool opens it, and does nothing on a dimmed one', () => {
    expect(boxKeyAction({ key: 'Enter' }, { ...IDLE, highlighted: toolRow })).toBe('open-tool');
    const dimmed: BoxOption = { ...toolRow, enabled: false };
    expect(boxKeyAction({ key: 'Enter' }, { ...IDLE, highlighted: dimmed })).toBeNull();
  });

  it('Enter does nothing with no document and no tool to open', () => {
    expect(boxKeyAction({ key: 'Enter' }, { ...IDLE, canSearch: false })).toBeNull();
  });

  it('arrows move the highlight while the list is open, and walk the hits once it is shut', () => {
    expect(boxKeyAction({ key: 'ArrowDown' }, IDLE)).toBe('highlight-next');
    expect(boxKeyAction({ key: 'ArrowUp' }, IDLE)).toBe('highlight-previous');
    const shut = { ...IDLE, isOpen: false, hasHits: true };
    expect(boxKeyAction({ key: 'ArrowDown' }, shut)).toBe('next');
    expect(boxKeyAction({ key: 'ArrowUp' }, shut)).toBe('previous');
    expect(boxKeyAction({ key: 'ArrowDown' }, { ...shut, hasHits: false })).toBeNull();
  });

  it('the first Esc only shuts the list; the second leaves the box', () => {
    expect(boxKeyAction({ key: 'Escape' }, IDLE)).toBe('close-list');
    expect(boxKeyAction({ key: 'Escape' }, { ...IDLE, isOpen: false })).toBe('close');
    expect(boxKeyAction({ key: 'Escape' }, { ...IDLE, isOpen: false, hasHits: true })).toBe(
      'close'
    );
  });

  it('typing and modified keys are left to the box', () => {
    expect(boxKeyAction({ key: 'a' }, IDLE)).toBeNull();
    expect(boxKeyAction({ key: 'Enter', ctrlKey: true }, IDLE)).toBeNull();
    expect(boxKeyAction({ key: 'ArrowDown', altKey: true }, IDLE)).toBeNull();
  });
});

describe('the "In this document" row', () => {
  it('invites Enter before the count is in', () => {
    expect(textRowLabel('a', null)).toEqual({
      title: 'Find "a" in this document',
      hint: 'Press Enter',
    });
  });

  it('shows the search moving while it counts', () => {
    const counting = { query: 'redact', count: null, progress: 'Page 3 of 12' };
    expect(textRowLabel('redact', counting)).toEqual({
      title: 'Searching for "redact"',
      hint: 'Page 3 of 12',
    });
  });

  it("says how many hits there are, in the proposal's words", () => {
    expect(textRowLabel('redact', { query: 'redact', count: 4, progress: null })).toEqual({
      title: '4 matches for "redact"',
      hint: 'Enter to step through them',
    });
    expect(textRowLabel('redact', { query: 'redact', count: 1, progress: null }).title).toBe(
      '1 match for "redact"'
    );
    expect(textRowLabel('zzz', { query: 'zzz', count: 0, progress: null }).title).toBe(
      'No matches for "zzz"'
    );
  });

  it('never shows a count for words that have changed since it was taken', () => {
    const old = { query: 'reda', count: 9, progress: null };
    expect(textRowLabel('redact', old).title).toBe('Find "redact" in this document');
  });
});
