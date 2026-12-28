import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { BookmarkNode } from '@shared/types';
import { BookmarkRow, type BookmarkRowActions } from './bookmark-row';

const ACTIONS: BookmarkRowActions = {
  disabled: false,
  onSelect: () => undefined,
  onPick: () => undefined,
  onDraft: () => undefined,
  onRename: () => undefined,
  onRemove: () => undefined,
};

const NODE: BookmarkNode = {
  title: 'Exhibit A - Bexley deposition, page 47',
  page: 3,
  children: [],
};

function row(node: BookmarkNode): string {
  return renderToStaticMarkup(
    createElement(BookmarkRow, {
      node,
      depth: 0,
      path: [0],
      draft: { kind: 'idle' },
      picked: false,
      actions: ACTIONS,
    })
  );
}

describe('a bookmark in the rail', () => {
  /**
   * Regression (screenshots at the panel's default width): titles were cut to
   * one line, so two exhibits' bookmarks read alike. A title now wraps to two
   * lines before it is cut, and the tooltip carries all of it.
   */
  it('wraps a long title and keeps the whole title in its tooltip', () => {
    const html = row(NODE);
    expect(html).toContain('line-clamp-4');
    expect(html).not.toContain('truncate');
    expect(html).toContain('title="Exhibit A - Bexley deposition, page 47 – page 3"');
  });
});
