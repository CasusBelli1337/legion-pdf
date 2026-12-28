/**
 * Shapes for the lane that removes things for good: what redaction carried
 * across or took out besides the pages, where a redacted term can still be
 * read, the report an attorney keeps for the file, and what "Remove hidden
 * information" found and did.
 * Types only — re-exported type-only from @shared/types.
 */

import type { PdfRect } from './types';
import type { RedactVerifyResult } from './options-pipeline';

/**
 * Which annotations a page raster includes. A sticky-note icon is not page
 * content, so a raster that becomes permanent (redaction, image export) or
 * feeds text recognition must be able to leave it out.
 *   all       every annotation with an appearance, as the screen shows it
 *   no-notes  everything but sticky notes and their pop-up windows
 *   none      the page alone: no annotation, form field or markup
 */
export type RasterAnnotations = 'all' | 'no-notes' | 'none';

/** Every place outside the page's own text where a word can be stored. */
export type TextCarrierKind =
  | 'comment'
  | 'link'
  | 'form-field'
  | 'bookmark'
  | 'document-info'
  | 'xmp-metadata'
  | 'attachment'
  | 'named-destination'
  | 'page-label'
  | 'tags'
  | 'layer'
  | 'javascript'
  | 'other';

/** One place a term can still be read, outside the page text. */
export interface TextCarrierHit {
  kind: TextCarrierKind;
  /** The term, as the attorney marked it. */
  term: string;
  /** 1-based page, when the carrier sits on one. */
  page?: number;
  /** Plain English: "comment on page 9". */
  where: string;
  /**
   * The separate things behind this hit, one mark each: two comments on page 9
   * share a `where` but are two comments, and one comment quoting two terms is
   * one. Absent where the file keeps its words in one block (tags, layers).
   */
  items?: string[];
  /**
   * True when the carrier could not be searched at all (a compressed or binary
   * attached file): the term MAY be inside. `term` is empty then.
   */
  unsearchable?: boolean;
}

/** An annotation redaction took out, and why. */
export interface RemovedAnnotation {
  kind: TextCarrierKind;
  page: number;
  /** Quoted a redacted term, sat on a rebuilt page, or could not be searched. */
  reason: 'quotes-term' | 'on-redacted-page' | 'could-not-search';
}

/** What happened to everything besides the page pixels. */
export interface RedactCarryOver {
  annotationsRemoved: RemovedAnnotation[];
  /** Document properties copied to the redacted file. */
  infoKept: string[];
  /** Document properties dropped because they quoted a redacted term. */
  infoDropped: string[];
  /** File-level items the redacted file does not carry at all ("XMP metadata"). */
  notCarried: string[];
}

export interface RedactReportRequest {
  /** The REDACTED document the report describes. */
  docId: string;
  sourceFileName: string;
  /** The verified receipt, exactly as `redact:apply` returned it. */
  receipt: RedactVerifyResult;
  /**
   * List the redacted terms by name. Off by default: a list of the names that
   * were redacted is itself a sensitive document.
   */
  includeTerms: boolean;
}

/**
 * One line of the "Remove hidden information" checklist. Properties and
 * metadata, unused fonts and search indexes are always removed and are not
 * choices; everything else found is listed with a count.
 */
export type HiddenCategory =
  | 'comments'
  | 'attachments'
  | 'scripts'
  | 'hidden-layers'
  /** Layers off on screen that print, export or show in another reader: a reader sees them. */
  | 'print-layers'
  /** Layers shown on screen that are set not to print. */
  | 'screen-layers'
  | 'hidden-text'
  | 'outside-page'
  | 'ocr-text'
  | 'bookmarks'
  | 'alt-text'
  | 'link-addresses'
  | 'unused-destinations'
  | 'page-labels'
  | 'hidden-fields'
  | 'page-templates';

export interface HiddenFinding {
  category: HiddenCategory;
  /** How many were found (items, layers, text runs – whatever the label counts). */
  count: number;
  /** 1-based pages it sits on; empty for file-level items. */
  pages: number[];
  /** Ticked when the checklist opens. */
  defaultOn: boolean;
  /** Plain-English explanation shown under the line, when one is needed. */
  note?: string;
}

/** Pages a check could not be sure about, and why, said rather than skipped. */
export interface UncheckedPages {
  pages: number[];
  reason: string;
}

/**
 * One passage (a line or a block of text) a check could not be sure about:
 * where it is, so "Show me" can jump to the page and outline the spot.
 */
export interface UncheckedPassage {
  /** 1-based. */
  page: number;
  /** PDF user space of that page. */
  box: PdfRect;
  reason: string;
  /**
   * Which kind of doubt it is, for the wording and for what can be done about
   * it: 'in-form' text cannot be taken out from the page, only redacted.
   */
  kind: string;
}

/** What "Remove hidden information" found, counted first. Changes nothing. */
export interface HiddenInfoSummary {
  /** Comments and markup: notes, highlights, typed text boxes, stamps, drawings. */
  comments: number;
  /** Embedded files, in the attachment list or pinned to a page. */
  attachments: number;
  /** Every category found, in checklist order. Categories not present are absent. */
  findings: HiddenFinding[];
  couldNotCheck: UncheckedPages[];
  /** The doubts that have a place on a page, passage by passage. */
  passages: UncheckedPassage[];
}
