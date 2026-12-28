/**
 * What to do with the inside of one hidden-layer span.
 *
 * A viewer skips the DRAWING inside a hidden span but still carries out
 * everything else in it: a colour set there, a font chosen, a transform, a
 * clipping path, the pen moved by text it did not draw. Most writers wrap each
 * layer in `q … Q`, or set the font afresh in every text object, so none of
 * that reaches what follows and the whole span goes, wrapper and all
 * (scrub-layers-observe.ts proves the font part). When something does reach
 * past it, cutting the span would move
 * or recolour visible content that follows, so instead every operator that
 * marks the page goes (text, paths, images, shadings, inline images) and every
 * operator that only sets things up stays. Text is replaced by a `TJ` that
 * moves the pen exactly as far, filled in by the caller from the font widths.
 */

import type { Edit, Operation } from './scrub-layers-lex';
import { SETS } from './scrub-layers-observe';

/** The path being built when the span opened, and whether it is to become a clip. */
export interface PathBefore {
  open: boolean;
  clip: boolean;
}

/** A text show replaced by a pen move; `edit.text` holds the fallback until widths are known. */
export interface PendingShow {
  operation: Operation;
  edit: Edit;
}

export interface SpanPlan {
  /** Nothing in the span outlives it: delete it whole. */
  whole: boolean;
  edits: Edit[];
  shows: PendingShow[];
}

export const BUILD = new Set(['m', 'l', 'c', 'v', 'y', 'h', 're']);
export const PAINT = new Set(['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'n']);
export const CLIP = new Set(['W', 'W*']);
const SHOW = new Set(['Tj', 'TJ', "'", '"']);

/** Operators that set up what later content may rely on, and draw nothing themselves. */
const SETUP = new Set([
  ...['w', 'J', 'j', 'M', 'd', 'ri', 'i', 'gs', 'q', 'Q', 'cm', 'W', 'W*'],
  ...['BT', 'ET', 'Tc', 'Tw', 'Tz', 'TL', 'Tf', 'Tr', 'Ts', 'Td', 'TD', 'Tm', 'T*'],
  ...['CS', 'cs', 'SC', 'SCN', 'sc', 'scn', 'G', 'g', 'RG', 'rg', 'K', 'k'],
]);

/** keep as is · drop · blank (paint becomes `n`) · show (text becomes a pen move). */
type Fate = 'keep' | 'drop' | 'blank' | 'show';

interface Decided {
  operation: Operation;
  fate: Fate;
}

interface PathRun {
  built: Decided[];
  clip: boolean;
  openedBefore: boolean;
}

/** Everything not listed – paths painted, images, shadings, nested marks, unknowns – goes. */
function fateOf(operator: string): Fate {
  if (SHOW.has(operator)) return 'show';
  return SETUP.has(operator) || BUILD.has(operator) ? 'keep' : 'drop';
}

/**
 * A path painted inside the span is not drawn. If it also clips, the clip
 * still applies to what follows: the path stays and only the paint becomes
 * `n`. A path begun before the span is ended with `n` so nothing later paints
 * it; one begun and painted inside the span goes entirely.
 */
function settlePath(run: PathRun, paint: Decided): void {
  const ending = paint.operation.operator === 'n' ? 'keep' : 'blank';
  if (run.clip) {
    paint.fate = ending;
  } else {
    for (const built of run.built) built.fate = 'drop';
    paint.fate = run.openedBefore ? ending : 'drop';
  }
  run.built = [];
  run.clip = false;
  run.openedBefore = false;
}

function decide(inner: readonly Operation[], before: PathBefore): Decided[] {
  const decided: Decided[] = [];
  const run: PathRun = { built: [], clip: before.clip, openedBefore: before.open };
  for (const operation of inner) {
    const entry: Decided = { operation, fate: fateOf(operation.operator) };
    decided.push(entry);
    if (BUILD.has(operation.operator)) run.built.push(entry);
    else if (CLIP.has(operation.operator)) run.clip = true;
    else if (PAINT.has(operation.operator)) settlePath(run, entry);
  }
  return decided;
}

/** Text positioning and showing: their effect ends with the text object they are in. */
const IN_TEXT = new Set(['Td', 'TD', 'Tm', 'T*', ...SHOW]);

interface Reach {
  depth: number;
  inText: boolean;
  /** Text settings made outside any `q … Q` of the span's own: they outlive it. */
  parameters: Set<string>;
}

/** `BT` or `ET` at the span's own level; false when the span closes a text object it did not open. */
function textObject(reach: Reach, operator: string): boolean {
  const opening = operator === 'BT';
  if (reach.inText === opening) return false;
  reach.inText = opening;
  return true;
}

/** Folds one kept operator in; false when its effect could reach past the span. */
function contained(reach: Reach, operator: string): boolean {
  if (operator === 'q' || operator === 'Q') {
    reach.depth += operator === 'q' ? 1 : -1;
    return reach.depth >= 0;
  }
  if (reach.depth > 0) return true;
  if (operator === 'BT' || operator === 'ET') return textObject(reach, operator);
  for (const parameter of SETS.get(operator) ?? []) reach.parameters.add(parameter);
  return IN_TEXT.has(operator) ? reach.inText : SETS.has(operator);
}

/**
 * The text settings the span leaves behind when that is ALL it leaves behind:
 * every other operator it keeps sits inside a `q … Q` or a `BT … ET` it opens
 * and closes. Null when anything else outlives it.
 */
function outliving(decided: readonly Decided[]): Set<string> | null {
  const reach: Reach = { depth: 0, inText: false, parameters: new Set() };
  for (const { operation, fate } of decided) {
    if (fate !== 'drop' && !contained(reach, operation.operator)) return null;
  }
  return reach.depth === 0 && !reach.inText ? reach.parameters : null;
}

/** What a show does besides showing: `'` and `"` move to the next line, `"` sets spacing first. */
export function lineMove(operation: Operation): string {
  if (operation.operator === "'") return ' T* ';
  if (operation.operator !== '"') return ' ';
  const [word = '0', character = '0'] = operation.operands
    .filter((token) => token.kind === 'number')
    .map((token) => token.text);
  return ` ${word} Tw ${character} Tc T* `;
}

const REPLACEMENT: Record<Exclude<Fate, 'keep'>, (operation: Operation) => string> = {
  drop: () => ' ',
  blank: () => ' n ',
  show: lineMove,
};

/**
 * The plan for one hidden span. `observed` says which of the text settings it
 * leaves behind anything after it would read; when none, the span goes whole.
 * Replacements are padded with spaces so no operator runs into its neighbour.
 */
export function planHiddenSpan(
  inner: readonly Operation[],
  before: PathBefore,
  observed: (parameters: ReadonlySet<string>) => ReadonlySet<string>
): SpanPlan {
  const decided = decide(inner, before);
  const outlives = outliving(decided);
  if (outlives !== null && (outlives.size === 0 || observed(outlives).size === 0)) {
    return { whole: true, edits: [], shows: [] };
  }
  const plan: SpanPlan = { whole: false, edits: [], shows: [] };
  for (const { operation, fate } of decided) {
    if (fate === 'keep') continue;
    const edit = { start: operation.start, end: operation.end, text: REPLACEMENT[fate](operation) };
    plan.edits.push(edit);
    if (fate === 'show') plan.shows.push({ operation, edit });
  }
  return plan;
}
