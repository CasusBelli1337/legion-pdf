/**
 * Editing the text a page ALREADY carries (the text-edit lane): what the
 * renderer learns about the paragraph under a click, and what it sends back to
 * have that paragraph rewritten. Types only, re-exported type-only from
 * @shared/types.
 */

import type { TextFontChoice } from './options-marks';
import type { PdfPoint, PdfRect } from './types';

/** Where the attorney clicked, in PDF user space, and on which page. */
export interface TextEditProbe {
  page: number;
  at: PdfPoint;
}

export interface TextEditLine {
  text: string;
  /** Baseline start of the line's first glyph, in PDF user space. */
  origin: PdfPoint;
  /** Advance of the whole line along its baseline, in points. */
  width: number;
}

export interface TextEditFont {
  /** The file's own name for the face, subset prefix stripped; '' when unnamed. */
  documentFont: string;
  sizePt: number;
  /** Hex fill colour of the text, e.g. "#000000". */
  colorHex: string;
  bold: boolean;
  italic: boolean;
  /** The font descriptor's own word for the design, for a screen stand-in. */
  designFamily: 'serif' | 'sans-serif' | 'monospace';
  /**
   * True when the document's own font can set NEW text: its character map can
   * be run backwards, so an edit stays in the same face. False means an edit
   * is set in the closest built-in face and says so.
   */
  reusable: boolean;
}

export type TextAlignment = 'left' | 'center' | 'right' | 'justify';

/** The paragraph under a click: what it says, where it sits, how it is set. */
export interface TextEditBlock {
  page: number;
  /** Bounds of the paragraph in PDF user space. */
  rect: PdfRect;
  lines: TextEditLine[];
  /**
   * The paragraph as running text: its lines joined by spaces, because where a
   * line ends is the layout's business. What the editor is seeded with; a '\n'
   * in what comes back is a line break the attorney typed.
   */
  text: string;
  font: TextEditFont;
  /** Baseline-to-baseline distance in points; the size when there is one line. */
  leadingPt: number;
  alignment: TextAlignment;
  /**
   * The edges an edit of this paragraph is wrapped to, measured along the
   * baseline from the page origin: where a line may start and how far it may
   * run. Wider than `rect` for a heading or any single line, which may grow to
   * the edge of its column.
   */
  measure: { left: number; right: number };
  /** Direction the text runs, degrees counter-clockwise from left-to-right. */
  angle: number;
}

/** One editable paragraph, as the Edit tool outlines it before anything is clicked. */
export interface TextBlockOutline {
  /** Bounds of the paragraph in PDF user space. */
  rect: PdfRect;
  /** A point on the paragraph; `edit:inspect` at it opens exactly this paragraph. */
  anchor: PdfPoint;
  /** Direction the text runs, degrees counter-clockwise from left-to-right. */
  angle: number;
}

/** Every paragraph on one page that Edit text can open. */
export interface PageTextBlocks {
  page: number;
  blocks: TextBlockOutline[];
  /**
   * Why there is nothing to outline, when there is nothing: the page carries no
   * text at all, only the invisible text of a recognised scan, or only text
   * drawn inside a reusable graphic. 'unreadable' is the renderer's own word for
   * a page the engine could not read at all. 'none' whenever `blocks` is not empty.
   */
  uneditable: 'none' | 'blank' | 'scan' | 'graphic' | 'unreadable';
}

export interface ReplaceTextOptions {
  page: number;
  /** The block `edit:inspect` returned — it identifies the operators to rewrite. */
  block: TextEditBlock;
  /** The replacement paragraph. Empty deletes it. */
  text: string;
  /** Plan the edit and report `detail` without changing the document. */
  dryRun?: boolean;
}

export interface ReplaceTextDetail {
  /** Whether the new text went in the document's own font or a built-in one. */
  fontMode: 'document-font' | 'built-in-font';
  /** Characters the document's font cannot show; empty in document-font mode. */
  missingCharacters: string[];
  /** The face used in built-in-font mode. */
  builtInFont?: TextFontChoice;
  linesBefore: number;
  linesAfter: number;
  /** True when the new text needed more lines than the original paragraph had. */
  overflowed: boolean;
  glyphsRemoved: number;
  glyphsAdded: number;
  /** Plain-English remarks the attorney should see, e.g. a paragraph that grew a line. */
  notes: string[];
  /**
   * True when the new words were written where the old ones stood in the page's
   * content, so anything that reads text in stored order (search, copy, a screen
   * reader) meets the paragraph in reading order. False when they had to be
   * drawn at the end of the page. Absent on a dry run.
   */
  inReadingOrder?: boolean;
  /** Bookmarks and other copies of the old words outside the page's text; absent on a dry run. */
  copies?: WordCopies;
}

/* ── the old words outside the page's drawn text ──────────────────────── */

/**
 * Where else a document can say the words on a page: a bookmark's title, a
 * named destination's name, a link's tooltip (`/Contents`), a form field's
 * tooltip (`/TU`). Word writes its headings into bookmarks, so a heading that
 * was edited or covered can still be read in the Bookmarks pane.
 */
export type WordCopyKind = 'bookmark' | 'destination' | 'link' | 'field';

export interface WordCopy {
  kind: WordCopyKind;
  /** Which one: its dictionary's object reference ("12 0 R"), or a destination's name. */
  id: string;
  /** What it said (updated) or says (left). */
  text: string;
  /** What it says now (updated), or would say with the words changed or taken out (left). */
  proposed: string;
}

export interface WordCopies {
  /** Bookmarks that said exactly the old heading and were changed with it. */
  updated: WordCopy[];
  /** Copies still holding the old words: offered to the attorney, never changed silently. */
  left: WordCopy[];
}

export interface SetWordCopiesRequest {
  /** Each copy to change, with the text it must still say – a stale offer is refused. */
  changes: Array<Pick<WordCopy, 'kind' | 'id' | 'text' | 'proposed'>>;
  /**
   * The history step of the edit or cover these belong to. While that step is
   * still the latest, the change joins it, so one Undo takes back both.
   */
  joinMark?: number;
}

export interface SetWordCopiesDetail {
  changed: number;
  /** True when the change joined the step named by `joinMark`. */
  joined: boolean;
}
