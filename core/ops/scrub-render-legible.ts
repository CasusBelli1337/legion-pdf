/**
 * "Seen" is not "can be read". Text under three strips set edge to edge shows
 * as hairlines where the strips meet; a word under a box that stops short
 * shows the tips of its tallest letters. Taking such text out changes the
 * page, so the render test sees it – and yet nobody can read it there, while
 * anything that reads the file gets every word.
 *
 * This is asked only about text the reading of the file already doubted. The
 * page's text is drawn alone, black on white (scrub-render-edits.ts): that is
 * the ink each glyph WOULD lay down. The ink that really shows is where the
 * page changed when the text was taken out. A glyph that shows under a fifth
 * of its ink, or sits in an instruction that shows under half of its ink
 * overall, is called slivers: reported by place, never removed, never passed
 * as visible. A signature line crossed by a signature keeps most of its ink
 * and is simply visible; so is a lone page or line number clipped by a box's
 * edge (fewer than PASSAGE_GLYPHS characters).
 */

import type { Atom } from './scrub-render-atoms';
import type { PagePicture, PixelBox } from './scrub-render-pixels';

/** A glyph showing less than this share of its own ink cannot be made out. */
export const GLYPH_SHARE = 0.2;
/** An instruction showing less than this share of its ink overall is not readable text. */
export const RUN_SHARE = 0.5;
/** Fewer doubted glyphs than this in one instruction is not a passage anyone could read or miss. */
export const PASSAGE_GLYPHS = 3;
/** This far from white, a pixel of the text-alone picture is ink. */
const INK_DEPTH = 40;

interface Ink {
  whole: number;
  showing: number;
}

function inkIn(alone: PagePicture, marks: Uint8Array, boxes: readonly PixelBox[]): Ink {
  const ink: Ink = { whole: 0, showing: 0 };
  const { widthPx, channels, samples } = alone;
  // With an alpha channel the colour is every channel but the last.
  const colours = channels === 2 || channels === 4 ? channels - 1 : channels;
  for (const box of boxes) {
    for (let y = box.top; y < box.bottom; y += 1) {
      for (let x = box.left; x < box.right; x += 1) {
        const pixel = y * widthPx + x;
        let darkest = 255;
        for (let channel = 0; channel < colours; channel += 1) {
          darkest = Math.min(darkest, samples[pixel * channels + channel] ?? 255);
        }
        if (255 - darkest <= INK_DEPTH) continue;
        ink.whole += 1;
        if (marks[pixel] === 1) ink.showing += 1;
      }
    }
  }
  return ink;
}

/**
 * Marks as slivers the doubted glyphs that were seen but cannot be read.
 * `marks` is where text ink showed on the page (one byte per pixel of a
 * picture the size of `alone`).
 */
export function markSlivers(atoms: readonly Atom[], alone: PagePicture, marks: Uint8Array): void {
  if (marks.length !== alone.widthPx * alone.heightPx) return;
  const byShow = new Map<number, { atom: Atom; ink: Ink }[]>();
  for (const atom of atoms) {
    if (!atom.doubted || atom.state !== 'seen') continue;
    const measured = { atom, ink: inkIn(alone, marks, atom.boxes) };
    byShow.set(atom.show, [...(byShow.get(atom.show) ?? []), measured]);
  }
  for (const group of byShow.values()) markRun(group);
}

function markRun(group: readonly { atom: Atom; ink: Ink }[]): void {
  // One or two characters half under an edge are a fragment that shows, not a passage that hides.
  if (group.length < PASSAGE_GLYPHS) return;
  const whole = group.reduce((total, { ink }) => total + ink.whole, 0);
  const showing = group.reduce((total, { ink }) => total + ink.showing, 0);
  // Nothing to compare against (a face that draws nothing alone): "seen" stands.
  if (whole === 0) return;
  const faintRun = showing / whole < RUN_SHARE;
  for (const { atom, ink } of group) {
    const faintGlyph = ink.whole > 0 && ink.showing / ink.whole < GLYPH_SHARE;
    if (faintRun || faintGlyph) atom.state = 'slivers';
  }
}
