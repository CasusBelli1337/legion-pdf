/**
 * What the paint walk carries from one instruction to the next, and the one
 * way anything it finds is recorded. Split from the walk itself so the shapes
 * (scrub-text-shapes.ts) and the pictures, graphics and text
 * (scrub-text-walk.ts) share one state without importing each other.
 */

import type { TextState } from '../edit/text-state';
import { NO_CLIP, narrowToPath, type ClipArea } from './scrub-text-clip';
import { initialInk, type InkState } from './scrub-text-ink';
import type { Paint, PaintWalk, TextInk } from './scrub-text-paint';
import { emptyPath, type PathShape } from './scrub-text-path';
import type { PaintResources } from './scrub-text-resources';

export interface Range {
  start: number;
  end: number;
}

export type Channel = 'fill' | 'stroke';

/** An open marked-content sequence: plain, a layer, or a layer known to be switched off. */
export type Marked = 'plain' | 'layer' | 'off';

export interface Walk {
  state: TextState;
  ink: InkState;
  clip: ClipArea;
  /** What `q` saved beyond the text walker's own state. */
  saved: { ink: InkState; clip: ClipArea }[];
  path: PathShape;
  /** `W` or `W*` was met: the path becomes part of the clip once it is painted or dropped. */
  clipPending: 'none' | 'nonzero' | 'evenodd';
  /** Clipping text was shown in this text object: its letters join the clip at `ET`. */
  textClipPending: boolean;
  resources: PaintResources;
  /** The page-level `Do` this walk is inside, or null for the page's own stream. */
  host: Range | null;
  layered: boolean;
  layerOff: boolean;
  marked: Marked[];
  openClips: { depth: number; ink: TextInk }[];
  inks: Map<number, TextInk>;
  inline: 'none' | 'dict' | 'data';
  inlineStart: number;
  /** The drawing order, shared with every reusable graphic walked from here. */
  order: { next: number };
  out: PaintWalk;
}

export function freshWalk(
  state: TextState,
  resources: PaintResources,
  host: Range | null,
  out: PaintWalk
): Walk {
  return {
    state,
    ink: initialInk(),
    clip: NO_CLIP,
    saved: [],
    path: emptyPath(),
    clipPending: 'none',
    textClipPending: false,
    resources,
    host,
    layered: false,
    layerOff: false,
    marked: [],
    openClips: [],
    inks: new Map(),
    inline: 'none',
    inlineStart: 0,
    order: { next: 0 },
    out,
  };
}

export function isLayered(walk: Walk): boolean {
  return walk.layered || walk.marked.some((kind) => kind !== 'plain');
}

export function isLayerOff(walk: Walk): boolean {
  return walk.layerOff || walk.marked.includes('off');
}

export function nextSeq(walk: Walk): number {
  walk.order.next += 1;
  return walk.order.next;
}

/** Clipping text stops being invisible the moment anything is painted through it. */
export function markPaint(walk: Walk): void {
  for (const open of walk.openClips) open.ink.clipsLaterPaint = true;
  walk.openClips = [];
}

export type Drawn = Pick<Paint, 'kind' | 'box' | 'placed' | 'colours' | 'cover' | 'unseen'>;

export function addPaint(walk: Walk, drawn: Drawn, range: Range, name: string | null): void {
  markPaint(walk);
  const at = walk.host ?? range;
  const pageLevel = walk.host === null && drawn.kind !== 'shape';
  walk.out.paints.push({
    ...drawn,
    seq: nextSeq(walk),
    start: at.start,
    end: at.end,
    removable: pageLevel,
    own: walk.host === null,
    layered: isLayered(walk),
    name: pageLevel ? name : null,
  });
}

/** The path is painted or dropped: a pending `W` takes effect, and the path is gone. */
export function finishPath(walk: Walk): void {
  if (walk.clipPending !== 'none') {
    walk.clip = narrowToPath(walk.clip, walk.path, walk.clipPending === 'evenodd');
  }
  walk.clipPending = 'none';
  walk.path = emptyPath();
}
