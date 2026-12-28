/**
 * Moves the bookmark the attorney clicked: up, down, under the one above, or
 * out a level. A bar under the list rather than four more icons on every row —
 * the rail is narrow, and a row of six icons crowds out the title it is for.
 */

import { ArrowDown, ArrowUp, IndentDecrease, IndentIncrease, type LucideIcon } from 'lucide-react';
import type { BookmarkNode } from '@shared/types';
import {
  BOOKMARK_RECEIPTS,
  bookmarkAt,
  bookmarkMoves,
  moveBookmark,
  nestBookmark,
  unnestBookmark,
  type BookmarkPath,
  type MovedBookmark,
} from './bookmark-edits';

interface MoveBarProps {
  bookmarks: readonly BookmarkNode[];
  picked: BookmarkPath;
  busy: boolean;
  onMoved(moved: MovedBookmark, receipt: string): void;
}

interface Move {
  label: string;
  icon: LucideIcon;
  allowed: boolean;
  run(): void;
}

function MoveButton({ move, busy }: { move: Move; busy: boolean }) {
  const Icon = move.icon;
  return (
    <button
      type="button"
      aria-label={move.label}
      title={move.label}
      disabled={busy || !move.allowed}
      onClick={move.run}
      className="rounded p-1.5 text-text-secondary transition-colors duration-150 hover:bg-armory-interactive hover:text-text-primary disabled:cursor-not-allowed disabled:text-text-muted disabled:opacity-(--opacity-disabled)"
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
    </button>
  );
}

export function BookmarkMoveBar({ bookmarks, picked, busy, onMoved }: MoveBarProps) {
  const node = bookmarkAt(bookmarks, picked);
  if (node === undefined) return null;
  const allowed = bookmarkMoves(bookmarks, picked);
  const above = bookmarkAt(bookmarks, [...picked.slice(0, -1), (picked.at(-1) ?? 0) - 1]);
  const moves: Move[] = [
    {
      label: 'Move up',
      icon: ArrowUp,
      allowed: allowed.up,
      run: () => onMoved(moveBookmark(bookmarks, picked, -1), BOOKMARK_RECEIPTS.moved(node.title)),
    },
    {
      label: 'Move down',
      icon: ArrowDown,
      allowed: allowed.down,
      run: () => onMoved(moveBookmark(bookmarks, picked, 1), BOOKMARK_RECEIPTS.moved(node.title)),
    },
    {
      label: 'Put under the bookmark above',
      icon: IndentIncrease,
      allowed: allowed.nest,
      run: () =>
        onMoved(
          nestBookmark(bookmarks, picked),
          BOOKMARK_RECEIPTS.nested(node.title, above?.title ?? '')
        ),
    },
    {
      label: 'Move out one level',
      icon: IndentDecrease,
      allowed: allowed.unnest,
      run: () => onMoved(unnestBookmark(bookmarks, picked), BOOKMARK_RECEIPTS.unnested(node.title)),
    },
  ];
  return (
    <div className="flex items-center gap-1 border-t border-armory-border px-2 py-1">
      <span className="min-w-0 flex-1 truncate text-xs text-text-muted" title={node.title}>
        {node.title}
      </span>
      {moves.map((move) => (
        <MoveButton key={move.label} move={move} busy={busy} />
      ))}
    </div>
  );
}
