/**
 * The app's one tooltip. Any control that carries `data-tip` (and optionally
 * `data-tip-title` for a bold first line and `data-tip-side`) gets it: after a
 * short pause under the mouse, and at once when the keyboard lands on it – a
 * browser `title` tooltip never shows for the keyboard. It is placed beside
 * the control and kept inside the window and off its neighbours
 * (`tooltip-place.ts`), and it goes away on a click, Esc, a scroll or the
 * mouse leaving.
 *
 * Mounted once, at the root, so a control only has to say what its tip is
 * (`tipProps`, `shortcutProps` in app/shortcuts.ts).
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { placeTooltip, type Box, type TipSide } from './tooltip-place';

/** The pause under the mouse before a tip shows, close to Windows' own. */
const HOVER_DELAY_MS = 450;

const SIDES = new Set<TipSide>(['bottom', 'top', 'left', 'right']);

interface Shown {
  title: string | null;
  text: string;
  target: Box;
  side: TipSide;
  /** The controls around this one, which the tip must not cover. */
  avoid: Box[];
}

/** What counts as something the attorney could be reaching for. */
const CONTROLS =
  'button, a[href], input, select, textarea, [role="button"], [role="tab"], [role="radio"], ' +
  '[role="checkbox"], [role="separator"][tabindex]';

/** How far around a control its neighbours are looked for, and how big a "control" can be. */
const NEARBY = 160;
const CONTROL_MAX = { width: 400, height: 120 };

function boxOf(element: Element): Box {
  const rect = element.getBoundingClientRect();
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

function isNear(box: Box, target: Box): boolean {
  return (
    box.width > 0 &&
    box.height > 0 &&
    box.width <= CONTROL_MAX.width &&
    box.height <= CONTROL_MAX.height &&
    box.left < target.left + target.width + NEARBY &&
    target.left - NEARBY < box.left + box.width &&
    box.top < target.top + target.height + NEARBY &&
    target.top - NEARBY < box.top + box.height
  );
}

/** The controls near `element` (and the one with focus), not counting itself. */
function neighbours(element: HTMLElement, target: Box): Box[] {
  const focused = document.activeElement;
  const candidates = [...document.querySelectorAll(CONTROLS)];
  if (focused !== null && focused !== document.body) candidates.push(focused);
  return candidates
    .filter((other) => other !== element && !other.contains(element) && !element.contains(other))
    .map(boxOf)
    .filter((box) => isNear(box, target));
}

function readTip(element: HTMLElement): Shown | null {
  const text = element.dataset.tip ?? '';
  if (text === '') return null;
  const target = boxOf(element);
  const side = element.dataset.tipSide as TipSide | undefined;
  return {
    title: element.dataset.tipTitle ?? null,
    text,
    target,
    side: side !== undefined && SIDES.has(side) ? side : 'bottom',
    avoid: neighbours(element, target),
  };
}

function tipOf(node: EventTarget | null): HTMLElement | null {
  return node instanceof Element ? node.closest<HTMLElement>('[data-tip]') : null;
}

function listen(target: EventTarget, events: Record<string, EventListener>): () => void {
  for (const [name, handler] of Object.entries(events))
    target.addEventListener(name, handler, true);
  return () => {
    for (const [name, handler] of Object.entries(events)) {
      target.removeEventListener(name, handler, true);
    }
  };
}

/**
 * Follows the mouse and the keyboard, and reports which control's tip should
 * show (null for none). Returns the function that stops listening.
 */
function watchTips(show: (tip: Shown | null) => void): () => void {
  let timer = 0;
  let current: HTMLElement | null = null;
  // Only focus the attorney moved with the keyboard names its control: focus
  // the app hands back by itself (closing a pane) must not pop a tip over the page.
  let navigating = false;
  const hide = (): void => {
    window.clearTimeout(timer);
    current = null;
    show(null);
  };
  const onOver = (event: Event): void => {
    const element = tipOf(event.target);
    if (element === current) return;
    hide();
    if (element === null) return;
    current = element;
    timer = window.setTimeout(() => show(readTip(element)), HOVER_DELAY_MS);
  };
  const onFocus = (event: Event): void => {
    const element = tipOf(event.target);
    if (!navigating || element === null || !element.matches(':focus-visible')) return;
    window.clearTimeout(timer);
    current = element;
    show(readTip(element));
  };
  const onKey = (event: Event): void => {
    const { key } = event as KeyboardEvent;
    navigating = key === 'Tab' || key.startsWith('Arrow');
    if (key === 'Escape') hide();
  };
  const onPointer = (): void => {
    navigating = false;
    hide();
  };
  const offDocument = listen(document, {
    pointerover: onOver,
    focusin: onFocus,
    focusout: hide,
    pointerdown: onPointer,
    keydown: onKey,
    scroll: hide,
  });
  const offWindow = listen(window, { blur: hide });
  return () => {
    window.clearTimeout(timer);
    offDocument();
    offWindow();
  };
}

function useShownTip(): Shown | null {
  const [shown, setShown] = useState<Shown | null>(null);
  useEffect(() => watchTips(setShown), []);
  return shown;
}

export function TooltipLayer() {
  const shown = useShownTip();
  const ref = useRef<HTMLDivElement>(null);

  // Measured before paint, then placed: the tip is never seen in the wrong spot.
  useLayoutEffect(() => {
    const node = ref.current;
    if (shown === null || node === null) return;
    const { width, height } = node.getBoundingClientRect();
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const spot = placeTooltip(shown.target, { width, height }, viewport, shown.side, shown.avoid);
    node.style.left = `${spot.left}px`;
    node.style.top = `${spot.top}px`;
    node.style.visibility = 'visible';
  }, [shown]);

  if (shown === null) return null;
  return createPortal(
    <div
      ref={ref}
      role="tooltip"
      style={{ left: 0, top: 0, visibility: 'hidden' }}
      className="tooltip-enter pointer-events-none fixed z-[60] max-w-xs rounded-md border border-armory-border bg-armory-elevated px-2 py-1 shadow-glow-sm"
    >
      {shown.title !== null && (
        <span className="block text-xs font-semibold text-text-primary">{shown.title}</span>
      )}
      <span className="block text-xs whitespace-pre-line text-text-secondary">{shown.text}</span>
    </div>,
    document.body
  );
}
