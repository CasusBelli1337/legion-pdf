/**
 * How the panel splitter shows what is happening to it. Hover and drag use the
 * brand colour; keyboard focus uses the text colour instead, because in the
 * dark theme the focus violet and the brand violet are close enough that a
 * focused handle and a hovered one looked the same (resize-handle-style.test.ts
 * reads the tokens of both themes to hold that apart).
 */

export const HANDLE_IDLE = 'bg-armory-splitter hover:bg-brand-400';
export const HANDLE_DRAGGING = 'bg-brand-500';
export const HANDLE_FOCUS = 'focus-visible:bg-text-primary';

export function handleClasses(isDragging: boolean): string {
  return (
    'group relative z-10 w-1 shrink-0 cursor-col-resize transition-colors duration-150 ' +
    `focus:outline-none ${isDragging ? HANDLE_DRAGGING : HANDLE_IDLE} ${HANDLE_FOCUS}`
  );
}
