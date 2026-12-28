/**
 * What a key press is allowed to mean. Every keyboard handler in the window
 * asks here, because the same mistake kept being possible in each one: a bare
 * key caught while a modifier is down (Alt+F4 opened the Pages panel instead of
 * closing the app), or a shortcut taken from someone in the middle of typing.
 *
 * keys.test.ts holds the rules, and holds every handler to using them.
 */

/** The part of a key event the rules read; a DOM event and a React one both fit. */
export interface KeyPress {
  key: string;
  target?: EventTarget | null;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  /** An input method is still choosing the word: Enter and Esc belong to it. */
  isComposing?: boolean;
  /** React keeps `isComposing` on the browser's own event. */
  nativeEvent?: { isComposing?: boolean };
}

/** Inputs nothing is typed into: Delete or Esc on a checkbox is not a caret key. */
const NOT_TYPED_INTO = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

/** Controls that take keys for themselves although no text goes in: type-ahead, Home and End. */
const USES_ITS_OWN_KEYS = new Set(['SELECT']);

interface ElementLike {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
}

/** True when text goes into the element: a text box, a form field, an editable block. */
export function isTextEntry(target: EventTarget | null | undefined): boolean {
  if (target === null || typeof target !== 'object') return false;
  const element = target as ElementLike;
  if (element.isContentEditable === true || element.tagName === 'TEXTAREA') return true;
  return element.tagName === 'INPUT' && !NOT_TYPED_INTO.has(element.type ?? 'text');
}

/** True when a key press belongs to something being typed into or stepped through. */
export function isTypingTarget(target: EventTarget | null | undefined): boolean {
  if (isTextEntry(target)) return true;
  const element = target as ElementLike | null | undefined;
  if (USES_ITS_OWN_KEYS.has(element?.tagName ?? '')) return true;
  return element?.tagName === 'INPUT' && element.type === 'range';
}

function isComposing(event: KeyPress): boolean {
  return event.isComposing === true || event.nativeEvent?.isComposing === true;
}

/** One of `keys`, pressed on its own: Alt+F4 is not F4, and Ctrl+Esc is not Esc. */
export function isPlainKey(event: KeyPress, ...keys: readonly string[]): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
  return !isComposing(event) && keys.includes(event.key);
}

/** A bare key that acts on the window or the page, so never while something is being typed. */
export function isShortcut(event: KeyPress, ...keys: readonly string[]): boolean {
  return isPlainKey(event, ...keys) && !isTypingTarget(event.target);
}

/**
 * Ctrl (Command on a Mac) with one key and nothing else. Not with Alt: Windows
 * reports AltGr as Ctrl+Alt, so a Polish "ó" (AltGr+O) would open the Open dialog.
 */
export function isCommandKey(event: KeyPress, key: string): boolean {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return false;
  return event.key.toLowerCase() === key.toLowerCase();
}
