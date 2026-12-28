/**
 * How wide the side panels are, and how that survives a restart.
 *
 * Pure arithmetic plus two localStorage keys, kept away from the components so
 * the clamps are tested rather than eyeballed. Widths are read SYNCHRONOUSLY
 * when a panel first renders, so a saved width is on screen in the first frame
 * — a panel that starts at its default and jumps a moment later is exactly the
 * flicker this is meant to avoid.
 */

export interface PanelSize {
  /** localStorage key the width is filed under. */
  storageKey: string;
  min: number;
  max: number;
  /** Where a double-click on the handle puts it back to. */
  preferred: number;
  /** A roomier default on a very wide window, where `preferred` looks like a sliver. */
  wide?: { fromWindow: number; preferred: number };
}

/** The right rail: page thumbnails and bookmarks. */
export const RAIL_SIZE: PanelSize = {
  storageKey: 'legion-pdf.rail-width',
  min: 140,
  max: 420,
  preferred: 176,
};

/**
 * The right rail while it shows Comments: notes are read as sentences, not
 * glanced at as thumbnails, so it opens wider and remembers its own width.
 */
export const COMMENTS_RAIL_SIZE: PanelSize = {
  storageKey: 'legion-pdf.rail-width.comments',
  min: 260,
  max: 640,
  preferred: 340,
};

/**
 * The left tool dock's panel — Organize, Bates, Redaction and the rest. 280 is
 * the narrowest a panel's two-to-a-row buttons still read in; on a 2560-wide
 * window it opens wide enough for the five Stamps tabs by name.
 */
export const DOCK_SIZE: PanelSize = {
  storageKey: 'legion-pdf.dock-width',
  min: 280,
  max: 520,
  preferred: 320,
  wide: { fromWindow: 2200, preferred: 420 },
};

/** The width a panel opens at before the attorney has dragged it: roomier on a very wide window. */
export function defaultWidth(size: PanelSize, windowWidth: number): number {
  return size.wide !== undefined && windowWidth >= size.wide.fromWindow
    ? size.wide.preferred
    : size.preferred;
}

export function clampWidth(size: PanelSize, width: number): number {
  if (!Number.isFinite(width)) return size.preferred;
  return Math.round(Math.min(size.max, Math.max(size.min, width)));
}

/** The saved width, or the default when nothing is saved or it is nonsense. */
export function readWidth(size: PanelSize, storage: Storage | null, windowWidth = 0): number {
  const fallback = defaultWidth(size, windowWidth);
  if (storage === null) return fallback;
  try {
    const raw = storage.getItem(size.storageKey);
    if (raw === null) return fallback;
    const parsed = Number.parseFloat(raw);
    return Number.isFinite(parsed) ? clampWidth(size, parsed) : fallback;
  } catch {
    return fallback;
  }
}

/** True once the attorney has set this panel's width (a drag, the keys, a double-click). */
export function hasSavedWidth(size: PanelSize, storage: Storage | null): boolean {
  try {
    return storage !== null && storage.getItem(size.storageKey) !== null;
  } catch {
    return false;
  }
}

export function writeWidth(size: PanelSize, storage: Storage | null, width: number): void {
  if (storage === null) return;
  try {
    storage.setItem(size.storageKey, String(clampWidth(size, width)));
  } catch {
    // A full or blocked storage is not a reason to refuse to resize a panel.
  }
}

/** Which way dragging the handle makes the panel wider. */
export type GrowDirection = 'left' | 'right';

/**
 * The width a drag has reached. The handle sits on the panel's INNER border,
 * so a rail on the right grows as the pointer moves left, and a dock on the
 * left grows as it moves right.
 */
export function widthFromDrag(
  size: PanelSize,
  grow: GrowDirection,
  startWidth: number,
  deltaX: number
): number {
  return clampWidth(size, startWidth + (grow === 'left' ? -deltaX : deltaX));
}
