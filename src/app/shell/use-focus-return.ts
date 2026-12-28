/**
 * When a panel closes with the keyboard inside it (its Close button, Esc in
 * it), the browser drops focus on the page body and a keyboard user starts
 * again from the top of the window. This hands focus back to whatever opened
 * the panel – the "…" button of the quick tools, a side-panel icon – as Acrobat
 * and every dialog do. Used by the quick-tools customise panel and the side
 * panels; the All tools pane does the same by hand (tools-pane.tsx).
 */

import { useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';

export interface Focusable {
  isConnected: boolean;
  focus(): void;
}

/**
 * Where focus goes once the panel is gone: back to its opener, but only when
 * focus was in the panel, nothing else has taken it since, and the opener is
 * still on screen (hiding the quick-tools bar takes its "…" button with it).
 */
export function focusAfterClose(
  opener: Focusable | null,
  wasInside: boolean,
  focusLanded: boolean
): Focusable | null {
  if (!wasInside || focusLanded || opener === null || !opener.isConnected) return null;
  return opener;
}

function isFocusable(element: Element | null): element is Element & Focusable {
  return element !== null && typeof (element as Partial<Focusable>).focus === 'function';
}

/**
 * A ref for the panel's outer element; focus returns to the opener when it
 * unmounts. `content` names what the panel shows: when one panel swaps its
 * content (Pages to Bookmarks), whatever opened the new content is the opener.
 */
export function useFocusReturn<T extends HTMLElement>(content?: string): RefObject<T | null> {
  const panelRef = useRef<T>(null);
  useLayoutEffect(() => {
    const active = document.activeElement;
    const opener = isFocusable(active) && active !== document.body ? active : null;
    const panel = panelRef.current;
    return () => {
      // Layout cleanup runs before React takes the panel out of the page.
      const wasInside = panel?.contains(document.activeElement) ?? false;
      requestAnimationFrame(() => {
        const now = document.activeElement;
        const landed = now !== null && now !== document.body;
        focusAfterClose(opener, wasInside, landed)?.focus();
      });
    };
  }, [content]);
  return panelRef;
}
