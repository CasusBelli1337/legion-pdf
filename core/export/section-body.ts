/**
 * One section's body as Word paragraphs: each page's settled paragraphs in
 * order, a page break only where Word would not turn the page there by
 * itself (page-flow.ts), an empty line wherever Word would drop the space
 * above a paragraph.
 */

import { Paragraph as DocxParagraph } from 'docx';
import type { Table } from 'docx';
import type { LayoutFont, PageLayout } from '@shared/types';
import { takeFootnotes } from './docx-footnotes';
import type { FootnoteBook } from './docx-footnotes';
import { docxImageParagraph } from './docx-image';
import { PAGE_FIELD, docxTextParagraph } from './docx-paragraph';
import { docxTable } from './docx-table';
import type { BodyFrame, Paragraph, TextParagraph } from './model';
import { fitToBody } from './page-fit';
import { flowPlan } from './page-flow';
import type { BodyEdges, BreakReason, FlowPage } from './page-flow';
import { hasTabColumns, settlePage } from './page-paragraphs';
import type { PageBuild } from './page-paragraphs';

export const COLUMNS_NOTE =
  'Columns of text with no rules around them were set with tab stops, the way a typist sets them.';

type Fonts = Readonly<Record<string, LayoutFont>>;

/** What a section's body adds to the document being assembled. */
export interface BodySink {
  paragraphCount: number;
  samples: string[];
  notes: Set<string>;
  footnotes: FootnoteBook;
  /** Page turns inside sections, and why some of them kept a page break. */
  turns: number;
  breaksKept: Map<BreakReason, number>;
}

export interface SectionPage {
  build: PageBuild;
  layout: PageLayout;
}

export interface BodySetting {
  fonts: Fonts;
  frame: BodyFrame;
}

/** The plain prefix of a text: letters, digits, simple punctuation, before any field. */
function plainPrefix(text: string): string {
  const beforeField = text.split(PAGE_FIELD)[0] ?? '';
  return beforeField.match(/^[A-Za-z0-9 .,;:()-]+/)?.[0]?.trim() ?? '';
}

/** Text the verification will look for: the first run of a paragraph, plain. */
function sampleOf(paragraph: Paragraph): string | null {
  if (paragraph.kind !== 'text') return null;
  const plain = plainPrefix(paragraph.lines[0]?.cells[0]?.runs[0]?.text ?? '');
  return plain.length >= 3 ? plain.slice(0, 40) : null;
}

function docxParagraphOf(
  paragraph: Paragraph,
  fonts: Fonts,
  pageBreakBefore: boolean
): DocxParagraph | Table {
  if (paragraph.kind === 'image') return docxImageParagraph(paragraph, { pageBreakBefore });
  if (paragraph.kind === 'table') return docxTable(paragraph, fonts, { pageBreakBefore });
  return docxTextParagraph(paragraph, fonts, { pageBreakBefore });
}

/** An empty line exactly as tall as the gap a paragraph could not carry itself. */
function spacerFor(paragraph: Paragraph): TextParagraph {
  const spacer: TextParagraph = {
    kind: 'text',
    lines: [],
    alignment: 'left',
    leadingPt: paragraph.spaceBeforePt,
    indentLeftPt: 0,
    indentRightPt: 0,
    firstLinePt: 0,
    spaceBeforePt: 0,
    tabStops: [],
    top: paragraph.top,
    spacer: true,
    ...(paragraph.columnBreakBefore === true ? { columnBreakBefore: true } : {}),
  };
  paragraph.spaceBeforePt = 0;
  delete paragraph.columnBreakBefore;
  return spacer;
}

/**
 * Word drops "space before" from the first paragraph after a page break (it
 * honours it at the top of a document and of a section — measured 2026-09-15),
 * and a table cannot carry space above it at all. Both open with an empty
 * line exactly that tall instead; the spacer carries the page break. A page
 * that runs on from the one before (page-flow.ts) loses that space the same
 * way, at a page turn of Word's own, and opens with the same empty line.
 */
function withSpacers(paragraphs: Paragraph[], opensPage: boolean, flows = false): Paragraph[] {
  return paragraphs.flatMap((paragraph, index) => {
    const needs = (index === 0 && opensPage) || paragraph.kind === 'table';
    if (!needs || paragraph.spaceBeforePt <= 0) return [paragraph];
    const spacer = spacerFor(paragraph);
    // With no page break to carry it, the spacer goes to the next page only
    // if it may not be parted from the line it stands over.
    if (index === 0 && flows) spacer.keepNext = true;
    return [spacer, paragraph];
  });
}

/** One page settled, with whether the next page may flow from it. */
function settledPage(page: SectionPage, body: BodyEdges, fonts: Fonts, sink: BodySink): FlowPage {
  page.build.notes.forEach((note) => sink.notes.add(note));
  const notesBefore = sink.footnotes.notes.size;
  takeFootnotes(sink.footnotes, page, fonts, body.bottom);
  // Pleading paper only, and typed text only: off the 28-line grid a page's
  // height is not exact enough to trust Word to turn it where the PDF did, and
  // a scan's recognised lines are each their own paragraph, with nothing to reflow.
  const typed = page.build.pleading?.grid === true && !page.layout.runs.some((run) => run.hidden);
  const plain =
    typed && page.build.columns.length === 1 && sink.footnotes.notes.size === notesBefore;
  const paragraphs = settlePage(page.build, body.top);
  // One column only: two columns' heights are side by side, not one on top of the other.
  const fitted = page.build.columns.length === 1 && fitToBody(paragraphs, body.top - body.bottom);
  const pitch = page.build.pleading?.pitchPt;
  const gridPitch = pitch !== undefined && setOnGrid(paragraphs, pitch) ? { gridPitch: pitch } : {};
  // A page squeezed to fit keeps its break: its height is an estimate, not the grid's.
  return { paragraphs, plain: plain && !fitted, ...gridPitch };
}

/**
 * Whether the page's text is set on the pitch of its numbered lines: most of
 * the lines of its paragraphs of several lines are. A page of single lines
 * only (a caption page) says nothing against it.
 */
function setOnGrid(paragraphs: readonly Paragraph[], pitch: number): boolean {
  let on = 0;
  let off = 0;
  for (const paragraph of paragraphs) {
    if (paragraph.kind !== 'text' || paragraph.lines.length < 2) continue;
    if (Math.abs(paragraph.leadingPt - pitch) <= 0.02 * pitch) on += paragraph.lines.length;
    else off += paragraph.lines.length;
  }
  return on >= off;
}

/**
 * One section's body: each page's paragraphs, a page break before a page only
 * where the page before it does not run on into it.
 */
export function sectionChildren(
  pages: readonly SectionPage[],
  body: BodyEdges,
  setting: BodySetting,
  sink: BodySink
): (DocxParagraph | Table)[] {
  const settled = pages.map((page) => settledPage(page, body, setting.fonts, sink));
  const plan = flowPlan(settled, body, setting.frame, setting.fonts);
  const children: (DocxParagraph | Table)[] = [];
  plan.pages.forEach((own, index) => {
    const reason = plan.breaks[index] ?? null;
    const breaks = reason !== null;
    if (index > 0) sink.turns += 1;
    if (reason !== null) sink.breaksKept.set(reason, (sink.breaksKept.get(reason) ?? 0) + 1);
    const spaced = withSpacers(own, index > 0, !breaks);
    if (hasTabColumns(spaced)) sink.notes.add(COLUMNS_NOTE);
    // An empty page still turns the paper: one empty paragraph carries the break.
    // (A page whose only paragraph was joined onto the page before is not empty.)
    const blank = settled[index]?.paragraphs.length === 0;
    const paragraphs = spaced.length === 0 && blank ? [null] : spaced;
    paragraphs.forEach((paragraph, position) => {
      const pageBreakBefore = breaks && position === 0;
      if (paragraph === null) children.push(new DocxParagraph({ pageBreakBefore }));
      else children.push(docxParagraphOf(paragraph, setting.fonts, pageBreakBefore));
      const sample = paragraph === null ? null : sampleOf(paragraph);
      if (sample !== null) sink.samples.push(sample);
    });
    sink.paragraphCount += paragraphs.length;
  });
  return children;
}
