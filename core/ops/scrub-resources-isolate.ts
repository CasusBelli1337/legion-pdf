/**
 * The fallback for a page whose drawing instructions cannot be read with
 * certainty (an inline picture whose end cannot be proved, an operator the
 * reader does not know). Leaving its resources whole kept a removed page's
 * pictures and text in the file when the pages shared one dictionary.
 *
 * No parsing is needed here: every `/Name` token anywhere in the page's
 * decoded instructions is taken as used. That over-counts (a name inside
 * picture data or a string is kept too), which is the safe direction: nothing
 * the page draws can go missing, and nothing named only by other pages stays.
 * Graphics that borrow the page's dictionary (a form, pattern, Type 3 font,
 * soft mask or note appearance with none of its own, or one pointing at the
 * very same dictionary) are scanned the same way and pointed at the page's new
 * dictionary. Only when the instructions cannot even be decoded is the page
 * left exactly as it was – the caller refuses then.
 */

import { PDFDict, PDFName, PDFStream } from 'pdf-lib';
import type { PDFContext, PDFObject, PDFPageLeaf } from 'pdf-lib';
import { decodedStream } from './scrub-content';
import { spaceComponents, type ComponentsOf } from './scrub-resources-image';
import { tokensUntilUncertain } from './scrub-resources-inline';
import { appearanceStreams } from './scrub-resources-appearances';
import { trimmedResources, unusedEntries } from './scrub-resources-build';
import { RESOURCE_CATEGORIES, nameReadings } from './scrub-resources-names';
import { pageContentBytes, type Scope } from './scrub-resources-walk';

export type Isolation = 'isolated' | 'undecodable' | 'nothing-to-do';

/** A name token: `/` then anything up to a delimiter or white space. */
const NAME_TOKEN = /\/([^\s/[\]()<>{}%]*)/g;

function addRawNames(bytes: Uint8Array, into: Set<string>): void {
  const text = Buffer.from(bytes).toString('latin1');
  for (const match of text.matchAll(NAME_TOKEN)) {
    for (const reading of nameReadings(match[1] ?? '')) into.add(reading);
  }
}

/**
 * Every name the instructions may use. Where the stream reads with certainty
 * only real name tokens count – a name spelled inside a string, a comment or
 * proved picture data is not one (R4-C2). From the first place that cannot be
 * read with certainty on, every `/Name` in the bytes counts: over-counting is
 * the safe direction there.
 */
function addTokens(bytes: Uint8Array, into: Set<string>, componentsOf: ComponentsOf): void {
  const read = tokensUntilUncertain(bytes, componentsOf);
  for (const token of read.tokens) {
    if (token.kind !== 'name') continue;
    for (const reading of nameReadings(token.text)) into.add(reading);
  }
  if (read.uncertainFrom !== null) addRawNames(bytes.subarray(read.uncertainFrom), into);
}

/** Colour-space components by name, from the shared dictionary (for picture sizes). */
function componentsFrom(context: PDFContext, shared: PDFDict): ComponentsOf {
  const spaces = context.lookup(shared.get(PDFName.of('ColorSpace')));
  return (name) => {
    if (!(spaces instanceof PDFDict)) return undefined;
    const readings = new Set(nameReadings(name));
    const entry = spaces.entries().find(([key]) => readings.has(key.decodeText()));
    return entry === undefined ? undefined : spaceComponents(context, entry[1]);
  };
}

interface Borrower {
  /** Where /Resources would be set: the stream's dictionary, or a Type 3 font. */
  holder: PDFDict;
  streams: PDFStream[];
}

function charProcs(context: PDFContext, font: PDFDict): PDFStream[] {
  const procs = context.lookup(font.get(PDFName.of('CharProcs')));
  if (!(procs instanceof PDFDict)) return [];
  return procs
    .values()
    .map((value) => context.lookup(value))
    .filter((value): value is PDFStream => value instanceof PDFStream);
}

/** The graphic behind one resource entry, if it draws with instructions of its own. */
function drawingOf(context: PDFContext, value: PDFObject | undefined): Borrower | null {
  const object = context.lookup(value);
  if (object instanceof PDFStream) return { holder: object.dict, streams: [object] };
  if (!(object instanceof PDFDict)) return null;
  const subtype = object.lookup(PDFName.of('Subtype'));
  if (subtype instanceof PDFName && subtype.decodeText() === 'Type3') {
    return { holder: object, streams: charProcs(context, object) };
  }
  const mask = context.lookup(object.get(PDFName.of('SMask')));
  const group = mask instanceof PDFDict ? context.lookup(mask.get(PDFName.of('G'))) : undefined;
  return group instanceof PDFStream ? { holder: group.dict, streams: [group] } : null;
}

/** It draws with the page's dictionary: it has none of its own, or the very same one. */
function borrows(context: PDFContext, borrower: Borrower, shared: PDFDict): boolean {
  const own = context.lookup(borrower.holder.get(PDFName.Resources));
  return own === undefined || own === shared;
}

/** The used entries named so far whose graphics borrow the page's dictionary. */
function borrowersNamed(context: PDFContext, shared: PDFDict, names: Set<string>): Borrower[] {
  return RESOURCE_CATEGORIES.flatMap((category) => {
    const dict = context.lookup(shared.get(PDFName.of(category)));
    if (!(dict instanceof PDFDict)) return [];
    return dict
      .entries()
      .filter(([key]) => names.has(key.decodeText()))
      .map(([, value]) => drawingOf(context, value))
      .filter((found): found is Borrower => found !== null && borrows(context, found, shared));
  });
}

interface Scan {
  names: Set<string>;
  /** Graphics that draw with the page's dictionary: they move to the page's new one. */
  holders: PDFDict[];
}

/** Decodes and reads every stream waiting; false when one cannot be decoded. */
function drain(
  pending: PDFStream[],
  seen: Set<PDFStream>,
  names: Set<string>,
  componentsOf: ComponentsOf
): boolean {
  for (let stream = pending.pop(); stream !== undefined; stream = pending.pop()) {
    if (seen.has(stream)) continue;
    seen.add(stream);
    const bytes = decodedStream(stream);
    if (bytes === null) return false;
    addTokens(bytes, names, componentsOf);
  }
  return true;
}

/** Every name the page and what borrows its dictionary may use; null when something cannot be decoded. */
function namesNamed(context: PDFContext, node: PDFPageLeaf, shared: PDFDict): Scan | null {
  const content = pageContentBytes(context, node);
  if (content === null) return null;
  const names = new Set<string>();
  const componentsOf = componentsFrom(context, shared);
  addTokens(content, names, componentsOf);
  const appearances = appearanceStreams(context, node).filter(
    (stream) => context.lookup(stream.dict.get(PDFName.Resources)) === shared
  );
  const scan: Scan = { names, holders: appearances.map((stream) => stream.dict) };
  const pending = [...appearances];
  const seen = new Set<PDFStream>();
  const known = new Set<PDFDict>(scan.holders);
  for (;;) {
    if (!drain(pending, seen, names, componentsOf)) return null;
    const fresh = borrowersNamed(context, shared, names).filter(
      (found) => !known.has(found.holder)
    );
    if (fresh.length === 0) return scan;
    for (const found of fresh) {
      known.add(found.holder);
      scan.holders.push(found.holder);
      pending.push(...found.streams);
    }
  }
}

function scopeNaming(resources: PDFDict, names: Set<string>): Scope {
  const used = new Map(RESOURCE_CATEGORIES.map((category) => [category, names]));
  return { resources, used, allColourSpaces: false, owners: new Set() };
}

/**
 * Gives an unreadable page a private dictionary holding only the entries some
 * name token in its instructions (or in what borrows its dictionary) names.
 */
export function isolatePageResources(context: PDFContext, node: PDFPageLeaf): Isolation {
  let shared: PDFDict | undefined;
  try {
    shared = node.Resources();
  } catch {
    return 'undecodable';
  }
  if (shared === undefined) return 'nothing-to-do';
  const scan = namesNamed(context, node, shared);
  if (scan === null) return 'undecodable';
  const { dict } = trimmedResources(context, scopeNaming(shared, scan.names));
  node.set(PDFName.Resources, dict);
  for (const holder of scan.holders) {
    if (context.lookup(holder.get(PDFName.Resources)) === shared)
      holder.set(PDFName.Resources, dict);
  }
  return 'isolated';
}

/** Entries of an unreadable page's dictionary that no name token in its instructions names. */
export function unnamedEntries(context: PDFContext, node: PDFPageLeaf): number {
  const resources = node.Resources();
  if (resources === undefined) return 0;
  const scan = namesNamed(context, node, resources);
  if (scan === null) return 0;
  return unusedEntries(context, scopeNaming(resources, scan.names));
}
