// #seam:visible-frame
/**
 * The paper pdf.js 6.2.108 shows (Page.view, rotate and userUnit). A missing
 * box has a default, but guessing at an empty or disjoint one could leave
 * marked text readable. Keep all measurements in the page's own coordinates
 * until a caller asks for physical points.
 */
import { degrees, PDFDict, PDFNull, PDFArray, PDFName, PDFNumber, type PDFPage } from 'pdf-lib';
import type { PdfRect, PageSize } from '@shared/types';
import { displaySize, normalizeRotation } from './ocr/geometry';

export interface VisibleFrame {
  media: PdfRect;
  /** Only the part of the crop box on the paper. */
  crop: PdfRect;
  rotation: 0 | 90 | 180 | 270;
  /** Preserve equivalent turns such as -90 verbatim when rebuilding. */
  storedRotation: number;
  userUnit: number;
}

export class PageFrameError extends Error {
  override name = 'PageFrameError';
  /** `misspelled`: a box under a name pdf-lib does not know, which saving would lose. */
  constructor(
    page: PDFPage,
    readonly misspelled = false
  ) {
    const number = page.doc.getPages().findIndex((candidate) => candidate.ref === page.ref) + 1;
    super(`Page ${number} has no usable visible area, so nothing was changed.`);
  }
}

type Corners = [number, number, number, number];
const LETTER: Corners = [0, 0, 612, 792];

const frameKeys = new Set(['MediaBox', 'CropBox', 'Rotate', 'UserUnit', 'Parent']);

/**
 * `/Cr#6fpBox` is a legal spelling of `/CropBox` that pdf.js follows. pdf-lib
 * reads escapes written in capitals only and leaves these as they stand.
 */
function escapedKey(raw: string): boolean {
  return (
    raw.includes('#') &&
    frameKeys.has(
      raw.replace(/#([a-f\d]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    )
  );
}

/** `onLeaf`: the top of the page tree has no parent, and some writers say so with a null. */
function isAmbiguous(name: string, value: unknown, onLeaf: boolean): boolean {
  if (!frameKeys.has(name)) return false;
  if (value === PDFNull) return name !== 'Parent' || onLeaf;
  return name === 'Rotate' && !(value instanceof PDFNumber);
}

/**
 * Refuses what two readers could read differently: such a spelling, a null that
 * may or may not hide the parent's value, a turn that is not a number.
 */
function checkAncestors(page: PDFPage): void {
  const seen = new Set<PDFDict>();
  let node: unknown = page.node;
  while (node instanceof PDFDict) {
    if (seen.has(node)) throw new PageFrameError(page);
    seen.add(node);
    for (const [key, raw] of node.entries()) {
      const name = key.decodeText();
      if (escapedKey(name)) throw new PageFrameError(page, true);
      if (isAmbiguous(name, node.context.lookup(raw), seen.size === 1))
        throw new PageFrameError(page);
    }
    node = node.lookup(PDFName.Parent);
  }
}

function inherited(page: PDFPage, key: string) {
  return page.doc.context.lookup(page.node.getInheritableAttribute(PDFName.of(key)));
}

/** The four corners a box names, low ones first; null when it is not four numbers. */
function numbersAt(page: PDFPage, key: string): Corners | null {
  const array = inherited(page, key);
  if (!(array instanceof PDFArray) || array.size() !== 4) return null;
  const values = [0, 1, 2, 3].map((i) => array.lookup(i));
  if (!values.every((n) => n instanceof PDFNumber)) return null;
  const [x, y, u, v] = values.map((n) => n.asNumber()) as Corners;
  return [Math.min(x, u), Math.min(y, v), Math.max(x, u), Math.max(y, v)];
}

function corners(page: PDFPage, key: string, fallback: Corners): Corners {
  const named = numbersAt(page, key);
  if (named === null) return fallback;
  if (!named.every(Number.isFinite)) throw new PageFrameError(page);
  return named;
}

function rectangle(page: PDFPage, box: Corners): PdfRect {
  const rect = rectOf(box);
  if (rect === null) throw new PageFrameError(page);
  return rect;
}

/** pdf.js ignores malformed turns instead of snapping them to the nearest corner. */
export { normalizeRotation as pageRotation };

/** Only boxes and rotation inherit. UserUnit belongs to the leaf alone. */
function turnOf(page: PDFPage): Pick<VisibleFrame, 'storedRotation' | 'rotation' | 'userUnit'> {
  const turn = inherited(page, 'Rotate');
  const angle = turn instanceof PDFNumber ? turn.asNumber() : 0;
  const storedRotation = angle % 90 === 0 ? angle : 0;
  const unit = page.node.lookup(PDFName.of('UserUnit'));
  const userUnit = unit instanceof PDFNumber && unit.asNumber() > 0 ? unit.asNumber() : 1;
  return { storedRotation, rotation: normalizeRotation(storedRotation), userUnit };
}

function overlap(media: Corners, crop: Corners): Corners {
  return [
    Math.max(media[0], crop[0]),
    Math.max(media[1], crop[1]),
    Math.min(media[2], crop[2]),
    Math.min(media[3], crop[3]),
  ];
}

/**
 * For REDACTION, and nothing else: throws for a page two readers could show
 * differently. Everything else that places something on a page uses `shownFrame`.
 */
export function visibleFrame(page: PDFPage): VisibleFrame {
  checkAncestors(page);
  const media = corners(page, 'MediaBox', LETTER);
  const crop = corners(page, 'CropBox', media);
  return {
    media: rectangle(page, media),
    crop: rectangle(page, overlap(media, crop)),
    ...turnOf(page),
  };
}

function rectOf([x, y, right, top]: Corners): PdfRect | null {
  const width = right - x;
  const height = top - y;
  const isPaper = width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height);
  return isPaper ? { x, y, width, height } : null;
}

/**
 * The page as the viewer shows it, whatever its boxes say: pdf.js takes the whole
 * sheet when the crop box is empty or off it, and a Letter sheet when there is
 * none. An odd box is no reason to refuse a Bates number.
 */
export function shownFrame(page: PDFPage): VisibleFrame {
  const stored = numbersAt(page, 'MediaBox');
  const sheet = (stored === null ? null : rectOf(stored)) === null ? LETTER : (stored ?? LETTER);
  const media = rectOf(sheet) ?? { x: 0, y: 0, width: LETTER[2], height: LETTER[3] };
  const crop = numbersAt(page, 'CropBox');
  return {
    media,
    crop: (crop === null ? null : rectOf(overlap(sheet, crop))) ?? media,
    ...turnOf(page),
  };
}

/** True when part of the sheet is cropped out of view. */
export function hidesPart(page: PDFPage): boolean {
  const { media, crop } = shownFrame(page);
  return crop.width < media.width - 0.5 || crop.height < media.height - 0.5;
}

/** Physical size in points for a new upright sheet beside this page. */
export function visibleSize(page: PDFPage): PageSize {
  const { crop, rotation, userUnit } = shownFrame(page);
  const size = displaySize(rotation, crop);
  return { width: size.width * userUnit, height: size.height * userUnit };
}

/** A new sheet must not pick up its neighbour's inherited crop or turn. */
export function uprightSheet(page: PDFPage, size: PageSize): void {
  page.setCropBox(0, 0, size.width, size.height);
  page.setRotation(degrees(0));
}

/** Freeze the old tree's effective geometry before attaching to a different tree. */
export function pinFrame(page: PDFPage, frame: VisibleFrame): void {
  const { media, crop, storedRotation } = frame;
  page.setMediaBox(media.x, media.y, media.width, media.height);
  page.setCropBox(crop.x, crop.y, crop.width, crop.height);
  page.setRotation(degrees(storedRotation));
  if (frame.userUnit !== 1) page.node.set(PDFName.of('UserUnit'), PDFNumber.of(frame.userUnit));
}
