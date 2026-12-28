/**
 * When a form field's font size is a leftover rather than a choice.
 *
 * pdf-lib – and so every program built on it, earlier versions of this app
 * included – sizes a blank auto-size box to the biggest letters it could hold
 * and saves that number as the field's font size: 78 points in a box four
 * lines high. A box meant for several lines whose size leaves room for only
 * one was not set up that way by anybody, so it is read as auto-size. Both the
 * page on screen and the saved file go by this, or they would disagree.
 */

/** The largest size anything sets an auto-size box of several lines in. */
export const LARGEST_AUTO_TEXT = 12;

/** Line spacing, as a share of the font size, close to every reader's. */
const LINE_SPACING = 1.2;

export function isLeftoverTextSize(size: number, boxHeight: number): boolean {
  return size > LARGEST_AUTO_TEXT && size * LINE_SPACING * 2 > boxHeight;
}
