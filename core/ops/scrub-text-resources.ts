/**
 * What a page's drawing instructions can name besides fonts, read ONCE before
 * the walk so the walk itself can stay synchronous: the pictures and whether
 * something under them can show through, the reusable graphics (form
 * XObjects) with their own instructions, the transparency settings, and which
 * colour spaces have a white this code can recognise.
 *
 * Every "can show through" answer leans towards yes. A picture wrongly judged
 * opaque would get the text under it deleted while a reader can still see it;
 * a picture wrongly judged see-through only puts a page on the could-not-check
 * list.
 */

import { PDFArray, PDFBool, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFStream } from 'pdf-lib';
import type { PDFObject } from 'pdf-lib';
import { decodeCapped } from '@core/streams/decode-capped';
import type { PdfRect } from '@shared/types';
import { IDENTITY, type Matrix } from '../edit/matrix';
import { resourcesOf } from '../edit/page-resources';
import type { ScanResources } from '../edit/text-runs';
import { offOnScreen, type LayerState } from './scrub-layers-state';
import { facesOf, type Faces } from './scrub-text-faces';
import { maskedToNothing } from './scrub-text-masks';

/** The colour spaces whose white can be read from the numbers alone. */
export type SpaceKind = 'gray' | 'rgb' | 'cmyk' | 'unknown';

/** The parts of an `/ExtGState` that decide whether paint can be seen. */
export interface GraphicsSettings {
  fillAlpha?: number;
  strokeAlpha?: number;
  /** A soft mask in force: what is painted may be partly or wholly invisible. */
  softMask?: boolean;
  /** A blend mode other than Normal: what lies underneath mixes into the paint. */
  blended?: boolean;
  /** Overprint switched on: a fill may leave what is under it showing. */
  overprint?: boolean;
  strokeOverprint?: boolean;
  /** `/LW` and `/D`: the pen's width, and whether it is dashed. */
  lineWidth?: number;
  dashed?: boolean;
}

export interface ImageObject {
  kind: 'image';
  /** Masked, stencilled, in a layer, or in a spot-ink space: it may not hide what is under it. */
  seeThrough: boolean;
  /** Its soft mask is zero everywhere: no reader shows any of it. */
  maskedAway: boolean;
}

export interface FormObject {
  kind: 'form';
  content: Uint8Array;
  matrix: Matrix;
  /** `/BBox` in the form's own space; null when the form does not give one. */
  bbox: PdfRect | null;
  /** In an optional-content layer that may be switched off. */
  layered: boolean;
  /** On a layer that is switched off when the file opens. */
  layerOff: boolean;
  paint: PaintResources;
  text: ScanResources;
  /** What the form's own fonts say about their glyphs. */
  faces: Faces;
}

export interface PaintResources {
  xobjects: Map<string, ImageObject | FormObject>;
  settings: Map<string, GraphicsSettings>;
  spaces: Map<string, SpaceKind>;
  /** The `/Properties` names that are layers switched off when the file opens. */
  layersOff: Set<string>;
}

/** Forms nest; this matches the text walker's own ceiling. */
export const MAX_FORM_DEPTH = 8;

const NAMED_SPACES: Record<string, SpaceKind> = {
  DeviceGray: 'gray',
  CalGray: 'gray',
  G: 'gray',
  DeviceRGB: 'rgb',
  CalRGB: 'rgb',
  RGB: 'rgb',
  DeviceCMYK: 'cmyk',
  CMYK: 'cmyk',
};

const ICC_COMPONENTS: Record<number, SpaceKind> = { 1: 'gray', 3: 'rgb', 4: 'cmyk' };

/** Spot inks can overprint, so an image in one is not trusted to hide what is under it. */
const SPOT_FAMILIES = new Set(['Separation', 'DeviceN']);

function familyOf(value: PDFObject | undefined): string {
  if (value instanceof PDFName) return value.decodeText();
  if (value instanceof PDFArray) return value.lookupMaybe(0, PDFName)?.decodeText() ?? '';
  return '';
}

/** A colour space value (a name or an array) as one of the kinds above. */
export function spaceKindOf(value: PDFObject | undefined): SpaceKind {
  const family = familyOf(value);
  if (family !== 'ICCBased' || !(value instanceof PDFArray)) {
    return NAMED_SPACES[family] ?? 'unknown';
  }
  const profile = value.lookupMaybe(1, PDFStream);
  const components = profile?.dict.lookupMaybe(PDFName.of('N'), PDFNumber)?.asNumber() ?? 0;
  return ICC_COMPONENTS[components] ?? 'unknown';
}

function numbersIn(array: PDFArray | undefined, count: number): number[] | null {
  if (array?.size() !== count) return null;
  const values = Array.from(
    { length: count },
    (_unused, index) => array.lookupMaybe(index, PDFNumber)?.asNumber() ?? Number.NaN
  );
  return values.every(Number.isFinite) ? values : null;
}

function matrixOf(dict: PDFDict): Matrix {
  const values = numbersIn(dict.lookupMaybe(PDFName.of('Matrix'), PDFArray), 6);
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = values ?? IDENTITY;
  return [a, b, c, d, e, f];
}

function bboxOf(dict: PDFDict): PdfRect | null {
  const values = numbersIn(dict.lookupMaybe(PDFName.of('BBox'), PDFArray), 4);
  if (values === null) return null;
  const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = values;
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  };
}

function imageOf(dict: PDFDict): ImageObject {
  const has = (key: string): boolean => dict.has(PDFName.of(key));
  const stencil = dict.lookupMaybe(PDFName.of('ImageMask'), PDFBool)?.asBoolean() === true;
  const alphaInData = dict.lookupMaybe(PDFName.of('SMaskInData'), PDFNumber)?.asNumber() ?? 0;
  const reasons = [
    has('SMask'),
    has('Mask'),
    has('OC'),
    stencil,
    alphaInData > 0,
    SPOT_FAMILIES.has(familyOf(dict.lookup(PDFName.of('ColorSpace')))),
  ];
  return {
    kind: 'image',
    seeThrough: reasons.some(Boolean),
    maskedAway: !stencil && maskedToNothing(dict),
  };
}

/** Certainly not shown when the file opens; anything unsure counts as shown. */
function switchedOff(layers: LayerState | undefined, value: PDFObject | undefined): boolean {
  return layers !== undefined && offOnScreen(layers, value);
}

async function formOf(
  stream: PDFRawStream,
  depth: number,
  layers: LayerState | undefined
): Promise<FormObject> {
  const own = stream.dict.lookupMaybe(PDFName.Resources, PDFDict);
  return {
    kind: 'form',
    content: decodeCapped(stream),
    matrix: matrixOf(stream.dict),
    bbox: bboxOf(stream.dict),
    layered: stream.dict.has(PDFName.of('OC')),
    layerOff: switchedOff(layers, stream.dict.get(PDFName.of('OC'))),
    paint: await paintResourcesOf(own, depth + 1, layers),
    text: await resourcesOf(own, depth + 1),
    faces: facesOf(own),
  };
}

/**
 * One XObject, or null for anything this cannot follow: a form past the depth
 * ceiling, or one not stored as plain bytes. The walk calls a `Do` it cannot
 * resolve unreadable rather than pretending nothing was drawn.
 */
async function xobjectOf(
  stream: PDFStream | undefined,
  depth: number,
  layers: LayerState | undefined
): Promise<ImageObject | FormObject | null> {
  const subtype = stream?.dict.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText();
  if (stream !== undefined && subtype === 'Image') return imageOf(stream.dict);
  const readable = stream instanceof PDFRawStream && depth < MAX_FORM_DEPTH;
  return readable && subtype === 'Form' ? formOf(stream, depth, layers) : null;
}

async function xobjectsOf(
  resources: PDFDict | undefined,
  depth: number,
  layers: LayerState | undefined
): Promise<Map<string, ImageObject | FormObject>> {
  const found = new Map<string, ImageObject | FormObject>();
  const xobjects = resources?.lookupMaybe(PDFName.XObject, PDFDict);
  for (const [key] of xobjects?.entries() ?? []) {
    const object = await xobjectOf(xobjects?.lookupMaybe(key, PDFStream), depth, layers);
    if (object !== null) found.set(key.decodeText(), object);
  }
  return found;
}

/** `/D [[3 2] 0]`: dashed when the pattern holds anything; undefined when `/D` is not given. */
function dashedIn(dict: PDFDict): boolean | undefined {
  const dash = dict.lookup(PDFName.of('D'));
  if (!(dash instanceof PDFArray)) return undefined;
  const pattern = dash.lookup(0);
  return !(pattern instanceof PDFArray) || pattern.size() > 0;
}

function settingsOf(dict: PDFDict): GraphicsSettings {
  const number = (key: string): number | undefined =>
    dict.lookupMaybe(PDFName.of(key), PDFNumber)?.asNumber();
  const mask = dict.lookup(PDFName.of('SMask'));
  const blend = familyOf(dict.lookup(PDFName.of('BM')));
  const flag = (key: string): boolean | undefined =>
    dict.lookupMaybe(PDFName.of(key), PDFBool)?.asBoolean();
  return {
    // `/op` (fills) falls back to `/OP` when it is not given.
    overprint: flag('op') ?? flag('OP'),
    strokeOverprint: flag('OP'),
    lineWidth: number('LW'),
    dashed: dashedIn(dict),
    fillAlpha: number('ca'),
    strokeAlpha: number('CA'),
    softMask: mask === undefined ? undefined : familyOf(mask) !== 'None',
    blended: blend === '' ? undefined : blend !== 'Normal' && blend !== 'Compatible',
  };
}

function entriesOf<T>(
  resources: PDFDict | undefined,
  key: string,
  read: (value: PDFObject | undefined) => T | null
): Map<string, T> {
  const found = new Map<string, T>();
  const dict = resources?.lookupMaybe(PDFName.of(key), PDFDict);
  for (const [name] of dict?.entries() ?? []) {
    const value = read(dict?.lookup(name));
    if (value !== null) found.set(name.decodeText(), value);
  }
  return found;
}

function layersOffIn(resources: PDFDict | undefined, layers: LayerState | undefined): Set<string> {
  const properties = resources?.lookupMaybe(PDFName.of('Properties'), PDFDict);
  const off = new Set<string>();
  for (const [name, value] of properties?.entries() ?? []) {
    if (switchedOff(layers, value)) off.add(name.decodeText());
  }
  return off;
}

/**
 * Pictures, reusable graphics, transparency settings and colour spaces one
 * resource dictionary names. `layers` is only given by a caller that wants to
 * know which content is on a switched-off layer (the export's "unseen" rule).
 */
export async function paintResourcesOf(
  resources: PDFDict | undefined,
  depth = 0,
  layers?: LayerState
): Promise<PaintResources> {
  return {
    layersOff: layersOffIn(resources, layers),
    xobjects: await xobjectsOf(resources, depth, layers),
    settings: entriesOf(resources, 'ExtGState', (value) =>
      value instanceof PDFDict ? settingsOf(value) : null
    ),
    spaces: entriesOf(resources, 'ColorSpace', spaceKindOf),
  };
}
