/**
 * How much of a page its pictures cover – what tells a scan under a typed
 * header from a page that is simply short. A caption page or a proof of
 * service has few words and no picture; a scan is a picture of the page.
 */

import type { PdfRect } from '@shared/types';
import { matrixOf, multiply, transformedBox } from '../layout/op-walk';
import type { Matrix, OpList, OpsTable } from '../layout/op-walk';
import type { GlyphSourcePage } from './read-page-text';

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
/** Every picture is drawn in this square, stretched by the transform in force. */
const UNIT: PdfRect = { x: 0, y: 0, width: 1, height: 1 };

const PICTURES = ['paintImageXObject', 'paintInlineImageXObject', 'paintImageMaskXObject'];
/**
 * One operator for many small pictures, which is how pdfjs hands over a page
 * whose letters are each a bitmap. Such a page is a picture of its words, so it
 * counts as covered without adding the pieces up.
 */
const PICTURE_GROUPS = [
  'paintImageXObjectRepeat',
  'paintInlineImageXObjectGroup',
  'paintImageMaskXObjectGroup',
  'paintImageMaskXObjectRepeat',
];

function codes(ops: OpsTable, names: readonly string[]): Set<number | undefined> {
  return new Set(names.map((name) => ops[name]).filter((code) => code !== undefined));
}

/** Area of `box` that lies on the page. */
function areaOn(view: readonly number[], box: PdfRect): number {
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = view;
  const width = Math.min(box.x + box.width, x1) - Math.max(box.x, x0);
  const height = Math.min(box.y + box.height, y1) - Math.max(box.y, y0);
  return Math.max(0, width) * Math.max(0, height);
}

interface Drawn {
  /** Points covered, pieces of one scan added up. */
  covered: number;
  grouped: boolean;
}

function drawnBy(list: OpList, ops: OpsTable, view: readonly number[]): Drawn {
  const pictures = codes(ops, PICTURES);
  const groups = codes(ops, PICTURE_GROUPS);
  const saves = codes(ops, ['save', 'paintFormXObjectBegin']);
  const restores = codes(ops, ['restore', 'paintFormXObjectEnd']);
  const stack: Matrix[] = [];
  let ctm = IDENTITY;
  let covered = 0;
  for (const [index, fn] of list.fnArray.entries()) {
    if (pictures.has(fn)) covered += areaOn(view, transformedBox(ctm, UNIT));
    if (saves.has(fn)) stack.push(ctm);
    if (restores.has(fn)) ctm = stack.pop() ?? IDENTITY;
    ctm = moved(ctm, fn, list.argsArray[index], ops);
  }
  return { covered, grouped: list.fnArray.some((fn) => groups.has(fn)) };
}

/** From 0 (no picture) to 1 (covered). */
export function pictureShareOf(list: OpList, ops: OpsTable, view: readonly number[]): number {
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = view;
  const page = (x1 - x0) * (y1 - y0);
  const { covered, grouped } = drawnBy(list, ops, view);
  if (grouped) return 1;
  return page > 0 ? Math.min(1, covered / page) : 0;
}

/** The transform after one operator: `cm` carries its own, a reusable graphic brings one along. */
function moved(ctm: Matrix, fn: number, args: unknown, ops: OpsTable): Matrix {
  const isForm = fn === ops['paintFormXObjectBegin'];
  if (!isForm && fn !== ops['transform']) return ctm;
  const own = matrixOf(isForm ? (args as readonly unknown[] | null)?.[0] : args);
  return own === null ? ctm : multiply(own, ctm);
}

export async function readPictureShare(page: GlyphSourcePage, ops: OpsTable): Promise<number> {
  // pdfjs' AnnotationMode.DISABLE: a stamp or a note is not the page.
  const list = await page.getOperatorList({ annotationMode: 0 });
  return pictureShareOf(list as OpList, ops, page.view ?? [0, 0, 612, 792]);
}
