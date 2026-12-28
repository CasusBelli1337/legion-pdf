/**
 * The graphics and text state a content stream carries between its operators,
 * and the operators that change it. Split out of the walker (text-runs.ts) so
 * the walker is about SHOWING glyphs and this file is about everything the
 * stream sets up before it does: transforms, spacing, the face and size, the
 * fill colour, and the render mode.
 *
 * The colour and render mode are new here for editing. Removing text never
 * needed them; putting text BACK does — a replaced paragraph has to be set in
 * the same colour, and an invisible OCR layer (render mode 3) must be refused
 * as an edit target because the words the attorney sees are pixels.
 */

import type { StreamToken } from './content-lexer';
import type { GlyphMetrics } from './font-widths';
import type { PdfRect } from '@shared/types';
import {
  IDENTITY,
  apply,
  boundsOf,
  matrixFrom,
  multiply,
  translation,
  type Matrix,
} from './matrix';

/**
 * What `q` saves and `Q` puts back. The face, size, spacing, colour and render
 * mode are graphics state every bit as much as the transform is: Acrobat
 * PDFMaker sets a heading in `q … /TT2 1 Tf … Q` and relies on the `Q` to put
 * the body face back. Restoring only the transform left the whole page reading
 * as bold, measured with the bold face's widths.
 */
type SavedState = Omit<TextState, 'stack' | 'text' | 'line'>;

export interface TextState {
  ctm: Matrix;
  stack: SavedState[];
  text: Matrix;
  line: Matrix;
  font: GlyphMetrics | null;
  /** The `/Fn` resource name in force, so an edit can set text in the same face. */
  fontName: string;
  size: number;
  charSpacing: number;
  wordSpacing: number;
  horizontal: number;
  leading: number;
  rise: number;
  /** `Tr`: 0 fill … 3 invisible, 7 clip. */
  renderMode: number;
  /** Fill colour as "#rrggbb"; black until the stream says otherwise. */
  fillColor: string;
  /**
   * The clipping path in force: none, an upright rectangle in user space, or
   * 'complex' for any shape this does not follow. `Q` lifts it with the rest.
   * New text may only be drawn here if it lies inside it.
   */
  clip: Clip;
  /** The path under construction, in case the next operator makes it the clip. */
  path: Clip | 'empty';
}

export type Clip = PdfRect | 'complex' | null;

export function initialState(ctm: Matrix): TextState {
  return {
    ctm,
    stack: [],
    text: IDENTITY,
    line: IDENTITY,
    font: null,
    fontName: '',
    size: 0,
    charSpacing: 0,
    wordSpacing: 0,
    horizontal: 1,
    leading: 0,
    rise: 0,
    renderMode: 0,
    fillColor: '#000000',
    clip: null,
    path: 'empty',
  };
}

export function numbersOf(operands: readonly StreamToken[]): number[] {
  return operands.filter((token) => token.kind === 'number').map((token) => Number(token.text));
}

function last(values: readonly number[], fallback = 0): number {
  return values.at(-1) ?? fallback;
}

function nextLine(state: TextState, tx: number, ty: number): void {
  state.line = multiply(translation(tx, ty), state.line);
  state.text = state.line;
}

function channel(value: number): string {
  return Math.round(Math.max(0, Math.min(1, value)) * 255)
    .toString(16)
    .padStart(2, '0');
}

/** Gray, RGB, or CMYK components → "#rrggbb". Anything else stays black. */
export function hexOfComponents(components: readonly number[]): string {
  const [a = 0, b = 0, c = 0, d = 0] = components;
  if (components.length === 1) return `#${channel(a)}${channel(a)}${channel(a)}`;
  if (components.length === 3) return `#${channel(a)}${channel(b)}${channel(c)}`;
  if (components.length === 4) {
    return `#${channel((1 - a) * (1 - d))}${channel((1 - b) * (1 - d))}${channel((1 - c) * (1 - d))}`;
  }
  return '#000000';
}

/** Sets the fill colour from the operands when they are plain numbers. */
function setFill(state: TextState, operands: readonly StreamToken[]): void {
  const numbers = numbersOf(operands);
  // A pattern (`/P1 scn`) has no components to read; leave the colour alone.
  if (numbers.length === 0 || numbers.length !== operands.length) return;
  state.fillColor = hexOfComponents(numbers);
}

/** `x y w h re` under an upright transform is a rectangle we can follow; anything else is not. */
function addRectangle(state: TextState, operands: readonly StreamToken[]): void {
  const [x = 0, y = 0, width = 0, height = 0] = numbersOf(operands).slice(-4);
  const [a, b, c, d] = state.ctm;
  const upright =
    (Math.abs(b) < 1e-9 && Math.abs(c) < 1e-9) || (Math.abs(a) < 1e-9 && Math.abs(d) < 1e-9);
  if (state.path !== 'empty' || !upright) {
    state.path = 'complex';
    return;
  }
  state.path = boundsOf(
    [
      { x, y },
      { x: x + width, y: y + height },
    ].map((corner) => apply(state.ctm, corner))
  );
}

function complexPath(state: TextState): void {
  state.path = 'complex';
}

function intersection(first: PdfRect, second: PdfRect): PdfRect {
  const x = Math.max(first.x, second.x);
  const y = Math.max(first.y, second.y);
  return {
    x,
    y,
    width: Math.max(0, Math.min(first.x + first.width, second.x + second.width) - x),
    height: Math.max(0, Math.min(first.y + first.height, second.y + second.height) - y),
  };
}

function clipToPath(state: TextState): void {
  const { path, clip } = state;
  if (path === 'empty' || path === null) return;
  if (path === 'complex' || clip === 'complex') state.clip = 'complex';
  else state.clip = clip === null ? path : intersection(clip, path);
}

function endPath(state: TextState): void {
  state.path = 'empty';
}

/** The operators that paint or drop the path under construction. */
const PATH_ENDERS = ['n', 'S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*'];

export type StateHandler = (
  state: TextState,
  operands: StreamToken[],
  fonts: ReadonlyMap<string, GlyphMetrics>
) => void;

/** Every operator that changes state without showing anything. */
export const STATE_HANDLERS: Record<string, StateHandler> = {
  q: (state) => {
    const { stack: _stack, text: _text, line: _line, ...saved } = state;
    state.stack.push(saved);
  },
  Q: (state) => {
    // An unbalanced Q is a malformed stream; the state in force simply stays.
    Object.assign(state, state.stack.pop());
  },
  cm: (state, operands) => {
    state.ctm = multiply(matrixFrom(numbersOf(operands)), state.ctm);
  },
  BT: (state) => {
    state.text = IDENTITY;
    state.line = IDENTITY;
  },
  Tm: (state, operands) => {
    state.line = matrixFrom(numbersOf(operands));
    state.text = state.line;
  },
  Tf: (state, operands, fonts) => {
    const name = operands.filter((token) => token.kind === 'name').at(-1)?.text ?? '';
    state.fontName = name;
    state.font = fonts.get(name) ?? null;
    state.size = last(numbersOf(operands));
  },
  Td: (state, operands) => {
    const [tx = 0, ty = 0] = numbersOf(operands).slice(-2);
    nextLine(state, tx, ty);
  },
  TD: (state, operands) => {
    const [tx = 0, ty = 0] = numbersOf(operands).slice(-2);
    state.leading = -ty;
    nextLine(state, tx, ty);
  },
  'T*': (state) => nextLine(state, 0, -state.leading),
  TL: (state, operands) => {
    state.leading = last(numbersOf(operands));
  },
  Tc: (state, operands) => {
    state.charSpacing = last(numbersOf(operands));
  },
  Tw: (state, operands) => {
    state.wordSpacing = last(numbersOf(operands));
  },
  Tz: (state, operands) => {
    state.horizontal = last(numbersOf(operands), 100) / 100;
  },
  Ts: (state, operands) => {
    state.rise = last(numbersOf(operands));
  },
  Tr: (state, operands) => {
    state.renderMode = last(numbersOf(operands));
  },
  re: addRectangle,
  m: complexPath,
  l: complexPath,
  c: complexPath,
  v: complexPath,
  y: complexPath,
  W: clipToPath,
  'W*': clipToPath,
  ...Object.fromEntries(PATH_ENDERS.map((operator) => [operator, endPath])),
  g: setFill,
  rg: setFill,
  k: setFill,
  sc: setFill,
  scn: setFill,
};

/** Moves to the next line the way `'` and `"` do before they show. */
export function lineFeed(state: TextState): void {
  nextLine(state, 0, -state.leading);
}
