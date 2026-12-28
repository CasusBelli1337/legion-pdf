/**
 * Which tools are drawing their own pending work on the page right now.
 *
 * A placed signature or e-signature field is drawn by its panel, with the
 * handles that move it. Shut, the panel took it off the page while the footer
 * went on counting it. So the document column draws the same work as WAITING
 * whenever no panel is drawing it – and this is how it knows.
 */

import { useEffect } from 'react';
import { create } from 'zustand';

const useOwners = create<{ open: Readonly<Record<string, number>> }>(() => ({ open: {} }));

function count(id: string, by: 1 | -1): void {
  useOwners.setState(({ open }) => ({ open: { ...open, [id]: (open[id] ?? 0) + by } }));
}

/** Called by the panel that draws the interactive overlay, for as long as it is mounted. */
export function useOwnsOverlay(id: string): void {
  useEffect(() => {
    count(id, 1);
    return () => count(id, -1);
  }, [id]);
}

/** True while a panel is drawing this work itself. */
export function useIsOverlayOwned(id: string): boolean {
  return useOwners((state) => (state.open[id] ?? 0) > 0);
}
