/**
 * How wide Word sets text in the faces whose widths are public. Times New
 * Roman, Arial and Courier New were cut to the advance widths of Times,
 * Helvetica and Courier, weight for weight; pdf-lib carries those tables. One
 * door for everything that weighs a run against Word's own setting of it:
 * condensed lines (run-scale.ts), nameless fonts (nameless-faces.ts), and
 * whether a justified document squeezed its spaces (justify-mode.ts).
 */

import { StandardFontEmbedder } from 'pdf-lib';
import type { LayoutFont } from '@shared/types';
import { runStyleFor } from './styles';

type Embedder = ReturnType<typeof StandardFontEmbedder.for>;

/** Regular, bold, italic, bold italic — indexed by (bold ? 1 : 0) + (italic ? 2 : 0). */
type Faces = readonly [string, string, string, string];

const FAMILIES: readonly { test: RegExp; faces: Faces }[] = [
  { test: /times/i, faces: ['Times-Roman', 'Times-Bold', 'Times-Italic', 'Times-BoldItalic'] },
  {
    test: /arial|helvetica/i,
    faces: ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique'],
  },
  {
    test: /courier/i,
    faces: ['Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique'],
  },
];

/** The standard faces cut to the widths of Times New Roman, the face recognised text is set in. */
export const TIMES_FACES: Faces = FAMILIES[0]?.faces ?? ['', '', '', ''];

const embedders = new Map<string, Embedder>();

function embedderFor(face: string): Embedder {
  const known = embedders.get(face);
  if (known !== undefined) return known;
  const made = StandardFontEmbedder.for(face as Parameters<typeof StandardFontEmbedder.for>[0]);
  embedders.set(face, made);
  return made;
}

/** The standard face cut to the widths of the font's Word face, or null when there is none. */
export function standardFaceOf(font: LayoutFont): string | null {
  const style = runStyleFor(font);
  const family = FAMILIES.find((entry) => entry.test.test(style.wordFont));
  return family?.faces[(style.bold ? 1 : 0) + (style.italic ? 2 : 0)] ?? null;
}

/** The text's width in a standard face, points, or null for a character outside its encoding. */
export function widthInFace(face: string, text: string, sizePt: number): number | null {
  try {
    return embedderFor(face).widthOfTextAtSize(text, sizePt);
  } catch {
    return null; // no honest measure
  }
}
