/**
 * Turning the changed lines of a plan into text operators.
 *
 * Each word is drawn in the dress the plan gave it. Glyphs of the document's
 * own fonts are shown by naming the face the page already has (`/F3`, say) —
 * no embedding, no second copy — with the codes the plan kept or the font's own
 * character map handed back. Words that needed a built-in face name that face,
 * registered on the page once.
 *
 * What comes out is a list of runs, not bytes: place-text.ts decides whether
 * they go where the old words stood in the content stream or at its end.
 */

import { PDFName, type PDFFont } from 'pdf-lib';
import type { PageText } from './inspect-text';
import { apply, multiply, type Matrix } from './matrix';
import type { Plan, PlanRow } from './plan-edit';
import type { Segment, SetToken } from './set-tokens';
import { sameStyle, type Style } from './words';

/** One `TJ`: glyphs of one face, size and colour, from one pen position. */
export interface Run {
  /** The `/Fn` name on the page. */
  font: string;
  size: number;
  color: string;
  /** Baseline start in user space. */
  at: { x: number; y: number };
  /** Hex strings of codes, and gaps in points between them. */
  pieces: (string | number)[];
  glyphs: number;
  text: string;
}

export interface Drawing {
  runs: Run[];
  /** Glyphs drawn, spaces included. */
  glyphs: number;
  /** What is drawn, in drawing order — the text the proof must read back. */
  text: string;
  /** Text direction in radians. */
  angle: number;
}

/** One segment at its pen position, with the space glyph that follows it, if any. */
interface Draw {
  segment: Segment;
  along: number;
  across: number;
  /** The page font's space code to show after it, or null. */
  spaceCode: number | null;
  spaceWidth: number;
  /** True when a word space follows (so a built-in word draws one too). */
  spaced: boolean;
}

function hexOf(codes: readonly number[], codeBytes: 1 | 2): string {
  return codes
    .map((code) =>
      code
        .toString(16)
        .toUpperCase()
        .padStart(codeBytes * 2, '0')
    )
    .join('');
}

/** Every segment of one row, in reading order, at the pen position the layout gave its word. */
function drawsOf(row: PlanRow, tokens: readonly SetToken[]): Draw[] {
  const draws: Draw[] = [];
  row.line.words.forEach((word, position) => {
    const token = tokens[word.index];
    const next = tokens[row.line.words[position + 1]?.index ?? -1];
    if (token === undefined) return;
    const spaced = next !== undefined && !next.glued;
    let along = word.along;
    token.segments.forEach((segment, index) => {
      const closes = index === token.segments.length - 1;
      const ownSpace = closes && spaced && segment.builtIn === null && segment.style.rise === 0;
      draws.push({
        segment,
        along,
        across: row.baseline + segment.style.rise,
        spaceCode: ownSpace ? token.spaceCode : null,
        spaceWidth: ownSpace && token.spaceCode !== null ? token.space : 0,
        spaced: closes && spaced,
      });
      along += segment.width;
    });
  });
  return draws;
}

class Brush {
  readonly runs: Run[] = [];
  private readonly builtIns = new Map<PDFFont, string>();
  private readonly toUser: Matrix;

  constructor(
    private readonly pageText: PageText,
    angle: number
  ) {
    this.toUser = [Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 0, 0];
  }

  private start(style: Style, font: string, draw: Draw): Run {
    const at = apply(this.toUser, { x: draw.along, y: draw.across });
    const run: Run = {
      font,
      size: style.size,
      color: style.color,
      at,
      pieces: [],
      glyphs: 0,
      text: '',
    };
    this.runs.push(run);
    return run;
  }

  /** The page's name for a built-in face, registered the first time it is needed. */
  private keyFor(font: PDFFont): string {
    const known = this.builtIns.get(font);
    if (known !== undefined) return known;
    const key = this.pageText.page.node.newFontDictionary(font.name, font.ref).decodeText();
    this.builtIns.set(font, key);
    return key;
  }

  builtIn(draw: Draw, font: PDFFont): void {
    const text = draw.segment.text + (draw.spaced ? ' ' : '');
    const run = this.start(draw.segment.style, this.keyFor(font), draw);
    run.pieces.push(font.encodeText(text).asString().replace(/[<>]/g, ''));
    run.glyphs = [...text].length;
    run.text = text;
  }

  /** Consecutive draws in one page font and style become a single `TJ`. */
  documentFont(draws: readonly Draw[]): void {
    const [first] = draws;
    if (first === undefined) return;
    const { style } = first.segment;
    const codeBytes = this.pageText.codecs.get(style.fontName)?.codeBytes ?? 1;
    const run = this.start(style, style.fontName, first);
    draws.forEach((draw, index) => {
      const own = draw.segment.codes ?? [];
      const codes = draw.spaceCode === null ? own : [...own, draw.spaceCode];
      run.pieces.push(hexOf(codes, codeBytes));
      run.glyphs += codes.length;
      run.text += draw.segment.text + (draw.spaceCode === null ? '' : ' ');
      const next = draws[index + 1];
      if (next === undefined) return;
      const gap = next.along - (draw.along + draw.segment.width + draw.spaceWidth);
      if (Math.abs(gap) > 0.001) run.pieces.push(gap);
    });
  }

  row(row: PlanRow, tokens: readonly SetToken[]): void {
    let pending: Draw[] = [];
    const flush = (): void => {
      this.documentFont(pending);
      pending = [];
    };
    for (const draw of drawsOf(row, tokens)) {
      const previous = pending.at(-1);
      if (previous !== undefined && !sameStyle(previous.segment.style, draw.segment.style)) flush();
      if (draw.segment.builtIn === null) {
        pending.push(draw);
        continue;
      }
      flush();
      this.builtIn(draw, draw.segment.builtIn);
    }
    flush();
  }
}

/** The runs that draw every line of the plan that changed; kept lines are not drawn. */
export function drawPlan(pageText: PageText, plan: Plan): Drawing {
  const brush = new Brush(pageText, plan.found.angle);
  for (const row of plan.rows) if (!row.kept) brush.row(row, plan.tokens);
  return {
    runs: brush.runs,
    glyphs: brush.runs.reduce((total, run) => total + run.glyphs, 0),
    text: brush.runs.map((run) => run.text).join(''),
    angle: plan.found.angle,
  };
}

function number(value: number): string {
  return Number(value.toFixed(4)).toString();
}

function channels(hex: string): string {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
    .map((channel) => number(channel / 255))
    .join(' ');
}

/**
 * The operators for the runs, as content-stream text. `toText` takes user
 * space to the space the operators will run in (identity at the end of the
 * page; the inverse of the transform in force anywhere else).
 */
export function operatorsFor(drawing: Drawing, toText: Matrix, withColor: boolean): string {
  const cos = Math.cos(drawing.angle);
  const sin = Math.sin(drawing.angle);
  return drawing.runs
    .map((run) => {
      const matrix = multiply([cos, sin, -sin, cos, run.at.x, run.at.y], toText);
      const pieces = run.pieces.map((piece) =>
        // A negative TJ number moves the pen right: whatever the glyphs did not cover.
        typeof piece === 'string' ? `<${piece}>` : number((-piece * 1000) / run.size)
      );
      return [
        withColor ? `${channels(run.color)} rg` : '',
        `${PDFName.of(run.font).toString()} ${number(run.size)} Tf`,
        `${matrix.map(number).join(' ')} Tm`,
        `[${pieces.join(' ')}] TJ`,
      ]
        .filter((line) => line !== '')
        .join('\n');
    })
    .join('\n');
}
