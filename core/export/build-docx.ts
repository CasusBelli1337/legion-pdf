/**
 * core/export's front door: page layouts in, a verified .docx out.
 *
 * Every page becomes flowing paragraphs in its own section's frame; pages
 * after the first in a section start with a page break, so page 4 of the PDF
 * is page 4 of the Word file. The document's default font is the face most of
 * the text is set in, so nothing that slips past a run style lands in Calibri.
 */

import { charactersLeftOutNote, cleanPages, readableDocx, symbolsLeftOutNote } from './clean-text';
import { checkLetters, missingTextNote } from './content-check';
import { withContentsNumbers } from './contents-numbers';
import { keepUniqueBandText } from './unique-bands';
import type { ISectionOptions } from 'docx';
import type { ExportReceipt, LayoutFont, PageLayout, ScanPictureMode } from '@shared/types';
import { withNamedFaces } from './nameless-faces';
import { overlaysNote, withOverlaysOut } from './overlay-stamps';
import { watermarkNote } from './watermark-note';
import { FOOTNOTES_NOTE, footnoteBook, footnoteNotes } from './docx-footnotes';
import { packDocx } from './docx-pack';
import { STAMP_NOTE, hasStamps } from './docx-section';
import { NUMBERED_LINES_NOTE, PLEADING_NOTE } from './pleading';
import { opensNumbering } from './first-page-foot';
import { numberingRuns, withFootNumbers } from './page-numbering';
import { pageParagraphs } from './page-paragraphs';
import { groupSections, sectionGeometry, withVerticalMargins } from './page-setup';
import {
  isPicturePagesNote,
  partsOf,
  picturePageSection,
  picturePagesNote,
  picturesToKeep,
} from './picture-pages';
import type { PagePicture } from './picture-pages';
import { pleadingPagesOf } from './pleading-pages';
import { recognizedPagesOf } from './recognized-pages';
import { scanAppendixSections } from './scan-appendix';
import { sectionBands } from './section-bands';
import { COLUMNS_NOTE, sectionChildren } from './section-body';
import type { BodySink } from './section-body';
import { flowNote, isFlowNote } from './page-flow';
import { verifyDocx } from './verify';

export interface DocxBuildOptions {
  title?: string;
  /** What becomes of a scanned page's picture; 'omit' when not given. */
  scanPictures?: ScanPictureMode;
  /** Each page drawn whole, by page number; picture pages (picture-pages.ts) use theirs. */
  pagePictures?: ReadonlyMap<number, PagePicture>;
}

export interface DocxBuild {
  bytes: Uint8Array;
  paragraphCount: number;
  pageCount: number;
  /** Plain English for the attorney about what could not be carried over. */
  notes: string[];
  /** The same, sorted into what was kept and what was left out. */
  receipt: ExportReceipt;
}

export { COLUMNS_NOTE };

type Fonts = Readonly<Record<string, LayoutFont>>;

interface Assembly extends BodySink {
  sections: ISectionOptions[];
}

/** Where Word ends the section's body, points above the paper's bottom edge (a negative margin is exact). */
function wordBottomOf(section: Pick<ISectionOptions, 'properties'>, fallback: number): number {
  const bottom = section.properties?.page?.margin?.bottom;
  return typeof bottom === 'number' ? Math.abs(bottom) / 20 : fallback;
}

/**
 * Pages on one paper share one frame, however their numbering runs: the body
 * is measured once over all of them, and each stretch of numbering
 * (page-numbering.ts) is a section of its own in that frame, with its own
 * head and foot.
 */
function assembleSections(
  sourcePages: PageLayout[],
  fonts: Fonts,
  assembly: Assembly,
  options: DocxBuildOptions
): void {
  const pages = pleadingPagesOf(sourcePages);
  const provisional = sectionGeometry(pages);
  const builds = pages.map((layout) =>
    pageParagraphs(layout, provisional, { scanPictures: options.scanPictures ?? 'omit' })
  );
  const geometry = withVerticalMargins(
    provisional,
    builds.filter((built) => built.columns.flat().length > 0).map((built) => built.box)
  );
  const topOfBody = geometry.size.height - geometry.margins.top;
  let done = 0;
  for (const run of numberingRuns(pages, opensNumbering)) {
    const own = run.flatMap((layout, index) => {
      const build = builds[done + index];
      return build === undefined ? [] : [{ build, layout }];
    });
    done += run.length;
    const bands = sectionBands(run, fonts, geometry);
    bands.notes.forEach((note) => assembly.notes.add(note));
    const body = { top: topOfBody, bottom: wordBottomOf(bands.section, geometry.margins.bottom) };
    assembly.sections.push({
      ...bands.section,
      children: sectionChildren(own, body, { fonts, frame: geometry.frame }, assembly),
    });
  }
}

interface Prepared {
  layouts: PageLayout[];
  /** Characters a Word file cannot hold, taken out. */
  removed: number;
  /** A clerk's entries typed over the pages, left out with the stamp. */
  overlays: number;
}

/** The pages made ready to be read: what Word cannot hold taken out, numbers and faces put right. */
function preparedPages(source: readonly PageLayout[]): Prepared {
  const clean = cleanPages(withContentsNumbers(source));
  const overlays = withOverlaysOut(clean.layouts);
  const layouts = recognizedPagesOf(
    withFootNumbers(keepUniqueBandText(withNamedFaces(overlays.layouts)))
  );
  return { layouts, removed: clean.removed, overlays: overlays.marked };
}

/**
 * The file proves itself (verify.ts), and the pages' text is looked for in it
 * (content-check.ts): what is not found is said in the receipt.
 */
async function proveBuilt(
  bytes: Uint8Array,
  assembly: Assembly,
  textPages: readonly PageLayout[]
): Promise<void> {
  await verifyDocx(bytes, {
    paragraphCount: assembly.paragraphCount,
    samples: assembly.samples.slice(0, 200),
    footnotes: assembly.footnotes.notes.size,
  });
  const unfound = missingTextNote(await checkLetters(textPages, bytes));
  if (unfound !== null) assembly.notes.add(unfound);
}

/** What the receipt says about the document as a whole, once every section is assembled. */
function closingNotes(
  assembly: Assembly,
  layouts: readonly PageLayout[],
  pictures: number[]
): void {
  if (pictures.length > 0) assembly.notes.add(picturePagesNote(pictures));
  if (hasStamps(layouts)) assembly.notes.add(STAMP_NOTE);
  const watermark = watermarkNote(layouts);
  if (watermark !== null) assembly.notes.add(watermark);
  if (assembly.turns > 0) assembly.notes.add(flowNote(assembly.turns, assembly.breaksKept));
  footnoteNotes(assembly.footnotes).forEach((note) => assembly.notes.add(note));
}

export async function buildDocx(
  source: readonly PageLayout[],
  options: DocxBuildOptions = {}
): Promise<DocxBuild> {
  if (source.length === 0) throw new Error('There are no pages to export.');
  const { layouts, removed, overlays } = preparedPages(source);
  const fonts: Fonts = Object.assign({}, ...layouts.map((layout) => layout.fonts));
  const assembly: Assembly = {
    sections: [],
    paragraphCount: 0,
    samples: [],
    notes: new Set(),
    footnotes: footnoteBook(),
    turns: 0,
    breaksKept: new Map(),
  };
  if (removed > 0) assembly.notes.add(symbolsLeftOutNote(removed));
  if (overlays > 0) assembly.notes.add(overlaysNote(overlays));
  const pictures = picturesToKeep(layouts, options.pagePictures);
  for (const part of partsOf(layouts, pictures)) {
    if (part.kind === 'picture') {
      assembly.sections.push(picturePageSection(part.layout, part.picture));
      assembly.paragraphCount += 1;
    } else {
      for (const pages of groupSections(part.layouts)) {
        assembleSections(pages, fonts, assembly, options);
      }
    }
  }
  const textPages = layouts.filter((layout) => !pictures.has(layout.page));
  assembly.sections.push(...scanAppendixSections(textPages, options.scanPictures ?? 'omit'));
  closingNotes(assembly, layouts, [...pictures.keys()]);
  const packed = await readableDocx(await packDocx(layouts, fonts, assembly, options.title));
  if (packed.removed > 0) assembly.notes.add(charactersLeftOutNote(packed.removed));
  const { bytes } = packed;
  await proveBuilt(bytes, assembly, textPages);
  const notes = [...assembly.notes];
  return {
    bytes,
    paragraphCount: assembly.paragraphCount,
    pageCount: layouts.length,
    notes,
    receipt: receiptOf(notes),
  };
}

/** Notes that say what the file KEPT; every other note says what it had to leave out. */
const KEPT_NOTES: ReadonlySet<string> = new Set([
  PLEADING_NOTE,
  NUMBERED_LINES_NOTE,
  COLUMNS_NOTE,
  FOOTNOTES_NOTE,
]);

function isKept(note: string): boolean {
  return KEPT_NOTES.has(note) || isPicturePagesNote(note) || isFlowNote(note);
}

function receiptOf(notes: readonly string[]): ExportReceipt {
  return {
    kept: notes.filter(isKept),
    dropped: notes.filter((note) => !isKept(note)),
  };
}
