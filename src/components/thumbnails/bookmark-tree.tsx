/**
 * The bookmarks tab of the rail. Click a heading and the viewer jumps to its
 * page; the pencil renames it, the bin removes it after a confirmation, and the
 * button underneath files the page on screen as a new bookmark.
 *
 * Every edit is the same round trip: a new tree is computed here and handed to
 * `ops:bookmarksSet`, then the rail re-reads it with `ops:bookmarksGet`.
 */

import { Bookmark } from 'lucide-react';
import { BUTTON, Notice, PanelState, Working } from '../panel';
import { useState } from 'react';
import type { BookmarkNode } from '@shared/types';
import {
  BOOKMARK_RECEIPTS,
  NO_DRAFT,
  addBookmark,
  bookmarkAt,
  defaultBookmarkTitle,
  newBookmarkTitle,
  removeBookmark,
  renameBookmark,
  samePath,
} from './bookmark-edits';
import type { BookmarkDraft, BookmarkPath } from './bookmark-edits';
import { BookmarkMoveBar } from './bookmark-move-bar';
import { BookmarkRow, InlineEdit } from './bookmark-row';
import type { BookmarkRowActions } from './bookmark-row';

interface BookmarkTreeProps {
  bookmarks: readonly BookmarkNode[];
  isLoading: boolean;
  /** The page the viewer is on — where "Bookmark this page" points. */
  currentPage: number;
  busy: boolean;
  error: string | null;
  onSelect(page: number): void;
  onCommit(tree: BookmarkNode[], receipt: string): void;
}

interface BranchProps {
  nodes: readonly BookmarkNode[];
  depth: number;
  path: BookmarkPath;
  draft: BookmarkDraft;
  picked: BookmarkPath | null;
  actions: BookmarkRowActions;
}

function draftFor(draft: BookmarkDraft, path: BookmarkPath): BookmarkDraft {
  const at = draft.kind === 'rename' || draft.kind === 'remove' ? draft.path : undefined;
  return at !== undefined && samePath(at, path) ? draft : NO_DRAFT;
}

function BookmarkBranch({ nodes, depth, path, draft, picked, actions }: BranchProps) {
  return (
    <ul className="flex flex-col">
      {nodes.map((node, index) => {
        const here = [...path, index];
        return (
          <li key={`${node.title}-${node.page}-${index}`}>
            <BookmarkRow
              node={node}
              depth={depth}
              path={here}
              draft={draftFor(draft, here)}
              picked={picked !== null && samePath(picked, here)}
              actions={actions}
            />
            {node.children.length > 0 && (
              <BookmarkBranch
                nodes={node.children}
                depth={depth + 1}
                path={here}
                draft={draft}
                picked={picked}
                actions={actions}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Pulse({ label }: { label: string }) {
  return (
    <div className="px-4 py-3">
      <Working phase={label} percent={null} />
    </div>
  );
}

function AddControl({
  draft,
  currentPage,
  busy,
  onDraft,
  onAdd,
}: {
  draft: BookmarkDraft;
  currentPage: number;
  busy: boolean;
  onDraft(draft: BookmarkDraft): void;
  onAdd(title: string): void;
}) {
  if (draft.kind === 'add') {
    return (
      <InlineEdit
        value={draft.title}
        label="Name for the new bookmark"
        confirmLabel="Add"
        disabled={busy}
        onChange={(title) => onDraft({ kind: 'add', title })}
        onConfirm={() => onAdd(draft.title)}
        onCancel={() => onDraft(NO_DRAFT)}
      />
    );
  }
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => onDraft({ kind: 'add', title: defaultBookmarkTitle(currentPage) })}
      className={`m-2 ${BUTTON.secondary}`}
    >
      Bookmark this page
    </button>
  );
}

interface ActionInputs {
  bookmarks: readonly BookmarkNode[];
  busy: boolean;
  onSelect(page: number): void;
  setDraft(draft: BookmarkDraft): void;
  setPicked(path: BookmarkPath | null): void;
  commit(tree: BookmarkNode[], receipt: string): void;
}

/** The row edits, each one tree in and one tree out. */
function buildActions({
  bookmarks,
  busy,
  onSelect,
  setDraft,
  setPicked,
  commit,
}: ActionInputs): BookmarkRowActions {
  return {
    disabled: busy,
    onSelect,
    onPick: setPicked,
    onDraft: setDraft,
    onRename: (path, title) => {
      const clean = title.trim();
      if (clean.length === 0) return;
      commit(renameBookmark(bookmarks, path, clean), BOOKMARK_RECEIPTS.renamed(clean));
    },
    onRemove: (path) => {
      const title = bookmarkAt(bookmarks, path)?.title ?? 'bookmark';
      setPicked(null);
      commit(removeBookmark(bookmarks, path), BOOKMARK_RECEIPTS.removed(title));
    },
  };
}

export function BookmarkTree(props: BookmarkTreeProps) {
  const { bookmarks, currentPage, busy, error, onSelect, onCommit } = props;
  const [draft, setDraft] = useState<BookmarkDraft>(NO_DRAFT);
  const [picked, setPicked] = useState<BookmarkPath | null>(null);

  const commit = (tree: BookmarkNode[], receipt: string): void => {
    setDraft(NO_DRAFT);
    onCommit(tree, receipt);
  };

  const add = (title: string): void => {
    const added = newBookmarkTitle(title, currentPage);
    commit(addBookmark(bookmarks, title, currentPage), BOOKMARK_RECEIPTS.added(added, currentPage));
  };

  if (props.isLoading) return <Pulse label="Reading the bookmarks…" />;
  const actions = buildActions({ bookmarks, busy, onSelect, setDraft, setPicked, commit });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {bookmarks.length === 0 ? (
          <PanelState icon={Bookmark} title="No bookmarks yet">
            Go to a page and press Bookmark this page.
          </PanelState>
        ) : (
          <BookmarkBranch {...{ nodes: bookmarks, depth: 0, path: [], draft, picked, actions }} />
        )}
      </div>
      {busy && <Pulse label="Saving the bookmarks…" />}
      {error !== null && (
        <div className="px-4 py-2">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      {picked !== null && draft.kind === 'idle' && (
        <BookmarkMoveBar
          bookmarks={bookmarks}
          picked={picked}
          busy={busy}
          onMoved={(moved, receipt) => {
            setPicked(moved.path);
            commit(moved.tree, receipt);
          }}
        />
      )}
      <div className="flex flex-col border-t border-armory-border">
        <AddControl {...{ draft, currentPage, busy, onDraft: setDraft, onAdd: add }} />
      </div>
    </div>
  );
}
