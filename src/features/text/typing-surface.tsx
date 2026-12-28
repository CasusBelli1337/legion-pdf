/**
 * The surface the attorney actually types on: a textarea dressed as the text it
 * is about to become. No border, no background, no scrollbar — the page shows
 * through, so what is on screen is what lands in the file.
 *
 * Its width is the engine's wrap width and its line height is the engine's line
 * step, which is what makes a line that wraps here wrap there.
 */

import { useEffect, useLayoutEffect, useRef, type CSSProperties, type RefObject } from 'react';
import type { ClientPoint } from '@renderer/components/viewer';
import { textDecorationFor, type TextDraft } from './editor-state';
import { cssFontStack } from './font-metrics';
import type { EditorLayout } from './text-geometry';

export interface TypingSurfaceProps {
  layout: EditorLayout;
  draft: TextDraft;
  page: number;
  readOnly: boolean;
  onText(text: string): void;
  /** How tall the text has actually grown, so the preview can follow it down. */
  onGrow(height: number): void;
  onKey(event: { key: string; ctrlKey: boolean; metaKey: boolean; preventDefault(): void }): void;
  onLeave(next: EventTarget | null): void;
  /** Indent, alignment, a turn — what editing an existing paragraph adds. */
  extraStyle?: CSSProperties;
  /**
   * Where the attorney clicked to open this text, in viewport pixels. The
   * cursor starts there, the way it does in a word processor; without it the
   * cursor starts at the end of the text.
   */
  caretAt?: ClientPoint | null;
}

/**
 * Puts the cursor under the click that opened the editor, or at the end of the
 * text when the click cannot be resolved to a character. A browser leaves a
 * freshly focused text box with its cursor at the very start, which is the one
 * place nobody clicking the middle of a paragraph meant.
 */
function useCaretAtClick(caretAt: ClientPoint | null | undefined) {
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const clicked = useRef(caretAt ?? null);
  useEffect(() => {
    const field = fieldRef.current;
    if (field === null) return;
    const point = clicked.current;
    const hit = point === null ? null : document.caretPositionFromPoint(point.x, point.y);
    const offset = hit !== null && hit.offsetNode === field ? hit.offset : field.value.length;
    field.setSelectionRange(offset, offset);
  }, []);
  return fieldRef;
}

/**
 * The engine does not clip a text box, so neither does the preview: text that
 * outgrows the drawn box flows past the bottom of it on screen exactly as it
 * will in the file. Measured by collapsing the box for one frame — cheaper and
 * steadier than a mirror element, and it leaves the DOM as it found it.
 */
function measureContent(field: HTMLTextAreaElement): number {
  const previous = field.style.height;
  field.style.height = '0px';
  const needed = field.scrollHeight;
  field.style.height = previous;
  return needed;
}

/**
 * A paragraph arrives as running text and wraps HERE, in the screen's stand-in
 * face — which may take a line more than the page did. Measured once it is laid
 * out, so nothing is cut off before the first keystroke.
 */
function useGrowOnMount(
  fieldRef: RefObject<HTMLTextAreaElement | null>,
  onGrow: (height: number) => void
): void {
  const grow = useRef(onGrow);
  useEffect(() => {
    grow.current = onGrow;
  });
  useLayoutEffect(() => {
    if (fieldRef.current !== null) grow.current(measureContent(fieldRef.current));
  }, [fieldRef]);
}

export function TypingSurface({
  layout,
  draft,
  page,
  readOnly,
  onText,
  onGrow,
  onKey,
  onLeave,
  extraStyle,
  caretAt,
}: TypingSurfaceProps) {
  const fieldRef = useCaretAtClick(caretAt);
  useGrowOnMount(fieldRef, onGrow);
  return (
    <textarea
      ref={fieldRef}
      autoFocus
      value={draft.text}
      readOnly={readOnly}
      spellCheck={false}
      placeholder="Type here"
      aria-label={`Text for page ${page}`}
      onChange={(event) => {
        onText(event.target.value);
        onGrow(measureContent(event.currentTarget));
      }}
      onKeyDown={onKey}
      onBlur={(event) => onLeave(event.relatedTarget)}
      className="pointer-events-auto absolute resize-none overflow-hidden border-0 bg-transparent p-0 outline-none placeholder:text-text-muted"
      style={{
        ...extraStyle,
        left: `${layout.left}px`,
        top: `${layout.top}px`,
        width: `${layout.width}px`,
        height: `${layout.height}px`,
        fontFamily: cssFontStack(draft.font.family),
        fontSize: `${layout.fontSizePx}px`,
        lineHeight: `${layout.lineHeightPx}px`,
        fontWeight: draft.font.bold === true ? 700 : 400,
        fontStyle: draft.font.italic === true ? 'italic' : 'normal',
        textDecoration: textDecorationFor(draft),
        color: draft.color,
        caretColor: draft.color,
      }}
    />
  );
}
