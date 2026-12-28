/**
 * Pages that flow into each other, the way a pleading typed in Word does.
 *
 * Every page used to open with a page break, so page 4 of the PDF was page 4
 * of the Word file — and one sentence typed into a full page sent its last
 * lines to a new page of their own, which the next page's break then left
 * nearly empty. A Word-native brief has no such breaks: its pages are full
 * because the text ran on, and an edit reflows through all of them.
 *
 * So the break is dropped wherever Word will turn the page at the same place
 * by itself: the page before is FULL (what room is left under its last line
 * is less than the next page's first line needs), the next page starts at the
 * top of the body, and nothing at the page's foot (a footnote area) makes
 * Word's arithmetic differ from the page's. Where the page cut a paragraph in
 * two, the halves are joined, so it is one paragraph again. A page that ends
 * short — a caption page before a section, a signature page, the page before
 * an exhibit — keeps its break, and the receipt says how many do.
 */

import { rejoined, startsBlock } from './paragraphs';
import { isBehindPage, pinOf } from './images';
import { BASELINE_SHARE } from './model';
import type { BodyFrame, Line, Paragraph, TextParagraph } from './model';
import { boxOf } from './page-boxes';
import { firstWordWidth } from './wrap-ceiling';
import type { LayoutFont } from '@shared/types';

type Fonts = Readonly<Record<string, LayoutFont>>;

/** One page of a section, settled, with what decides whether the next may flow from it. */
export interface FlowPage {
  paragraphs: Paragraph[];
  /** One column, and no footnote area at its foot. */
  plain: boolean;
  /** The pitch of the page's numbered lines, when it is pleading paper and its text is set on them. */
  gridPitch?: number;
}

/** Where Word's body begins and ends, PDF y. */
export interface BodyEdges {
  top: number;
  bottom: number;
}

/**
 * A first paragraph this far, points, under the top of the body still "starts
 * at the top": Word sets it AT the top after a page turn of its own, so the
 * page comes out that much high, and half a point is already a number off
 * its line.
 */
const AT_TOP = 0.15;
/** Content may overrun the body by this much, points, and still be taken to fit (twip rounding). */
const FITS = 0.1;
/** The room left under a full page is short of the next line by at least this, points. */
const SHORT_BY = 0.5;

/**
 * How much room a line box of this height must find to be set on the page.
 * Not its whole height: Word sets a line whose TEXT fits, its baseline four
 * fifths of the way down the box, and lets the box's last fifth hang over
 * the bottom margin (a page with 22 pt left took a 24 pt line the PDF had
 * turned the page for). Room between the baseline and the whole box is
 * neither "full" nor "short", and the break is kept.
 */
function needOf(lineHeight: number): number {
  return BASELINE_SHARE * lineHeight - SHORT_BY;
}

function heightOf(paragraph: Paragraph): number {
  if (paragraph.kind === 'image' && (isBehindPage(paragraph) || pinOf(paragraph) !== null)) {
    return 0.05; // a one-twip carrier for a picture pinned to the page
  }
  const box = boxOf(paragraph);
  return paragraph.spaceBeforePt + Math.max(0, box.top - box.bottom);
}

/** What the page's paragraphs take of the body's height, the way Word stacks them. */
export function contentHeight(paragraphs: readonly Paragraph[]): number {
  return paragraphs.reduce((sum, paragraph) => sum + heightOf(paragraph), 0);
}

/** The next page's first paragraph, when it opens with a line of text or a blank numbered line. */
function opener(paragraphs: readonly Paragraph[]): TextParagraph | null {
  const first = paragraphs[0];
  return first?.kind === 'text' ? first : null;
}

/**
 * The page's opening line is set on the pitch of the numbered lines. Text on
 * its own pitch beside numbers that follow another (a brief typed double
 * spaced over 22.75 pt numbers) is not on the grid, its pages do not hold a
 * whole number of its lines, and where they turn cannot be trusted to Word.
 */
function onGrid(lower: TextParagraph, page: FlowPage, next: FlowPage): boolean {
  const pitch = next.gridPitch;
  if (pitch === undefined || page.gridPitch === undefined) return false;
  return Math.abs(lower.leadingPt - pitch) <= 0.02 * pitch;
}

/** Why a page keeps the break before it. */
export type BreakReason = 'not plain' | 'opens with a table or picture' | 'ends short' | 'overruns';

/**
 * How Word is made to turn the page where the PDF did without a page break:
 * by itself (the page is full), or because the source kept lines together
 * there and the same Word settings will again.
 */
export type Turn =
  { flows: true; how: 'full' | 'two lines' | 'with next' } | { flows: false; why: BreakReason };

/**
 * One line more would have fitted on `page`, and not two: the source's own
 * settings turned the page early. Widow and orphan control keeps two lines of
 * a paragraph together (it will not leave the first alone at the foot, nor
 * the last alone at the top), and "keep with next" keeps a heading off the
 * foot of a page. Each is told by what opens the next page.
 */
function keptTogether(
  next: FlowPage,
  lower: TextParagraph,
  cut: boolean,
  room: number
): Turn | null {
  const pitch = lower.leadingPt;
  const count = lower.lines.length;
  // A paragraph the page cut: Word moved a line over only to keep two together at the top.
  // A new one: its first line was not left alone at the foot.
  if (cut ? count === 2 : count >= 2) return room < pitch + needOf(pitch) ? TWO_LINES : null;
  return cut ? null : headed(next, lower, room);
}

/** A heading: it and the first line under it did not both fit. */
function headed(next: FlowPage, lower: TextParagraph, room: number): Turn | null {
  const after = next.paragraphs[1];
  if (lower.lines.length !== 1 || after?.kind !== 'text' || after.spaceBeforePt >= 1) return null;
  const fits = room >= lower.leadingPt + needOf(after.leadingPt);
  return fits ? null : { flows: true, how: 'with next' };
}

const TWO_LINES: Turn = { flows: true, how: 'two lines' };

/** The height the first line over the page turn needs: joined, it takes the upper half's pitch. */
function openingOf(upper: Paragraph | undefined, lower: TextParagraph, cut: boolean): number {
  return cut && upper?.kind === 'text'
    ? Math.min(lower.leadingPt, upper.leadingPt)
    : lower.leadingPt;
}

/** Whether, and how, Word turns the page between `page` and `next` where the PDF did. */
export function turnOf(page: FlowPage, next: FlowPage, body: BodyEdges, frame: BodyFrame): Turn {
  if (!page.plain || !next.plain || page.paragraphs.length === 0) return NOT_PLAIN;
  const lower = opener(next.paragraphs);
  if (lower === null) return { flows: false, why: 'opens with a table or picture' };
  return onGrid(lower, page, next) ? turnOnGrid(page, next, lower, body, frame) : NOT_PLAIN;
}

const NOT_PLAIN: Turn = { flows: false, why: 'not plain' };

function turnOnGrid(
  page: FlowPage,
  next: FlowPage,
  lower: TextParagraph,
  body: BodyEdges,
  frame: BodyFrame
): Turn {
  const room = body.top - body.bottom - contentHeight(page.paragraphs);
  if (room < -FITS) return { flows: false, why: 'overruns' };
  const upper = page.paragraphs.at(-1);
  const cut = isCutByPage(upper, lower, frame);
  const opening = openingOf(upper, lower, cut);
  if (room < needOf(opening)) return { flows: true, how: 'full' };
  // The line might or might not be set here: only a break is sure.
  if (room < opening) return { flows: false, why: 'ends short' };
  // A sliver of space opens the page: its spacer would sit at the foot of this one.
  const held = lower.spaceBeforePt <= AT_TOP ? keptTogether(next, lower, cut, room) : null;
  return held ?? { flows: false, why: 'ends short' };
}

function isFlowing(paragraph: Paragraph | undefined): paragraph is TextParagraph {
  return (
    paragraph?.kind === 'text' &&
    paragraph.lines.length > 0 &&
    paragraph.spacer !== true &&
    paragraph.unnumbered !== true &&
    (paragraph.alignment === 'left' || paragraph.alignment === 'justify')
  );
}

/** The left edge the paragraph's lines after its first start at, from the frame's left. */
function runningLeft(paragraph: TextParagraph): number {
  return paragraph.indentLeftPt;
}

/** The paragraph plainly began with an indented (or hanging) first line: the document marks its paragraphs. */
function opensIndented(upper: TextParagraph, lower: TextParagraph): boolean {
  if (upper.lines.length > 1) return Math.abs(upper.firstLinePt) > 2;
  return upper.indentLeftPt > runningLeft(lower) + 2;
}

const ENDS_SENTENCE = /[.?!:;]["”’)\]]*\s*$/;

function textOf(line: Line | undefined): string {
  return (line?.cells ?? []).map((cell) => cell.runs.map((run) => run.text).join('')).join(' ');
}

/** The upper paragraph's last line ran to the measure: the next word did not fit. */
function ranOn(last: Line, next: Line, frame: BodyFrame): boolean {
  return frame.textRight - last.right < firstWordWidth(next) + 0.25 * last.sizePt;
}

function sameSetting(upper: TextParagraph, lower: TextParagraph): boolean {
  const pitch = Math.abs(upper.leadingPt - lower.leadingPt) <= 0.01 * upper.leadingPt;
  const size = Math.abs((upper.lines.at(-1)?.sizePt ?? 0) - (lower.lines[0]?.sizePt ?? 0)) <= 0.5;
  const spacing = (upper.autoSpacing === undefined) === (lower.autoSpacing === undefined);
  return pitch && size && spacing;
}

/** The lower paragraph starts where the upper one's lines ran: no indent of its own, no marker, no columns. */
function continuesAt(upper: TextParagraph, lower: TextParagraph): boolean {
  if (lower.tabStops.length > 0 || lower.markerTab === true) return false;
  if (Math.abs(lower.firstLinePt) > 2 || lower.spaceBeforePt > AT_TOP) return false;
  const first = lower.lines[0];
  if (first === undefined || startsBlock(first)) return false;
  if (upper.lines.length > 1) return Math.abs(runningLeft(upper) - runningLeft(lower)) <= 2;
  return runningLeft(lower) <= upper.indentLeftPt + 2;
}

/**
 * Whether the page cut one paragraph into `upper` and `lower`. The page says
 * so when the upper half ran to the measure and the lower half starts flush,
 * with nothing of a new paragraph about it. In a document that does not
 * indent its paragraphs a full last line that ends a sentence may be the end
 * of the paragraph, and the halves are left apart.
 */
export function isCutByPage(
  upper: Paragraph | undefined,
  lower: Paragraph | undefined,
  frame: BodyFrame
): boolean {
  if (!isFlowing(upper) || !isFlowing(lower)) return false;
  if (upper.tabStops.length > 0 && upper.markerTab !== true) return false;
  if (!sameSetting(upper, lower) || !continuesAt(upper, lower)) return false;
  return runsOnInto(upper, lower, frame);
}

/** The upper half's last line ran to the measure, and does not read as the paragraph's end. */
function runsOnInto(upper: TextParagraph, lower: TextParagraph, frame: BodyFrame): boolean {
  const last = upper.lines.at(-1);
  const next = lower.lines[0];
  if (last === undefined || next === undefined || !ranOn(last, next, frame)) return false;
  return opensIndented(upper, lower) || !ENDS_SENTENCE.test(textOf(last));
}

export interface FlowPlan {
  /** Each page's paragraphs, the halves of cut paragraphs joined onto the page they began on. */
  pages: Paragraph[][];
  /** For each page, why it still opens with a page break, or null when it does not (the first never does). */
  breaks: (BreakReason | null)[];
}

/** The mark that a paragraph keeps two lines together, carried onto the paragraph it is joined to. */
function twoLines(lower: TextParagraph): { keepsTwoLines?: boolean } {
  return lower.keepsTwoLines === true ? { keepsTwoLines: true } : {};
}

/**
 * Joins the paragraph the page before `index` cut, if it cut one. Fullness
 * was judged on the settled pages and the join changes no height. A paragraph
 * that ran over three pages was joined onto an earlier page already, which is
 * why the upper half is looked for on the last page that still holds anything.
 */
function joinCut(out: Paragraph[][], index: number, frame: BodyFrame, fonts?: Fonts): void {
  const holder = out.slice(0, index).findLast((entry) => entry.length > 0);
  const upper = holder?.at(-1);
  const lower = out[index]?.[0];
  if (upper?.kind !== 'text' || lower?.kind !== 'text') return;
  if (!isCutByPage(upper, lower, frame)) return;
  holder?.splice(-1, 1, { ...rejoined(upper, lower, frame, fonts), ...twoLines(lower) });
  out[index]?.shift();
}

/** Marks the paragraph that opens `index` the way the source's own settings held it. */
function holdTogether(out: Paragraph[][], index: number, how: 'two lines' | 'with next'): void {
  const lower = out[index]?.[0];
  if (lower?.kind !== 'text') return;
  if (how === 'with next') lower.keepNext = true;
  else lower.keepsTwoLines = true;
}

/** A section's pages with the breaks Word does not need taken out and cut paragraphs joined. */
export function flowPlan(
  pages: readonly FlowPage[],
  body: BodyEdges,
  frame: BodyFrame,
  fonts?: Fonts
): FlowPlan {
  const out: Paragraph[][] = pages.map((page) => [...page.paragraphs]);
  const turns = pages.map((page, index) => {
    const before = pages[index - 1];
    return before === undefined ? null : turnOf(before, page, body, frame);
  });
  turns.forEach((turn, index) => {
    if (turn === null || !turn.flows) return;
    if (turn.how !== 'full') holdTogether(out, index, turn.how);
    // A sliver of space opens the page: an empty line stands between the halves, and they stay two.
    if ((out[index]?.[0]?.spaceBeforePt ?? 0) <= AT_TOP && turn.how !== 'with next') {
      joinCut(out, index, frame, fonts);
    }
  });
  return {
    pages: out,
    breaks: turns.map((turn) => (turn === null || turn.flows ? null : turn.why)),
  };
}

/** In the receipt's words, why page turns kept their break. */
const REASONS: Record<BreakReason, string> = {
  'ends short':
    'the page before ends short of its last line (a caption page, a signature block, the page before an exhibit)',
  'not plain':
    'the page is a scan, is not set on numbered pleading lines, or has notes at its foot',
  'opens with a table or picture': 'the page opens with a table or a picture',
  overruns: 'the page holds a little more than Word gives it room for',
};

/** What the receipt says about how the pages run on, from the page turns that kept a break and why. */
export function flowNote(turns: number, kept: ReadonlyMap<BreakReason, number>): string {
  const count = [...kept.values()].reduce((sum, each) => sum + each, 0);
  const flows = 'Text flows from page to page, as in a document typed in Word';
  if (count === 0) return `${flows}: type or delete and the pages after it follow.`;
  const why = [...kept.keys()].map((reason) => REASONS[reason]).join('; ');
  if (count === turns) {
    return `Every page keeps a page break before it, as in the PDF, because ${why}. Text typed into a full page moves its last lines to a page of their own.`;
  }
  return `${flows}, except at ${count} of ${turns} page turns, which keep a page break because ${why}.`;
}

/**
 * A note about how the pages run on. It says how the file behaves, in all
 * three of its forms; nothing of the document is left out by a page break,
 * so the receipt lists it with what was kept.
 */
export function isFlowNote(note: string): boolean {
  return (
    note.startsWith('Text flows from page to page') ||
    note.startsWith('Every page keeps a page break')
  );
}
