/**
 * A long file name or bookmark title in a narrow place. It wraps, and where it
 * still does not fit it loses its MIDDLE: four exhibits that all read "Exhibit 1
 * – Supply Ag…" cannot be told apart. The whole name is there as soon as its
 * row is wide enough (the row is the `@container`), and always for a screen
 * reader; the row's own tooltip carries it for the pointer.
 */

import { tabLabel } from '@renderer/app/shell/tab-label';

interface Place {
  /** Characters sure to fit the lines at the place's usual width, so the lines never cut the end. */
  limit: number;
  lines: string;
  /** The row width from which the whole name is shown. */
  elided: string;
  whole: string;
}

const PLACES = {
  /** The bookmarks rail, 180 px or so. */
  rail: {
    limit: 56,
    lines: 'line-clamp-4',
    elided: '@min-[17rem]:hidden',
    whole: 'sr-only @min-[17rem]:not-sr-only',
  },
  /** A list in the tools pane. */
  pane: {
    limit: 62,
    lines: 'line-clamp-3',
    elided: '@min-[23rem]:hidden',
    whole: 'sr-only @min-[23rem]:not-sr-only',
  },
  /** Recent files on the home screen. */
  home: {
    limit: 78,
    lines: 'line-clamp-3',
    elided: '@min-[31rem]:hidden',
    whole: 'sr-only @min-[31rem]:not-sr-only',
  },
} as const satisfies Record<string, Place>;

interface LongNameProps {
  name: string;
  place: keyof typeof PLACES;
  className?: string;
}

export function LongName({ name, place, className = '' }: LongNameProps) {
  const { limit, lines, elided, whole } = PLACES[place];
  const short = tabLabel(name, limit);
  return (
    <span className={`relative min-w-0 break-words ${lines} ${className}`}>
      {short === name ? (
        name
      ) : (
        <>
          <span className={elided} aria-hidden>
            {short}
          </span>
          <span className={whole}>{name}</span>
        </>
      )}
    </span>
  );
}
