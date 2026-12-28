/**
 * The tab after a paragraph's number. "1." and its text are set a tab apart,
 * and some templates' tab is narrower than the gap that marks a column
 * (lines.ts' COLUMN_GAP): joined with a space, the first line came out two
 * ems short, the next line's first word fitted on the end of it, and Word
 * re-wrapped the paragraph a line short — every line below it a line high.
 */

import type { LayoutTextRun } from '@shared/types';
import type { Cell, Line } from './model';

/**
 * "1.", "12)", "(a)", "iv." or a bullet, alone at the head of a line. Not
 * "IV." or "A.": those number headings, which are centred and keep their
 * space.
 */
const MARKER = /^(?:\(?(?:\d{1,3}|[a-z]|[ivxlcdm]{2,6})[.)]|[•·▪◦])$/;
/** A gap this wide (× size) after a marker is a tab: no word space is an em wide. */
const MARKER_TAB = 1;

/**
 * Whether `run` starts a tab away from a list marker that is all the line
 * holds so far. On a line with a row of leader dots — a table of contents'
 * entry — a heading's number counts too ("II." and "A."): the entry is set
 * with tab stops in any case, and joined to its title with a space it lost
 * the column its title stood in.
 */
export function tabbedAfterMarker(
  cells: readonly Cell[],
  run: LayoutTextRun,
  right: number,
  led = false
): boolean {
  const [only, ...rest] = cells;
  if (only === undefined || rest.length > 0) return false;
  const text = cellText(only);
  const marker = MARKER.test(text) || (led && HEADING_MARKER.test(text));
  return marker && run.x - right > MARKER_TAB * Math.max(run.sizePt, 1);
}

/** A heading's number: "IV." or "B." alone at the head of a line. */
const HEADING_MARKER = /^(?:[IVXLCDM]{1,6}|[A-Z])\.$/;
/** Letters at least this wide on average (× size) are a typewriter face's. */
const MONOSPACE_EM = 0.56;
/** An en space: half an em in every text face, and never collapsed or stretched like a word space. */
const EN_SPACE = '\u2002';

/**
 * The room after a heading's number, as en spaces. "II." and its title sit a
 * tab apart; a heading is centred, and a tab in a centred line lands on
 * Word's default stops, so the tab is not rebuilt. Joined with one space the
 * heading came out two ems narrower than the page's, visibly closed up. En
 * spaces keep the room (to a quarter em) and keep the heading centred and
 * one paragraph.
 */
export function headingGap(cells: readonly Cell[], run: LayoutTextRun, right: number): string {
  const [only, ...rest] = cells;
  if (only === undefined || rest.length > 0 || !HEADING_MARKER.test(cellText(only))) return '';
  const size = Math.max(run.sizePt, 1);
  // A transcript's "Q." and "A." are typewriter letters, each 0.6 em wide, and
  // their lines are set letter for letter: nothing is added to those.
  if ((only.right - only.x) / cellText(only).length > MONOSPACE_EM * size) return '';
  const ems = (run.x - right) / size;
  // The join adds a word space (a quarter em); the rest of the room is en
  // spaces, rounded DOWN: a heading a hair wider than its line wraps.
  const count = ems <= MARKER_TAB ? 0 : Math.floor((ems - 0.25) / 0.5);
  return EN_SPACE.repeat(Math.min(count, 12));
}

function cellText(cell: Cell): string {
  return cell.runs
    .map((part) => part.text)
    .join('')
    .trim();
}

/** A line that is a list marker, a tab, and text: "1." then the paragraph's first line. */
export function opensWithMarker(line: Line | undefined): boolean {
  const [marker, text, ...more] = line?.cells ?? [];
  if (marker === undefined || text === undefined || more.length > 0) return false;
  return text.leader === undefined && MARKER.test(cellText(marker));
}

/**
 * A numbered paragraph: the marker and a tab open the first line and every
 * line after it is plain text. It FLOWS — marker, tab, then the lines joined —
 * the way it was typed, so Word wraps it (and justifies it) like any other
 * paragraph and a sentence typed into it reflows. Lines held apart with line
 * breaks, the way columns are, neither justify nor reflow.
 */
export function flowsFromMarker(lines: readonly Line[]): boolean {
  return opensWithMarker(lines[0]) && lines.slice(1).every((line) => line.cells.length === 1);
}
