/**
 * What every run of text on one page is FOR. Implements the classification
 * half of `contract.ts`.
 *
 * Precedence matters and is deliberate: line number, then printed page number,
 * then Bates stamp, then header/footer, and whatever is left is body. An item
 * can look like two things at once — "28" in the bottom margin is both a
 * plausible page number and the last line number — and the earlier rule wins
 * because it is the one backed by the stronger structural evidence.
 */

import type { PageClassification, TextRole } from './contract';
import type { PageSize } from '@shared/types';
import { isBandFurniture, isSharedBandText } from './band-furniture';
import { centerX, centerY, positionItems } from './item-geometry';
import type { PositionedItem, TextItemLike } from './item-geometry';
import {
  findLineNumberColumns,
  footerCeilingOf,
  headerFloorOf,
  lineNumberIndices,
  quadrantForPoint,
} from './line-columns';
import type { LineNumberColumn, Quadrant } from './line-columns';
import { pageNumberCandidates } from './margin-numbers';
import { printedNumberAlone } from './printed-page';
import type { PageNumberCandidate, PrintedNumber } from './printed-page';
import { planRegions } from './region-plan';
import type { RegionPlan } from './region-plan';
import type { WatermarkPage } from '../../lib/layout/watermark';
import {
  inEdgeBand,
  inFooterBand,
  inHeaderBand,
  inWideFooterBand,
  normalizeBandText,
} from './repeated-bands';

export type { Quadrant } from './line-columns';

/** One page as the classifier wants it: pdfjs items plus the page box. */
export interface PageInput {
  /** 1-based PDF index. */
  page: number;
  items: readonly TextItemLike[];
  size: PageSize;
  /** True when it is not known which of the items nobody can see. */
  unchecked?: boolean;
}

/** What only the whole document can tell you. Optional: one page still classifies. */
export interface DocumentContext {
  repeatedBandText: ReadonlySet<string>;
  /** Band text at least two pages carry: enough, at the paper's edge, to be a running head or foot. */
  sharedBandText?: ReadonlySet<string>;
  /** Pages read to learn what the document repeats. */
  sample?: readonly WatermarkPage[];
}

/** What the pages around this one settle: its printed number, and what lies across it. */
export interface Settled {
  printed: PrintedNumber;
  /** Items that are a watermark (src/lib/layout/watermark.ts). */
  watermark: ReadonlySet<number>;
}

/**
 * The contract's `PageClassification` plus the geometry the smart-text and cite
 * passes need. Kept internal to this lane — the contract shape is what crosses
 * to the viewer.
 */
export interface ClassifiedPage {
  classification: PageClassification;
  size: PageSize;
  positioned: PositionedItem[];
  columns: LineNumberColumn[];
  roles: Map<number, TextRole>;
  /** Mini-page regions in reading order; `[null]` on an ordinary page. */
  regions: Quadrant[];
  /** Per-mini-page printed numbers, and their reading order. */
  plan: RegionPlan;
  /** Every margin number that may be the page number; the engine settles it against the neighbours. */
  numberCandidates: PageNumberCandidate[];
}

/** ASHFORD000123, ABC-000123, DEF_0001 — a prefix welded to a long number. */
export function looksLikeBates(text: string): boolean {
  return /^[A-Za-z][A-Za-z0-9]{0,19}[ _.-]?\d{3,10}$/.test(text.trim());
}

interface RoleRules {
  lineIndices: ReadonlySet<number>;
  /** The foot's page number and a condensed sheet's mini-page numbers. */
  numberIndices: ReadonlySet<number>;
  /** A page number printed in the top margin. */
  topNumberIndices: ReadonlySet<number>;
  size: PageSize;
  repeated: ReadonlySet<string>;
  /** Band text at least two pages carry. */
  shared: ReadonlySet<string>;
  /** A condensed sheet has no page edges where its mini-pages meet. */
  multiUp: boolean;
  /** Everything below this y is footer on pleading paper; null elsewhere. */
  footerCeilingY: number | null;
  watermark: ReadonlySet<number>;
  /** Nothing at or below this y is a running head: it sits on a numbered line. */
  headerFloorY: number | null;
}

/**
 * Header and footer detection is switched OFF on a condensed sheet, and that is
 * the right trade rather than a gap.
 *
 * Both tests here measure against the edges of the PAPER. On a 4-up sheet the
 * paper's top band is the first line of the two upper mini-pages and its bottom
 * band is the last line of the two lower ones — all four of them testimony. The
 * repetition test is no safer: "Page 43 line one" normalises to the same string
 * as "Page 47 line one", so every mini-page's opening line looks like a running
 * head. Losing a line of a deposition to a false positive is far worse than
 * copying a header that a condensed sheet rarely carries in the first place.
 *
 * On ordinary pages, three tests in falling order of strength: below the
 * pleading footer ceiling is footer by the format itself (line 28 is the last
 * place body text can live); inside the strict band, text that repeats, or at
 * the paper's edge is shared with another page or has a running foot's form; and on pages with NO line-number column, text that REPEATS across
 * pages is footer a little beyond the strict band too — a multi-line footer
 * title's first line straddles that boundary on real filings. The wide rescue
 * is footer-side only (see WIDE_FRACTION) and stays off wherever a column
 * gives the exact structural answer: digit-blind normalisation makes numbered
 * lines look alike page after page, and the last body line must not be lost
 * to that.
 */
function bandRole(item: PositionedItem, rules: RoleRules): TextRole | null {
  if (rules.multiUp) return null;
  const y = centerY(item.box);
  if (rules.footerCeilingY !== null) {
    if (y < rules.footerCeilingY) return 'footer';
    if (inWideFooterBand(y, rules.size)) return null;
  }
  const repeats = rules.repeated.has(normalizeBandText(item.item.str));
  if (inHeaderBand(y, rules.size)) return headerRole(item, y, repeats, rules);
  if (inFooterBand(y, rules.size)) return anchored('footer', item, y, repeats, rules);
  if (repeats && inWideFooterBand(y, rules.size)) return 'footer';
  return null;
}

function headerRole(
  item: PositionedItem,
  y: number,
  repeats: boolean,
  rules: RoleRules
): TextRole | null {
  const numbered = rules.headerFloorY !== null && y <= rules.headerFloorY;
  return numbered ? null : anchored('header', item, y, repeats, rules);
}

/**
 * In the strict band a role needs proof. Repetition across the document is
 * proof anywhere in it. At the paper's edge the same text on one other page
 * is enough, and so is a running foot's form (band-furniture.ts). Sitting at
 * the edge is not: that is where a half-inch margin puts the first page's
 * attorney name.
 */
function anchored(
  role: 'header' | 'footer',
  item: PositionedItem,
  y: number,
  repeats: boolean,
  rules: RoleRules
): TextRole | null {
  if (repeats) return role;
  if (!inEdgeBand(y, rules.size)) return null;
  const text = item.item.str;
  return isSharedBandText(text, rules.shared) || isBandFurniture(role, text) ? role : null;
}

function roleOf(item: PositionedItem, rules: RoleRules): TextRole {
  // Before every other rule: it lies over the whole page, bands and margins included.
  if (rules.watermark.has(item.itemIndex)) return 'watermark';
  if (rules.lineIndices.has(item.itemIndex)) return 'line-number';
  if (rules.numberIndices.has(item.itemIndex)) return 'page-number';
  const band = bandRole(item, rules);
  // A transcript's number at the top right is never part of a quote.
  if (rules.topNumberIndices.has(item.itemIndex)) return band ?? 'header';
  if (band !== null && looksLikeBates(item.item.str)) return 'stamp';
  return band ?? 'body';
}

/**
 * A condensed sheet's own "page number" is the first mini-page printed on it –
 * read straight off the paper, so it is believed outright. Everything else is
 * a candidate until the neighbouring pages have been read (see the engine).
 */
function sheetNumberOf(plan: RegionPlan): PrintedNumber | null {
  const first = plan.regions[0];
  const mini = first === undefined ? undefined : plan.numbers.get(first);
  if (plan.regions.length <= 1 || mini === undefined) return null;
  return { value: mini, confidence: 'high', band: null, itemIndices: [] };
}

function rulesFor(
  input: PageInput,
  columns: readonly LineNumberColumn[],
  plan: RegionPlan,
  printed: PrintedNumber,
  context: DocumentContext | undefined,
  watermark: ReadonlySet<number>
): RoleRules {
  const multiUp = plan.regions.length > 1;
  const foot = printed.band === 'top' ? [] : printed.itemIndices;
  return {
    lineIndices: lineNumberIndices(columns),
    numberIndices: new Set([...plan.numberIndices, ...foot]),
    topNumberIndices: new Set(printed.band === 'top' ? printed.itemIndices : []),
    size: input.size,
    repeated: context?.repeatedBandText ?? new Set<string>(),
    shared: context?.sharedBandText ?? new Set<string>(),
    watermark,
    multiUp,
    footerCeilingY: multiUp ? null : footerCeilingOf(columns, input.size),
    headerFloorY: multiUp ? null : headerFloorOf(columns),
  };
}

/**
 * `settled` is what the neighbouring pages have confirmed or refused; without
 * it the page is judged on its own.
 */
export function classifyPage(
  input: PageInput,
  context?: DocumentContext,
  settled?: Settled
): ClassifiedPage {
  const positioned = positionItems(input.items);
  const columns = findLineNumberColumns(positioned, input.size);
  const plan = planRegions(columns, positioned, input.size);
  const sheet = sheetNumberOf(plan);
  const numberCandidates =
    sheet === null ? pageNumberCandidates(positioned, input.size, input.page, columns) : [];
  const printed = sheet ?? settled?.printed ?? printedNumberAlone(numberCandidates, input.page);
  const watermark = settled?.watermark ?? new Set<number>();
  const rules = rulesFor(input, columns, plan, printed, context, watermark);

  const roles = new Map<number, TextRole>(
    positioned.map((item) => [item.itemIndex, roleOf(item, rules)])
  );

  return {
    classification: {
      page: input.page,
      items: [...roles].map(([itemIndex, role]) => ({ itemIndex, role })),
      printedPageNumber: printed.value,
      printedNumberConfidence: printed.confidence,
      printedNumberBand: printed.band,
      lineNumberColumns: columns.map(({ xMin, xMax, quadrant }) => ({ xMin, xMax, quadrant })),
    },
    size: input.size,
    positioned,
    columns,
    roles,
    regions: plan.regions,
    plan,
    numberCandidates,
  };
}

/** The mini-page a classified item belongs to. */
export function regionOf(page: ClassifiedPage, item: PositionedItem): Quadrant {
  const multiUp = page.regions.length > 1;
  return quadrantForPoint(centerX(item.box), centerY(item.box), page.size, multiUp);
}
