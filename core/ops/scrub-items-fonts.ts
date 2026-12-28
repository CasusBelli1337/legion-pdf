/**
 * Fonts a document lists but never draws with. A font program carries more
 * than letter shapes: a subset holds exactly the characters a deleted passage
 * used, and names, foundry notes and licence text ride along in its tables.
 *
 * A font is listed by name in a resource dictionary and used by a `Tf`
 * instruction naming it. One resource dictionary can serve many owners – pages
 * that share it, pages inheriting it from the page tree, graphics drawn on
 * several pages – so a font is dropped from a list only when NO owner of that
 * list names it. Anything that cannot be read for certain keeps its whole
 * list: an instruction stream whose compression is unknown, an encrypted file,
 * and the form defaults (/AcroForm /DR), which fields name in text settings
 * rather than in instructions.
 *
 * The entry is unhooked; the font object, its program and its descriptor are
 * dropped by the save sweep once nothing else lists them (scrub-reachable.ts).
 */

import { PDFDict, PDFName, PDFRef } from 'pdf-lib';
import type { PDFDocument, PDFObject } from 'pdf-lib';
import { tokenize } from '@core/edit';
import { contentOwners, type ContentOwner } from './scrub-items-owners';
import { reachableTags } from './scrub-reachable';

interface ListUse {
  names: Set<string>;
  /** Something that names fonts in this list could not be read. */
  unsure: boolean;
}

/** `/F#201` in an instruction stream is the font listed as "F 1". */
function decodeName(raw: string): string {
  return raw.replace(/#([0-9A-Fa-f]{2})/g, (_match, hex: string) =>
    String.fromCharCode(parseInt(hex, 16))
  );
}

/** Every font name a `Tf` instruction sets in one decoded stream. */
function fontNamesSet(content: Uint8Array): Set<string> {
  const names = new Set<string>();
  let operandName: string | null = null;
  for (const token of tokenize(content)) {
    if (token.kind === 'name') operandName ??= decodeName(token.text);
    if (token.kind !== 'operator') continue;
    if (token.text === 'Tf' && operandName !== null) names.add(operandName);
    operandName = null;
  }
  return names;
}

function fontList(owner: ContentOwner): PDFDict | undefined {
  return owner.resources?.lookupMaybe(PDFName.Font, PDFDict);
}

interface Usage {
  lists: Map<PDFDict, ListUse>;
  /** Names set by graphics that borrow their caller's resources: kept everywhere. */
  borrowed: Set<string>;
  /** A borrowing graphic could not be read: no list can be trimmed safely. */
  blind: boolean;
}

function recordBorrowed(usage: Usage, names: ReadonlySet<string> | null): void {
  if (names === null) usage.blind = true;
  for (const name of names ?? []) usage.borrowed.add(name);
}

function record(usage: Usage, owner: ContentOwner): void {
  const names = owner.content === null ? null : fontNamesSet(owner.content);
  if (!owner.ownResources) {
    recordBorrowed(usage, names);
    return;
  }
  const list = fontList(owner);
  if (list === undefined) {
    // Resources with no font list: some readers then look the name up in the
    // caller's list, so what it names is kept wherever it is listed.
    for (const name of names ?? []) usage.borrowed.add(name);
    return;
  }
  const use = usage.lists.get(list) ?? { names: new Set<string>(), unsure: false };
  if (names === null) use.unsure = true;
  for (const name of names ?? []) use.names.add(name);
  usage.lists.set(list, use);
}

/** The font list form fields draw their typed text with. Never trimmed. */
function formDefaults(document: PDFDocument): PDFDict | undefined {
  const form = document.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  return form?.lookupMaybe(PDFName.of('DR'), PDFDict)?.lookupMaybe(PDFName.Font, PDFDict);
}

/** One font object, however it is listed: by reference, or written in place. */
function identity(value: PDFObject): string | PDFObject {
  return value instanceof PDFRef ? value.tag : value;
}

function trim(list: PDFDict, use: ListUse, usage: Usage, dropped: Set<string | PDFObject>): void {
  for (const [key, value] of list.entries()) {
    const name = key.decodeText();
    if (use.names.has(name) || usage.borrowed.has(name)) continue;
    list.delete(key);
    dropped.add(identity(value));
  }
}

/** Dropped fonts something still reaches – another list, an ExtGState – are still in the file. */
function goneEntirely(
  document: PDFDocument,
  lists: readonly (PDFDict | undefined)[],
  dropped: ReadonlySet<string | PDFObject>
): number {
  const reached = reachableTags(document.context);
  const listed = new Set<string | PDFObject>();
  for (const list of lists) for (const value of list?.values() ?? []) listed.add(identity(value));
  return [...dropped].filter((font) =>
    typeof font === 'string' ? !reached.has(font) : !listed.has(font)
  ).length;
}

/**
 * Takes every font no instruction draws with off its resource list and returns
 * how many fonts left the document entirely (a font one list dropped but
 * another still uses is not counted: it is still in the file).
 */
export function removeUnusedFonts(document: PDFDocument): number {
  // An encrypted file's streams read as noise here: every font would look unused.
  if (document.context.trailerInfo.Encrypt !== undefined) return 0;
  const owners = contentOwners(document);
  const usage: Usage = { lists: new Map(), borrowed: new Set(), blind: false };
  for (const owner of owners) record(usage, owner);
  if (usage.blind) return 0;
  const defaults = formDefaults(document);
  const dropped = new Set<string | PDFObject>();
  for (const [list, use] of usage.lists) {
    if (!use.unsure && list !== defaults) trim(list, use, usage, dropped);
  }
  return goneEntirely(document, [...owners.map(fontList), defaults], dropped);
}
