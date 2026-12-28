/**
 * What the paint walk (scrub-text-walk.ts) reports about a page, and what the
 * verdicts (scrub-text-classify.ts) are judged from: every picture, shape and
 * reusable graphic in drawing order, and how each piece of text was inked.
 */

import type { PdfRect } from '@shared/types';
import type { Matrix } from '../edit/matrix';
import type { ScanResult } from '../edit/text-runs';
import type { ClipArea } from './scrub-text-clip';
import type { Faces } from './scrub-text-faces';
import type { Colour } from './scrub-text-ink';

/** At or below this, paint is fully transparent. */
export const INVISIBLE_ALPHA = 0.01;

/**
 * Whether paint hides what lies under its box. 'certain' is strict: a picture
 * or an upright filled rectangle, fully opaque, with no mask, blend, overprint
 * or layer, and a clip this code can follow. 'possible' is anything that may
 * hide but cannot be proved to. 'none' is paint that plainly lets what is
 * under it show (a see-through highlight, a thin outline).
 */
export type Cover = 'certain' | 'possible' | 'none';

export interface Paint {
  kind: 'image' | 'shape' | 'form';
  /** Its place in the page's drawing order, counted across reusable graphics too. */
  seq: number;
  /** The part that can show after clipping, user space; null when it may reach anywhere. */
  box: PdfRect | null;
  /** Where it was placed before clipping: what "wholly outside the page" is judged on. */
  placed: PdfRect | null;
  /** The instruction's bytes in the page's stream; for paint inside a form, the form's `Do`. */
  start: number;
  end: number;
  /** Every colour it lays down; one that cannot be read stands for a picture or an effect. */
  colours: readonly Colour[];
  cover: Cover;
  /** A picture no reader shows: masked to nothing, fully transparent, clipped away, or a speck. */
  unseen: boolean;
  /** A picture or form placed by the page's own stream, so its instruction can be deleted. */
  removable: boolean;
  /** Painted by the page's own stream (not inside a reusable graphic): `start`/`end` are its own instruction. */
  own: boolean;
  /** Inside a layer: whether it shows depends on the reader's settings, not on the page. */
  layered: boolean;
  /** The resource name a removable `Do` drew; null for an inline picture or a shape. */
  name: string | null;
}

export interface TextInk {
  /** Its place in the page's drawing order (see `Paint.seq`). */
  seq: number;
  fill: Colour;
  stroke: Colour;
  fillAlpha: number;
  strokeAlpha: number;
  /** A soft mask or blend mode in force: whether it shows cannot be read from the colour. */
  effects: boolean;
  /** Clipping text (render mode 4-7) with paint after it that shows through the letters. */
  clipsLaterPaint: boolean;
  /** The clipping path in force when the text was shown. */
  clip: ClipArea;
  /** Inside a layer that is switched off when the file opens (only when layers were read). */
  layerOff: boolean;
  /** Inside any layer: whether it shows depends on the reader's settings, not on the page. */
  layered: boolean;
  /** The transform and render mode the paint walk saw, for checking against the text walk's. */
  ctm: Matrix;
  renderMode: number;
}

/** Text drawn inside a form, placed on the page, with the `Do` that drew it. */
export interface FormText {
  start: number;
  end: number;
  scan: ScanResult;
  inks: Map<number, TextInk>;
  fonts: ReadonlySet<string>;
  faces: Faces;
}

export interface PaintWalk {
  paints: Paint[];
  /** How each show operator's text was inked, keyed by the operator's end offset. */
  inks: Map<number, TextInk>;
  formTexts: FormText[];
  /** Something could not be followed (an unknown graphic, a picture with no end). */
  unreadable: boolean;
}
