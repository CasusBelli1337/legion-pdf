/**
 * Which resource names one content stream uses, by resource category.
 *
 * A page draws a resource only by naming it to an operator: `/F1 12 Tf` (a
 * font), `/Im0 Do` (a picture or reusable graphic), `/GS0 gs`, `/CS0 cs`,
 * `/P0 scn`, `/Sh0 sh`, `/OC /L1 BDC`. Every name operand of those operators
 * counts, which keeps a little more than needed (a colour family like
 * `/DeviceRGB`) and never less – one dropped by mistake changes what the page
 * shows. Marked content is the exception (`TAGGED`): what an entry kept by
 * mistake costs there is another page's words.
 */

import { PDFName } from 'pdf-lib';
import type { StreamToken } from '../edit/content-lexer';
import { tokensSteppingImages, type ComponentsOf } from './scrub-resources-inline';

export type ResourceCategory =
  'Font' | 'XObject' | 'ExtGState' | 'ColorSpace' | 'Pattern' | 'Shading' | 'Properties';

export const RESOURCE_CATEGORIES: readonly ResourceCategory[] = [
  'Font',
  'XObject',
  'ExtGState',
  'ColorSpace',
  'Pattern',
  'Shading',
  'Properties',
];

const CATEGORY_OF: Readonly<Record<string, ResourceCategory>> = {
  Tf: 'Font',
  Do: 'XObject',
  gs: 'ExtGState',
  cs: 'ColorSpace',
  CS: 'ColorSpace',
  scn: 'Pattern',
  SCN: 'Pattern',
  sh: 'Shading',
  BDC: 'Properties',
  DP: 'Properties',
};

/**
 * `/Span /Props BDC`: the first name is only a tag, and the property list may be
 * written out there and then (`/Span << /MCID 0 >> BDC`), names and all. Counting
 * those kept a property list of the same name, which only a page left out used –
 * with the text it stands for (/ActualText) – in a file made without that page.
 */
const TAGGED = new Set(['BDC', 'DP']);

/** Keyword values the lexer reports as operators. */
const KEYWORDS = new Set(['true', 'false', 'null']);

export type UsedNames = Map<ResourceCategory, Set<string>>;

export interface ContentNames {
  used: UsedNames;
  /** The stream paints inline images, whose `/CS` may name any colour space resource. */
  inlineImages: boolean;
}

/**
 * A name token as a dictionary key would read. pdf-lib undoes `#xx` escapes
 * only in upper-case hex, so a key parsed from a file can still hold `#2f`
 * literally; both readings are returned and either one keeps the entry.
 */
export function nameReadings(raw: string): string[] {
  const library = PDFName.of(raw).decodeText();
  const standard = raw.replace(/#([0-9A-Fa-f]{2})/g, (_match, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16))
  );
  return library === standard ? [library] : [library, standard];
}

export function addUsed(
  used: UsedNames,
  category: ResourceCategory,
  names: Iterable<string>
): void {
  const set = used.get(category) ?? new Set<string>();
  for (const name of names) set.add(name);
  used.set(category, set);
}

/** The property list a marked-content operator names; nothing when it is written on the spot. */
function propertyList(
  content: Uint8Array,
  operator: StreamToken,
  operands: readonly StreamToken[]
): readonly StreamToken[] {
  const last = operands.at(-1);
  if (last === undefined) return [];
  // The lexer steps over `<<` and `>>`. A comment in between may hold anything.
  const between = Buffer.from(content.subarray(last.end, operator.start)).toString('latin1');
  return between.replace(/%[^\r\n]*/g, '').includes('>>') ? [] : [last];
}

function record(used: UsedNames, operator: string, operands: readonly StreamToken[]): void {
  const category = CATEGORY_OF[operator];
  if (category === undefined) return;
  const names = operands.filter((token) => token.kind === 'name');
  addUsed(
    used,
    category,
    names.flatMap((token) => nameReadings(token.text))
  );
}

/**
 * The names one content stream uses, by category; null when the stream cannot
 * be read with certainty (an inline image whose end cannot be proved).
 */
export function namesInContent(
  content: Uint8Array,
  componentsOf: ComponentsOf
): ContentNames | null {
  const stepped = tokensSteppingImages(content, componentsOf);
  if (stepped === null) return null;
  const used: UsedNames = new Map();
  let operands: StreamToken[] = [];
  for (const token of stepped.tokens) {
    if (token.kind !== 'operator' || KEYWORDS.has(token.text)) {
      operands.push(token);
      continue;
    }
    const named = TAGGED.has(token.text) ? propertyList(content, token, operands) : operands;
    record(used, token.text, named);
    operands = [];
  }
  return { used, inlineImages: stepped.inlineImages > 0 };
}
