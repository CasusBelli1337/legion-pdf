/**
 * The small numeric field used for the page jump and the zoom box. Typing never
 * moves the document — the value is committed on Enter or when the field loses
 * focus. The toolbar's button classes live in `app/shell/toolbar`, shared with
 * the file actions merged into the same row.
 */

import { useEffect, useRef, useState } from 'react';
import type { ShortcutProps } from '../../app/shortcuts';
import { isPlainKey } from '@renderer/lib/keys';

interface NumberFieldProps {
  label: string;
  value: number;
  suffix?: string;
  /** Narrow, for the right strip, where the field has 44px to live in. */
  compact?: boolean;
  /** Tooltip and shortcut (app/shortcuts.ts); the label alone when omitted. */
  tip?: ShortcutProps;
  /** Each new value puts the cursor in the field with its number selected. */
  focusSignal?: number;
  onCommit(value: number): void;
}

/**
 * Focuses the field whenever `signal` moves. The value it mounted with is not
 * a request: a tab switch remounts the field, and that must not steal focus.
 */
function useFocusSignal(signal: number | undefined) {
  const ref = useRef<HTMLInputElement>(null);
  const seen = useRef(signal);
  useEffect(() => {
    if (signal === seen.current) return;
    seen.current = signal;
    ref.current?.focus();
    ref.current?.select();
  }, [signal]);
  return ref;
}

export function NumberField(props: NumberFieldProps) {
  const { label, value, suffix, compact, tip, focusSignal, onCommit } = props;
  const inputRef = useFocusSignal(focusSignal);
  // The field shows the live value unless it is being edited, so scrolling the
  // document keeps the page box up to date without stealing what is being typed.
  const [edit, setEdit] = useState<string | null>(null);
  const draft = edit ?? String(value);

  const commit = (): void => {
    const parsed = Number.parseFloat(draft);
    setEdit(null);
    if (Number.isFinite(parsed)) onCommit(parsed);
  };

  return (
    <span className="flex shrink-0 items-center gap-1">
      <input
        ref={inputRef}
        className={`h-6 rounded border border-armory-border bg-armory-base text-center font-mono text-xs text-text-primary focus:border-armory-focus focus:outline-none ${
          compact === true ? 'w-9 px-0.5' : 'w-12 px-1.5'
        }`}
        value={draft}
        aria-label={label}
        // A plain browser tip: the tooltip layer would sit over the box while it is typed in.
        title={tip?.['data-tip'] ?? label}
        aria-keyshortcuts={tip?.['aria-keyshortcuts']}
        onChange={(event) => setEdit(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          // Enter commits directly rather than through blur: a half-typed page
          // number must never survive on screen after the document has moved.
          if (isPlainKey(event, 'Enter')) {
            commit();
            event.currentTarget.blur();
          }
          if (isPlainKey(event, 'Escape')) setEdit(null);
        }}
      />
      {suffix !== undefined && <span className="readout text-text-muted">{suffix}</span>}
    </span>
  );
}
