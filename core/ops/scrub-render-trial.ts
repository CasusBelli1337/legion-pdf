/**
 * The render test on one page, as a series of rounds. Each round takes some
 * things out of the page, the page is drawn with and without them, and the
 * two pictures decide what is next. No drawing happens here: the driver
 * (scrub-render-test.ts) hands the pictures in.
 *
 * ROUND ONE takes out every glyph it may judge. Where the pictures differ is
 * where text ink shows. A glyph with ink on pixels no other text's box
 * touches is seen. A glyph with no mark anywhere in its box left no ink: a
 * CANDIDATE for hidden. A glyph whose box holds marks that may all be other
 * text's (letters set over letters) is CONTESTED.
 *
 * LATER ROUNDS take out the candidates, the covered pictures and shapes, and
 * one group of contested glyphs per spot. A thing whose place shows no mark
 * stays a candidate; one whose place does is seen. The test ends when a round
 * that takes out exactly the candidates leaves the whole page unchanged: only
 * then are they called hidden. Whatever is still unsettled when the rounds run
 * out is left open, which the caller reports and never removes.
 *
 * Every tie goes to "seen": a mark near a candidate that might be its own
 * makes it seen. One thing "seen" does not settle: text the reading of the
 * file already doubted (mostly under a shape, say) may show as slivers nobody
 * can read. For those the page's text is drawn alone once (scrub-render-
 * legible.ts) and "seen" is kept only where most of the ink really shows.
 */

import type { PdfRect } from '@shared/types';
import type { Atom } from './scrub-render-atoms';
import { markSlivers } from './scrub-render-legible';
import {
  UNSEEABLE_LEVELS,
  boxesMeet,
  difference,
  inkOf,
  marksIn,
  ownership,
  pixelsOf,
  type Difference,
  type PageFrame,
  type PagePicture,
  type PixelBox,
} from './scrub-render-pixels';

/** Marks on this many pixels that are a glyph's alone are that glyph's ink. */
const OWN_INK = 3;
/** Rounds after the first, per page: beyond this the rest is left open. */
export const MAX_ROUNDS = 8;

export interface Trial {
  atoms: Atom[];
  scale?: number;
  crop: PdfRect;
  rotation: number;
  /** User-space places where a change is expected and allowed. */
  specks: PdfRect[];
  rounds: number;
  /** What the round being drawn takes out. */
  removing: Atom[];
  /** Of those, the contested glyphs tried by themselves this round. */
  picked: Set<Atom>;
  /** Where the ink of `toRead` showed, kept only until the text-alone picture is read. */
  inkMarks: Uint8Array | null;
  /** Doubted glyphs just found "seen", waiting to be asked whether they can be read. */
  toRead: Atom[];
  /** The next picture wanted is the page's text alone, not a removal. */
  wantsAlone: boolean;
  finished: boolean;
}

export function startTrial(
  atoms: Atom[],
  crop: PdfRect,
  rotation: number,
  specks: PdfRect[]
): Trial {
  return {
    atoms,
    crop,
    rotation,
    specks,
    rounds: 0,
    removing: [],
    picked: new Set(),
    inkMarks: null,
    toRead: [],
    wantsAlone: false,
    finished: atoms.length === 0,
  };
}

function frameOf(trial: Trial, picture: PagePicture): PageFrame {
  const { widthPx, heightPx } = picture;
  return {
    crop: trial.crop,
    rotation: trial.rotation,
    widthPx,
    heightPx,
    ...(trial.scale === undefined ? {} : { scale: trial.scale }),
  };
}

function place(trial: Trial, frame: PageFrame): void {
  for (const atom of trial.atoms) {
    atom.boxes = atom.areas.flatMap((area) => {
      const box = pixelsOf(frame, area);
      return box === null ? [] : [box];
    });
  }
}

/** A blame box: the atom's own, grown by a quarter of its height (ink overhangs its box). */
function grown(box: PixelBox, frame: PageFrame): PixelBox {
  const pad = Math.max(2, Math.round((box.bottom - box.top) / 4));
  return {
    left: Math.max(0, box.left - pad),
    top: Math.max(0, box.top - pad),
    right: Math.min(frame.widthPx, box.right + pad),
    bottom: Math.min(frame.heightPx, box.bottom + pad),
  };
}

function isScreen(trial: Trial): boolean {
  return trial.rounds === 0 && trial.atoms.some((atom) => atom.paint === null);
}

/** Contested things not yet tried alone, one owner per spot. */
function pick(trial: Trial): Atom[] {
  const groups = new Map<number, Atom[]>();
  for (const atom of trial.atoms) {
    if (atom.state !== 'contested' || atom.alone) continue;
    groups.set(atom.owner, [...(groups.get(atom.owner) ?? []), atom]);
  }
  const picked: Atom[] = [];
  const taken: PixelBox[] = [];
  for (const group of groups.values()) {
    const boxes = group.flatMap((atom) => atom.boxes);
    if (boxes.some((box) => taken.some((other) => boxesMeet(box, other)))) continue;
    picked.push(...group);
    taken.push(...boxes);
  }
  for (const atom of picked) atom.alone = true;
  return picked;
}

/** Whatever is not settled stays open. */
function finish(trial: Trial): void {
  for (const atom of trial.atoms) {
    if (atom.state === 'candidate' || atom.state === 'contested') atom.state = 'open';
  }
  trial.finished = true;
}

/**
 * What the next round takes out; empty when the page is settled or when the
 * next picture wanted is the text alone. Call once per round, then draw, then
 * `judge`.
 */
export function nextRemoval(trial: Trial): Atom[] {
  if (trial.finished || trial.wantsAlone) return [];
  if (isScreen(trial)) {
    trial.removing = trial.atoms.filter((atom) => atom.paint === null);
    trial.picked = new Set();
    return trial.removing;
  }
  const picked = pick(trial);
  const candidates = trial.atoms.filter((atom) => atom.state === 'candidate');
  trial.picked = new Set(picked);
  trial.removing = [...candidates, ...picked];
  if (trial.removing.length === 0) finish(trial);
  return trial.removing;
}

function judgeGlyph(atom: Atom, found: Difference, owned: Uint16Array): void {
  let marked = 0;
  let own = 0;
  for (const box of atom.boxes) {
    const ink = inkOf(found, owned, atom.owner, box);
    marked += ink.marked;
    own += ink.own;
  }
  if (atom.boxes.length === 0 || own >= OWN_INK) atom.state = 'seen';
  else if (atom.meaning === 'blank') atom.state = 'blank';
  else atom.state = marked > 0 ? 'contested' : 'candidate';
}

/**
 * A glyph the font does not explain, that drew nothing: a space, unless the
 * whole instruction drew nothing and spells more than one such character.
 */
function settleUnexplained(atoms: readonly Atom[]): void {
  const byShow = new Map<number, Atom[]>();
  for (const atom of atoms) byShow.set(atom.show, [...(byShow.get(atom.show) ?? []), atom]);
  for (const group of byShow.values()) {
    const silent = group.filter((atom) => atom.meaning === 'unknown' && atom.state === 'candidate');
    const codes = new Set(silent.map((atom) => atom.code));
    const spells = codes.size >= 2 && group.every((atom) => atom.state !== 'seen');
    if (!spells) for (const atom of silent) atom.state = 'blank';
  }
}

function judgeScreen(trial: Trial, frame: PageFrame, found: Difference): void {
  const glyphs = trial.removing;
  const owners = new Map<number, PixelBox[]>();
  for (const atom of glyphs) {
    owners.set(atom.owner, [...(owners.get(atom.owner) ?? []), ...atom.boxes]);
  }
  const most = Math.max(0, ...owners.keys());
  const lists = Array.from({ length: most }, (_value, index) => owners.get(index + 1) ?? []);
  const owned = ownership(frame, lists);
  for (const atom of glyphs) judgeGlyph(atom, found, owned);
  settleUnexplained(glyphs);
  askIfReadable(trial, glyphs, found);
}

/**
 * Doubted text that has just turned out "seen" is next drawn alone: whether a
 * reader can make it out is a second question. `found` is where its ink showed.
 */
function askIfReadable(trial: Trial, atoms: readonly Atom[], found: Difference): void {
  const seen = atoms.filter((atom) => atom.state === 'seen' && atom.doubted);
  if (seen.length === 0) return;
  trial.toRead = seen;
  trial.inkMarks = found.marks;
  trial.wantsAlone = true;
}

function marksNear(atom: Atom, found: Difference, frame: PageFrame): number {
  return atom.boxes.reduce((total, box) => total + marksIn(found, grown(box, frame)), 0);
}

function nearPicked(atom: Atom, trial: Trial, frame: PageFrame): boolean {
  const mine = atom.boxes.map((box) => grown(box, frame));
  for (const other of trial.picked) {
    if (other.boxes.some((box) => mine.some((own) => boxesMeet(own, grown(box, frame))))) {
      return true;
    }
  }
  return false;
}

/** A covered picture blamed together with another gets one try by itself. */
function blame(atom: Atom): void {
  if (atom.paint !== null && !atom.alone) atom.state = 'contested';
  else atom.state = 'seen';
}

function confirm(trial: Trial): void {
  for (const atom of trial.atoms) if (atom.state === 'candidate') atom.state = 'hidden';
  trial.finished = true;
}

/** The page is the same without everything this round took out. */
function judgeUnchanged(trial: Trial): void {
  for (const atom of trial.picked) atom.state = 'candidate';
  const more = trial.atoms.some((atom) => atom.state === 'contested' && !atom.alone);
  if (!more) confirm(trial);
}

function judgeRound(trial: Trial, frame: PageFrame, found: Difference): void {
  if (found.count === 0) {
    judgeUnchanged(trial);
    return;
  }
  const marked = trial.removing.filter((atom) => marksNear(atom, found, frame) > 0);
  const clear = trial.removing.filter((atom) => !marked.includes(atom));
  for (const atom of clear) if (trial.picked.has(atom)) atom.state = 'candidate';
  for (const atom of marked) {
    if (trial.picked.has(atom)) atom.state = 'seen';
    else if (!nearPicked(atom, trial, frame)) blame(atom);
  }
  // Text tried by itself under other text: the marks of this round are its ink and nothing else's.
  askIfReadable(
    trial,
    marked.filter((atom) => trial.picked.has(atom)),
    found
  );
  // The page changed somewhere none of these are: what did it cannot be told.
  if (marked.length === 0) for (const atom of trial.removing) atom.state = 'open';
}

function settled(trial: Trial): boolean {
  if (trial.wantsAlone) return false;
  return !trial.atoms.some((atom) => atom.state === 'candidate' || atom.state === 'contested');
}

function close(trial: Trial): void {
  if (trial.finished) return;
  if (settled(trial)) trial.finished = true;
  else if (trial.rounds > MAX_ROUNDS) finish(trial);
}

/** Reads one round's two pictures of the page: as it is, and without `trial.removing`. */
export function judge(trial: Trial, base: PagePicture, variant: PagePicture): void {
  const frame = frameOf(trial, base);
  if (trial.rounds === 0) place(trial, frame);
  const allowed = trial.specks.flatMap((area) => {
    const box = pixelsOf(frame, area, 1);
    return box === null ? [] : [box];
  });
  const found = difference(base, variant, UNSEEABLE_LEVELS, allowed);
  const screen = isScreen(trial);
  trial.rounds += 1;
  if (screen) judgeScreen(trial, frame, found);
  else judgeRound(trial, frame, found);
  close(trial);
}

/** Reads the picture of the page's text alone, asked for by `trial.wantsAlone`. */
export function judgeAlone(trial: Trial, alone: PagePicture): void {
  if (trial.inkMarks !== null) markSlivers(trial.toRead, alone, trial.inkMarks);
  trial.inkMarks = null;
  trial.toRead = [];
  trial.wantsAlone = false;
  close(trial);
}
