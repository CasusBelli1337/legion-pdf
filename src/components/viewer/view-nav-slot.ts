/**
 * Where the page and zoom controls are drawn. They belong to the viewer (it
 * owns the scroll position and the fit mode) but they LIVE at the foot of the
 * right-hand strip, as in Acrobat – so the strip offers an element and the
 * viewer portals its controls into it. No element, no controls: with nothing
 * open the foot of the strip is simply empty.
 */

import { create } from 'zustand';

interface ViewNavSlot {
  element: HTMLElement | null;
  setElement(element: HTMLElement | null): void;
}

export const useViewNavSlot = create<ViewNavSlot>((set) => ({
  element: null,
  setElement: (element) => set({ element }),
}));
