/**
 * The colour and transparency paint is laid down with, and the one question
 * asked of it: would this show on white paper?
 *
 * core/edit/text-state.ts follows the fill colour as a hex string for putting
 * edited text back in the same colour, and reads any lone number as gray. That
 * is the wrong answer here: in a spot-ink space `0 scn` means NO ink, which is
 * white, not black. So this follows the colour SPACE as well, and any space
 * whose white cannot be read from the numbers says "unknown" rather than
 * guessing.
 */

import type { StreamToken } from '../edit/content-lexer';
import { numbersOf } from '../edit/text-state';
import type { PaintResources, SpaceKind } from './scrub-text-resources';

/** How paint looks on white paper; 'unknown' when the colour cannot be read. */
export type Tone = 'white' | 'dark' | 'unknown';

export interface Colour {
  space: SpaceKind;
  /** The components; empty for a pattern or anything else that is not plain numbers. */
  values: readonly number[];
  /**
   * Which space exactly: two colours are only compared number for number when
   * this matches. A named space carries the resources that named it, because
   * the same name in a reusable graphic may be another space altogether.
   */
  id: string;
}

/** What `q` saves and `Q` restores alongside the transform. */
export interface InkState {
  fill: Colour;
  stroke: Colour;
  fillAlpha: number;
  strokeAlpha: number;
  softMask: boolean;
  blended: boolean;
  /** Overprint (`/OP`, `/op`): a fill may leave what is under it showing. */
  overprint: boolean;
  /** Overprint for strokes (`/OP`). */
  strokeOverprint: boolean;
  /** The pen's width (`w`), in the space the path is drawn in. */
  lineWidth: number;
  /** A dash pattern is set (`d`): a stroke leaves gaps. */
  dashed: boolean;
}

/** Every channel at or above this is white to the eye. */
const NEAR_WHITE = 0.95;

const COMPONENTS: Record<SpaceKind, number> = { gray: 1, rgb: 3, cmyk: 4, unknown: -1 };

/** Each space's starting colour when `cs`/`CS` selects it: black, or nothing for unknown spaces. */
const START: Record<SpaceKind, readonly number[]> = {
  gray: [0],
  rgb: [0, 0, 0],
  cmyk: [0, 0, 0, 1],
  unknown: [],
};

const DEVICE_NAMES: Record<string, SpaceKind> = {
  DeviceGray: 'gray',
  DeviceRGB: 'rgb',
  DeviceCMYK: 'cmyk',
};

const BLACK: Colour = { space: 'gray', values: [0], id: 'DeviceGray' };

/** Bare paper, and the colour of anything that cannot be read. */
export const PAPER: Colour = { space: 'gray', values: [1], id: 'DeviceGray' };
export const UNREADABLE: Colour = { space: 'unknown', values: [], id: '' };

export function initialInk(): InkState {
  return {
    fill: BLACK,
    stroke: BLACK,
    fillAlpha: 1,
    strokeAlpha: 1,
    softMask: false,
    blended: false,
    overprint: false,
    strokeOverprint: false,
    lineWidth: 1,
    dashed: false,
  };
}

function asRgb(colour: Colour): number[] {
  const [a = 0, b = 0, c = 0, d = 0] = colour.values;
  if (colour.space === 'gray') return [a, a, a];
  if (colour.space === 'rgb') return [a, b, c];
  return [(1 - a) * (1 - d), (1 - b) * (1 - d), (1 - c) * (1 - d)];
}

export function toneOf(colour: Colour): Tone {
  if (colour.space === 'unknown' || colour.values.length !== COMPONENTS[colour.space]) {
    return 'unknown';
  }
  return asRgb(colour).every((channel) => channel >= NEAR_WHITE) ? 'white' : 'dark';
}

/** How two colours look side by side. */
export type Match = 'same' | 'different' | 'close' | 'faint' | 'unknown';

/** Half of one step of an 8-bit screen: closer than this is the same pixel. */
const SAME_PIXEL = 1 / 510;

function near(first: readonly number[], second: readonly number[]): boolean {
  return first.every((value, index) => Math.abs(value - (second[index] ?? 0)) <= SAME_PIXEL);
}

const PLAIN_DEVICE = new Set(['DeviceGray', 'DeviceRGB']);

/**
 * 'same' is the only answer that lets text be called hidden, so it is the
 * strict one: the same pixel – two whites that work out to the same value, or
 * the same numbers in the very same space (plain gray and plain RGB count as
 * one). Colours that only work out alike across spaces (a CMYK black on an RGB
 * black prints and shows as two blacks) are 'close', which the caller reports
 * instead of deciding.
 *
 * Two near-whites that are NOT the same pixel are 'faint': a pale grey
 * watermark on white paper is alike enough to miss and different enough to
 * read. Likeness alone never removes anything – only drawing the page can say
 * whether such text shows (red team round 6: grey 247 of 255 was removed
 * unseen by this reading; it is plainly legible).
 */
export function matchOf(first: Colour, second: Colour): Match {
  const tones = [toneOf(first), toneOf(second)];
  if (tones.includes('unknown')) return 'unknown';
  const [one, two] = [asRgb(first), asRgb(second)];
  if (!tones.includes('dark')) return near(one, two) ? 'same' : 'faint';
  if (!near(one, two)) return 'different';
  if (first.id === second.id) return near(first.values, second.values) ? 'same' : 'close';
  return PLAIN_DEVICE.has(first.id) && PLAIN_DEVICE.has(second.id) ? 'same' : 'close';
}

const WORST: readonly Match[] = ['different', 'unknown', 'close', 'faint', 'same'];

/** Every ink against every colour beneath: one that differs shows, one unknown leaves it open. */
export function matchAll(inks: readonly Colour[], beneath: readonly Colour[]): Match {
  const found = new Set(inks.flatMap((ink) => beneath.map((colour) => matchOf(ink, colour))));
  return WORST.find((match) => found.has(match)) ?? 'same';
}

const RESOURCE_IDS = new WeakMap<PaintResources, number>();
let nextResourceId = 1;

function resourceId(resources: PaintResources): number {
  const known = RESOURCE_IDS.get(resources);
  if (known !== undefined) return known;
  nextResourceId += 1;
  RESOURCE_IDS.set(resources, nextResourceId);
  return nextResourceId;
}

const DEFAULT_OF: Record<string, string> = {
  DeviceGray: 'DefaultGray',
  DeviceRGB: 'DefaultRGB',
  DeviceCMYK: 'DefaultCMYK',
};

/** A plain device space, unless the resources swap it for a space of their own. */
function deviceId(name: string, resources: PaintResources): string {
  const swapped = DEFAULT_OF[name] ?? '';
  return resources.spaces.has(swapped) ? `${swapped}#${resourceId(resources)}` : name;
}

interface Space {
  kind: SpaceKind;
  id: string;
}

const DEVICE_OF: Record<string, string> = { g: 'DeviceGray', rg: 'DeviceRGB', k: 'DeviceCMYK' };

/** Plain numbers in a known space; a name among the operands (a pattern) is unreadable. */
function colourFrom(space: Space, operands: readonly StreamToken[]): Colour {
  const plain = operands.every((token) => token.kind === 'number');
  if (!plain) return UNREADABLE;
  return { space: space.kind, values: numbersOf(operands), id: space.id };
}

function deviceColour(
  operator: 'g' | 'rg' | 'k',
  operands: readonly StreamToken[],
  resources: PaintResources
): Colour {
  const name = DEVICE_OF[operator] ?? '';
  return colourFrom(
    { kind: DEVICE_NAMES[name] ?? 'unknown', id: deviceId(name, resources) },
    operands
  );
}

function spaceNamed(operands: readonly StreamToken[], resources: PaintResources): Space {
  const name = operands.find((token) => token.kind === 'name')?.text ?? '';
  const device = DEVICE_NAMES[name];
  if (device !== undefined) return { kind: device, id: deviceId(name, resources) };
  return { kind: resources.spaces.get(name) ?? 'unknown', id: `${name}#${resourceId(resources)}` };
}

function started(space: Space): Colour {
  return { space: space.kind, values: START[space.kind], id: space.id };
}

type InkHandler = (
  ink: InkState,
  operands: readonly StreamToken[],
  resources: PaintResources
) => void;

function applySettings(ink: InkState, name: string, resources: PaintResources): void {
  const settings = resources.settings.get(name);
  if (settings === undefined) {
    // Settings that cannot be read may hold a mask or a transparency: nothing after is certain.
    ink.softMask = true;
    return;
  }
  ink.fillAlpha = settings.fillAlpha ?? ink.fillAlpha;
  ink.strokeAlpha = settings.strokeAlpha ?? ink.strokeAlpha;
  ink.softMask = settings.softMask ?? ink.softMask;
  ink.blended = settings.blended ?? ink.blended;
  ink.overprint = settings.overprint ?? ink.overprint;
  ink.strokeOverprint = settings.strokeOverprint ?? ink.strokeOverprint;
  ink.lineWidth = settings.lineWidth ?? ink.lineWidth;
  ink.dashed = settings.dashed ?? ink.dashed;
}

/** Every operator that sets a colour, a colour space, or the transparency settings. */
export const INK_HANDLERS: Record<string, InkHandler> = {
  g: (ink, operands, resources) => {
    ink.fill = deviceColour('g', operands, resources);
  },
  G: (ink, operands, resources) => {
    ink.stroke = deviceColour('g', operands, resources);
  },
  rg: (ink, operands, resources) => {
    ink.fill = deviceColour('rg', operands, resources);
  },
  RG: (ink, operands, resources) => {
    ink.stroke = deviceColour('rg', operands, resources);
  },
  k: (ink, operands, resources) => {
    ink.fill = deviceColour('k', operands, resources);
  },
  K: (ink, operands, resources) => {
    ink.stroke = deviceColour('k', operands, resources);
  },
  cs: (ink, operands, resources) => {
    ink.fill = started(spaceNamed(operands, resources));
  },
  CS: (ink, operands, resources) => {
    ink.stroke = started(spaceNamed(operands, resources));
  },
  sc: (ink, operands) => {
    ink.fill = colourFrom({ kind: ink.fill.space, id: ink.fill.id }, operands);
  },
  scn: (ink, operands) => {
    ink.fill = colourFrom({ kind: ink.fill.space, id: ink.fill.id }, operands);
  },
  SC: (ink, operands) => {
    ink.stroke = colourFrom({ kind: ink.stroke.space, id: ink.stroke.id }, operands);
  },
  SCN: (ink, operands) => {
    ink.stroke = colourFrom({ kind: ink.stroke.space, id: ink.stroke.id }, operands);
  },
  w: (ink, operands) => {
    ink.lineWidth = numbersOf(operands).at(-1) ?? ink.lineWidth;
  },
  d: (ink, operands) => {
    // `[3 2] 0 d`: every number but the last (the phase) is part of the pattern.
    ink.dashed = numbersOf(operands)
      .slice(0, -1)
      .some((length) => length > 0);
  },
  gs: (ink, operands, resources) => {
    const name = operands.find((token) => token.kind === 'name')?.text ?? '';
    applySettings(ink, name, resources);
  },
};
