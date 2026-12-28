/**
 * What the find box does with a key or a click on one of its rows. The rules
 * themselves are in box-options.ts (tested); this hook carries them out.
 */

import { useCallback } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import { useLayoutStore } from '../../app/shell/layout-store';
import { withViewer } from '../../components/viewer';
import { boxKeyAction, moveHighlight, type BoxAction, type BoxOption } from './box-options';
import type { FindState } from './use-find';

interface BoxKeysOptions {
  find: FindState;
  options: readonly BoxOption[];
  highlight: number;
  setHighlight(index: number): void;
  /** The list is on screen. */
  isOpen: boolean;
  /** With nothing open there is no text to search: Enter can only open a tool. */
  hasDocument: boolean;
  setOpen(open: boolean): void;
  inputRef: RefObject<HTMLInputElement | null>;
}

export interface BoxKeys {
  onKeyDown(event: KeyboardEvent<HTMLInputElement>): void;
  choose(option: BoxOption | undefined): void;
}

function showHits(): void {
  useLayoutStore.getState().setFindOpen(true);
}

/** Esc: shut the list and the hit strip, and hand the keyboard back to the pages. */
function closeAll(input: HTMLInputElement | null): void {
  useLayoutStore.getState().setFindOpen(false);
  if (!withViewer((viewer) => viewer.focusPages())) input?.blur();
}

type Action = Exclude<BoxAction, null>;

/** What each key does, given how to open a row. */
function actionTable(
  options: BoxKeysOptions,
  choose: BoxKeys['choose']
): Record<Action, () => void> {
  const { find, highlight, setHighlight, setOpen, inputRef } = options;
  return {
    'open-tool': () => choose(options.options[highlight]),
    search: () => choose({ kind: 'text' }),
    next: () => {
      showHits();
      find.step(1);
    },
    previous: () => {
      showHits();
      find.step(-1);
    },
    'highlight-next': () => setHighlight(moveHighlight(highlight, 1, options.options)),
    'highlight-previous': () => setHighlight(moveHighlight(highlight, -1, options.options)),
    'close-list': () => setOpen(false),
    close: () => {
      setOpen(false);
      closeAll(inputRef.current);
    },
  };
}

export function useBoxKeys(options: BoxKeysOptions): BoxKeys {
  const { find, highlight, setOpen, inputRef } = options;

  const choose = useCallback(
    (option: BoxOption | undefined) => {
      if (option === undefined) return;
      setOpen(false);
      if (option.kind === 'text') {
        showHits();
        find.search();
        return;
      }
      // A tool was the point; the words typed to find it have done their job.
      find.setQuery('');
      inputRef.current?.blur();
      option.tool.run();
    },
    [find, inputRef, setOpen]
  );

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    const action = boxKeyAction(event, {
      isOpen: options.isOpen,
      highlighted: options.isOpen ? (options.options[highlight] ?? null) : null,
      canSearch: options.hasDocument && find.query.trim() !== '',
      hasHitsForQuery: find.isCurrent && find.matches.length > 0,
      hasHits: find.matches.length > 0,
    });
    if (action === null) return;
    // Stops the caret jumping to the ends of the box under the arrows.
    event.preventDefault();
    actionTable(options, choose)[action]();
  };

  return { onKeyDown, choose };
}
