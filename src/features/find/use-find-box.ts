/**
 * Everything the find box needs, assembled once: what is typed, whether the
 * list under it is showing and which row is highlighted, the rows themselves,
 * the running count of hits, and Ctrl+F. The component is then plain layout.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { filterTools } from '../../app/tool-catalog';
import { useViewerApi } from '../../components/viewer';
import { boxOptions, initialHighlight, textRowLabel } from './box-options';
import { useBoxKeys } from './use-box-keys';
import { useFind } from './use-find';
import { useMatchPreview } from './use-match-preview';

/** Ctrl+F: the cursor into the box, what was there selected so typing replaces it. */
function useFindShortcut(inputRef: RefObject<HTMLInputElement | null>): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const isCtrlF = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f';
      if (!isCtrlF || event.shiftKey || event.altKey) return;
      event.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inputRef]);
}

export function useFindBox() {
  const api = useViewerApi();
  const find = useFind(api);
  const hasDocument = api !== null;
  const [isOpen, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  useFindShortcut(inputRef);

  const options = useMemo(
    () => boxOptions(find.query, filterTools(find.query), hasDocument),
    [find.query, hasDocument]
  );
  const showList = isOpen && find.query.trim() !== '';
  const preview = useMatchPreview(api, find.query, showList && hasDocument);

  /** The list opens on the words typed, with the highlight where it starts. */
  const reopen = useCallback(
    (query: string) => {
      setOpen(query.trim() !== '');
      const rows = boxOptions(query, filterTools(query), hasDocument);
      setHighlight(initialHighlight(rows, hasDocument));
    },
    [hasDocument]
  );
  const keys = useBoxKeys({
    ...{ find, options, highlight, setHighlight, setOpen, hasDocument, inputRef },
    isOpen: showList,
  });
  const textRow = textRowLabel(find.query, preview);
  return {
    find,
    options,
    highlight,
    setHighlight,
    setOpen,
    showList,
    inputRef,
    reopen,
    keys,
    textRow,
  };
}
