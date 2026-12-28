/**
 * Where a paragraph's box sits on the page, the way Word will lay it: every
 * line box exact, the baseline four fifths of the way down it (BASELINE_SHARE)
 * — or, on multiple spacing (auto-spacing.ts), the text at the top of its box.
 */

import { BASELINE_SHARE } from './model';
import type { Paragraph, TextParagraph } from './model';

export interface PageBox {
  /** Top of the first line box on the page. */
  top: number;
  /** Bottom of the last line box on the page. */
  bottom: number;
  /** The page opens with a single line: one that can be shortened to start a little higher. */
  opensAlone?: boolean;
}

/** Top and bottom of a paragraph's box on the page, the way Word will lay it. */
export function boxOf(paragraph: Paragraph): PageBox {
  if (paragraph.kind === 'image') {
    return { top: paragraph.top, bottom: paragraph.image.rect.y };
  }
  if (paragraph.kind === 'table') return { top: paragraph.top, bottom: paragraph.bottom };
  const first = paragraph.lines[0];
  const last = paragraph.lines.at(-1);
  // A blank numbered line placed by position: its box is exactly one leading tall.
  if (first === undefined)
    return { top: paragraph.top, bottom: paragraph.top - paragraph.leadingPt };
  // On multiple spacing the text sits at the top of its box and the extra room under it.
  const above = paragraph.autoSpacing?.ascentPt ?? BASELINE_SHARE * paragraph.leadingPt;
  return {
    top: (first?.baseline ?? 0) + above,
    bottom: (last?.baseline ?? 0) - (paragraph.leadingPt - above),
  };
}

export function firstBaseline(paragraph: TextParagraph): number {
  return paragraph.lines[0]?.baseline ?? 0;
}

export function lastBaseline(paragraph: TextParagraph): number {
  return paragraph.lines.at(-1)?.baseline ?? 0;
}
