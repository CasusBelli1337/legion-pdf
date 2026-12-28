/**
 * One content stream, read for optional content: which byte ranges go, which
 * are rewritten, and what in it was hidden. Reading changes nothing.
 *
 * `/OC /Name BDC … EMC` marks a span as belonging to a layer (or to a
 * membership rule over layers). A hidden span goes, nested marked content and
 * all (scrub-layers-span.ts decides how much of it). A visible span loses only
 * its `BDC` and `EMC`, so its content draws exactly as before but no longer
 * names a layer anyone could switch off. `/Name Do` of an XObject that is
 * itself on a switched-off layer goes too.
 */

import type { Edit, Operation } from './scrub-layers-lex';
import { observedAfter } from './scrub-layers-observe';
import {
  BUILD,
  CLIP,
  PAINT,
  planHiddenSpan,
  type PathBefore,
  type PendingShow,
} from './scrub-layers-span';

/**
 * What becomes of a span on a layer: taken out; kept on its layer (it shows
 * somewhere and was not chosen); merged into the page (it shows everywhere);
 * or not known.
 */
export type SpanAction = 'take' | 'keep' | 'merge' | 'unknown';

/** How names in one stream resolve through its resources. */
export interface StreamLookup {
  /** What to do with the optional content a `/OC /Name BDC` names. */
  property(name: string): SpanAction;
  /** True when `/Name Do` paints an XObject that is itself on a switched-off layer. */
  hiddenXObject(name: string): boolean;
}

export interface StreamPlan {
  edits: Edit[];
  /** Text shows replaced by pen moves; their replacement waits for the font widths. */
  shows: PendingShow[];
  /** Hidden spans and switched-off XObjects painted here. */
  hidden: number;
  /** Optional-content spans whose visibility could not be worked out. */
  unknown: number;
  /** XObject names still painted after the rewrite… */
  painted: Set<string>;
  /** …and names painted only inside hidden spans. */
  unpainted: Set<string>;
}

interface Frame {
  kind: 'hidden' | 'merged' | 'other';
  open: Operation;
  inner: Operation[];
  before: PathBefore;
}

interface Walk {
  lookup: StreamLookup;
  plan: StreamPlan;
  stack: Frame[];
  /** The outermost open hidden span: everything until its `EMC` belongs to it. */
  hidden: Frame | null;
  path: PathBefore;
  operations: readonly Operation[];
  /** Index of the operation being read. */
  index: number;
  length: number;
}

function cut(operation: Operation): Edit {
  return { start: operation.start, end: operation.end, text: ' ' };
}

function frame(kind: Frame['kind'], open: Operation, walk: Walk): Frame {
  return { kind, open, inner: [], before: { ...walk.path } };
}

function xobjectName(operation: Operation): string {
  return operation.operands.filter((token) => token.kind === 'name').at(-1)?.text ?? '';
}

/** Content stays wherever its layer cannot be told apart: an inline dictionary shows in pdf.js. */
function spanKind(walk: Walk, operation: Operation): Frame['kind'] {
  const [tag, properties] = operation.operands;
  if (tag?.kind !== 'name' || tag.text !== 'OC') return 'other';
  if (operation.operands.length !== 2 || properties?.kind !== 'name') return 'merged';
  const action = walk.lookup.property(properties.text);
  if (action === 'unknown') walk.plan.unknown += 1;
  if (action === 'take') return 'hidden';
  return action === 'merge' ? 'merged' : 'other';
}

function closeHidden(walk: Walk, span: Frame, close: Operation | null): void {
  walk.hidden = null;
  walk.plan.hidden += 1;
  const plan = planHiddenSpan(span.inner, span.before, (parameters) =>
    observedAfter(walk.operations, walk.index + 1, parameters)
  );
  if (plan.whole) {
    walk.plan.edits.push({ start: span.open.start, end: close?.end ?? walk.length, text: ' ' });
    return;
  }
  walk.plan.edits.push(cut(span.open), ...plan.edits, ...(close === null ? [] : [cut(close)]));
  walk.plan.shows.push(...plan.shows);
}

function insideHidden(walk: Walk, span: Frame, operation: Operation): void {
  const { operator } = operation;
  if (operator === 'EMC' && walk.stack.pop() === span) {
    closeHidden(walk, span, operation);
    return;
  }
  if (operator === 'BDC' || operator === 'BMC') walk.stack.push(frame('other', operation, walk));
  if (operator === 'Do') walk.plan.unpainted.add(xobjectName(operation));
  span.inner.push(operation);
}

type Handler = (walk: Walk, operation: Operation) => void;

const OUTSIDE = new Map<string, Handler>([
  [
    'BDC',
    (walk, operation) => {
      const opened = frame(spanKind(walk, operation), operation, walk);
      walk.stack.push(opened);
      if (opened.kind === 'hidden') walk.hidden = opened;
      if (opened.kind === 'merged') walk.plan.edits.push(cut(operation));
    },
  ],
  ['BMC', (walk, operation) => void walk.stack.push(frame('other', operation, walk))],
  [
    'EMC',
    (walk, operation) => {
      if (walk.stack.pop()?.kind === 'merged') walk.plan.edits.push(cut(operation));
    },
  ],
  [
    'Do',
    (walk, operation) => {
      const name = xobjectName(operation);
      if (!walk.lookup.hiddenXObject(name)) {
        walk.plan.painted.add(name);
        return;
      }
      walk.plan.edits.push(cut(operation));
      walk.plan.hidden += 1;
    },
  ],
]);

/** The path state every span starts from, kept over the whole stream. */
function trackPath(path: PathBefore, operator: string): void {
  if (BUILD.has(operator)) path.open = true;
  else if (CLIP.has(operator)) path.clip = true;
  else if (PAINT.has(operator)) [path.open, path.clip] = [false, false];
}

/**
 * The plan for one stream. A hidden span left open at the end of the stream
 * runs to its end, the way a viewer reads it.
 */
export function planStream(
  operations: readonly Operation[],
  lookup: StreamLookup,
  length: number
): StreamPlan {
  const walk: Walk = {
    lookup,
    plan: { edits: [], shows: [], hidden: 0, unknown: 0, painted: new Set(), unpainted: new Set() },
    stack: [],
    hidden: null,
    path: { open: false, clip: false },
    operations,
    index: 0,
    length,
  };
  for (const [index, operation] of operations.entries()) {
    walk.index = index;
    if (walk.hidden !== null) insideHidden(walk, walk.hidden, operation);
    else OUTSIDE.get(operation.operator)?.(walk, operation);
    trackPath(walk.path, operation.operator);
  }
  walk.index = operations.length;
  if (walk.hidden !== null) closeHidden(walk, walk.hidden, null);
  return walk.plan;
}
