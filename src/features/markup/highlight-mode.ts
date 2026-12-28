/**
 * Highlight mode: with the Highlight tool armed, every text selection the
 * attorney finishes on a page is highlighted the moment the mouse comes up —
 * no menu, no second click — and the tool stays armed for the next one.
 *
 * It goes through EXACTLY the path the selection menu's Highlight row uses
 * (`highlightSelection` with the live deps), so the mark, the receipt, the
 * dirty flag and Undo are the same whichever way the highlight was made.
 */

import { useEffect } from 'react';
import { documentSelection, releaseSelection } from '../../components/viewer/selection-model';
import { PAGE_ATTRIBUTE } from '../select-copy/dom-selection';
import type { SelectCopyEngineHandle } from '../select-copy/engine';
import {
  MarksRefusedError,
  highlightSelection,
  liveActionDeps,
  marksRefusal,
} from '../select-copy/menu-actions';
import { useSelectCopyEngine } from '../select-copy/use-select-copy-engine';
import { highlightFinishedSelection } from './highlight-selection';
import type { HighlightModeDeps } from './highlight-selection';

/** The viewer's scrolling page run (components/viewer/pdf-viewer). */
const PAGE_RUN_SELECTOR = '[data-page-run]';

function nodeOnPage(node: Node | null): boolean {
  const element = node instanceof Element ? node : (node?.parentElement ?? null);
  return element !== null && element.closest(`[${PAGE_ATTRIBUTE}]`) !== null;
}

function pageSelection(): Selection | null {
  const selection = window.getSelection();
  if (selection === null) return null;
  return nodeOnPage(selection.anchorNode) || nodeOnPage(selection.focusNode) ? selection : null;
}

export function liveHighlightDeps(engine: SelectCopyEngineHandle): HighlightModeDeps {
  const actions = liveActionDeps();
  return {
    read: pageSelection,
    held: () => documentSelection(engine.docId),
    payloadOf: (selection) => engine.selectionPayload(selection),
    refusal: marksRefusal,
    refuse: (reason) => {
      const said = reason.startsWith('Nothing') ? reason : `Nothing was highlighted. ${reason}`;
      actions.report(engine.docId, new MarksRefusedError(said));
    },
    highlight: (payload) => {
      releaseSelection(payload.docId);
      return highlightSelection(payload, actions);
    },
  };
}

/**
 * Mounted only while Highlight is armed. Listens on the window rather than the
 * viewer so a drag that ends just off the page still counts; one highlight at
 * a time, so a double mouseup cannot mark the same words twice.
 */
/** True for a press on a page or in the grey beside one – not the scrollbar, a panel or the toolbar. */
export function pressIsOnPages(target: unknown): boolean {
  const element = target instanceof Element ? target : null;
  const run = element?.closest(PAGE_RUN_SELECTOR) ?? null;
  return run !== null && element !== run;
}

const BUSY = 'Still making the last highlight. Drag again when it is done.';

export function useHighlightMode(): void {
  const engine = useSelectCopyEngine();

  useEffect(() => {
    if (engine === null) return;
    let running = false;
    // Only a drag that began on the pages is a highlight; a click on the toolbar is not.
    let beganOnPages = false;
    const onPointerDown = (event: PointerEvent): void => {
      beganOnPages = event.button === 0 && pressIsOnPages(event.target);
    };
    const finish = (): void => {
      if (running) {
        // Said, not dropped: a second drag during a long highlight used to vanish.
        if (pageSelection()?.isCollapsed === false)
          liveActionDeps().report(engine.docId, new Error(BUSY));
        return;
      }
      running = true;
      highlightFinishedSelection(liveHighlightDeps(engine))
        .catch((error: unknown) => liveActionDeps().report(engine.docId, error))
        .finally(() => {
          running = false;
        });
    };
    const onMouseUp = (event: MouseEvent): void => {
      if (event.button !== 0 || !beganOnPages) return;
      beganOnPages = false;
      // A frame later the browser has settled the selection (same as the menu).
      requestAnimationFrame(finish);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [engine]);
}
