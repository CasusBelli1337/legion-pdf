/**
 * The graphics and text state a PDF reader keeps while it draws a page, held to
 * the part that decides WHERE a glyph lands. It mirrors pdfjs' own canvas
 * (`CanvasGraphics`) operator for operator, because the point of this module is
 * that a mark sits exactly where the page on screen shows the letters.
 */

export type Matrix = readonly [number, number, number, number, number, number];

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** What pdfjs' font object says about a face; every field may be missing. */
export interface FontLike {
  vertical?: boolean;
  isType3Font?: boolean;
  /** Top and bottom of the face in ems (0.89, -0.21). Zero when the file does not say. */
  ascent?: number;
  descent?: number;
  fontMatrix?: readonly number[];
  bbox?: readonly number[];
}

export interface TextState {
  ctm: Matrix;
  textMatrix: Matrix;
  x: number;
  y: number;
  lineX: number;
  lineY: number;
  charSpacing: number;
  wordSpacing: number;
  hScale: number;
  leading: number;
  rise: number;
  renderMode: number;
  /** Fill colour in force, "#rrggbb" as pdfjs writes it; '' when not yet set (black). */
  fill: string;
  font: FontLike | null;
  fontSize: number;
  fontDirection: 1 | -1;
}

export function initialState(): TextState {
  return {
    ctm: IDENTITY,
    textMatrix: IDENTITY,
    x: 0,
    y: 0,
    lineX: 0,
    lineY: 0,
    charSpacing: 0,
    wordSpacing: 0,
    hScale: 1,
    leading: 0,
    rise: 0,
    renderMode: 0,
    fill: '',
    font: null,
    fontSize: 0,
    fontDirection: 1,
  };
}

/** `inner` applied first, then `outer` — the order a nested transform composes in. */
export function multiply(outer: Matrix, inner: Matrix): Matrix {
  const [a1, b1, c1, d1, e1, f1] = outer;
  const [a2, b2, c2, d2, e2, f2] = inner;
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ];
}

export function applyTo(matrix: Matrix, x: number, y: number): { x: number; y: number } {
  const [a, b, c, d, e, f] = matrix;
  return { x: a * x + c * y + e, y: b * x + d * y + f };
}

/** Six finite numbers as a matrix, or null when the operator carried something else. */
export function matrixOf(value: unknown): Matrix | null {
  if (value === null || typeof value !== 'object') return null;
  const numbers = Array.from(value as ArrayLike<unknown>).slice(0, 6);
  if (numbers.length !== 6 || numbers.some((entry) => typeof entry !== 'number')) return null;
  const [a, b, c, d, e, f] = numbers as [number, number, number, number, number, number];
  return [a, b, c, d, e, f];
}

function numberOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function moveText(state: TextState, x: unknown, y: unknown): void {
  state.lineX += numberOf(x);
  state.lineY += numberOf(y);
  state.x = state.lineX;
  state.y = state.lineY;
}

function setFont(state: TextState, font: FontLike | null, size: unknown): void {
  const points = numberOf(size);
  state.font = font;
  state.fontSize = Math.abs(points);
  state.fontDirection = points < 0 ? -1 : 1;
}

export type FontLookup = (name: string) => FontLike | null;

/** An extended graphics state can carry a font, exactly as `Tf` does. */
function setGState(state: TextState, entries: unknown, fontOf: FontLookup): void {
  if (!Array.isArray(entries)) return;
  for (const entry of entries as unknown[]) {
    if (!Array.isArray(entry) || entry[0] !== 'Font' || !Array.isArray(entry[1])) continue;
    const [name, size] = entry[1] as unknown[];
    if (typeof name === 'string') setFont(state, fontOf(name), size);
  }
}

export type StateHandler = (state: TextState, args: readonly unknown[], fontOf: FontLookup) => void;

/** Every operator that changes where the next glyph goes, by its pdfjs name. */
export const STATE_OPS: Readonly<Record<string, StateHandler>> = {
  transform: (state, args) => {
    const matrix = matrixOf(args);
    if (matrix !== null) state.ctm = multiply(state.ctm, matrix);
  },
  beginText: (state) => {
    Object.assign(state, { textMatrix: IDENTITY, x: 0, y: 0, lineX: 0, lineY: 0 });
  },
  setCharSpacing: (state, [spacing]) => {
    state.charSpacing = numberOf(spacing);
  },
  setWordSpacing: (state, [spacing]) => {
    state.wordSpacing = numberOf(spacing);
  },
  setHScale: (state, [scale]) => {
    state.hScale = numberOf(scale) / 100;
  },
  setLeading: (state, [leading]) => {
    state.leading = -numberOf(leading);
  },
  setTextRise: (state, [rise]) => {
    state.rise = numberOf(rise);
  },
  setTextRenderingMode: (state, [mode]) => {
    state.renderMode = numberOf(mode);
  },
  setFillRGBColor: (state, [color]) => {
    state.fill = typeof color === 'string' ? color.toLowerCase() : '';
  },
  setFont: (state, [name, size], fontOf) => {
    setFont(state, typeof name === 'string' ? fontOf(name) : null, size);
  },
  setGState: (state, [entries], fontOf) => setGState(state, entries, fontOf),
  moveText: (state, [x, y]) => moveText(state, x, y),
  setLeadingMoveText: (state, [x, y]) => {
    state.leading = numberOf(y);
    moveText(state, x, y);
  },
  setTextMatrix: (state, [matrix]) => {
    const parsed = matrixOf(matrix);
    if (parsed === null) return;
    Object.assign(state, { textMatrix: parsed, x: 0, y: 0, lineX: 0, lineY: 0 });
  },
  nextLine: (state) => moveText(state, 0, state.leading),
};
