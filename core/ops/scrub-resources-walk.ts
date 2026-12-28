/**
 * Following a page's drawing into everything it draws with: the reusable
 * graphics (form XObjects) it stamps down, the tiling patterns it paints with,
 * the Type 3 fonts whose glyphs are little drawings, and the soft masks its
 * graphics states apply. Each has drawing instructions of its own that name
 * resources too – in a dictionary of its own when it carries one, otherwise
 * in the dictionary of whatever draws it.
 *
 * An owner with its own dictionary gets its own scope, read once for the whole
 * document: what it uses does not depend on which page draws it, so it can be
 * trimmed by its own instructions alone. Anything that cannot be read with
 * certainty makes the page that draws it unreadable.
 */

import { PDFArray, PDFDict, PDFName, PDFStream } from 'pdf-lib';
import type { PDFContext, PDFDocument, PDFObject, PDFPageLeaf } from 'pdf-lib';
import { Turn } from '../streams/turn';
import { decodedStream } from './scrub-content';
import { appearanceStreams } from './scrub-resources-appearances';
import { spaceComponents } from './scrub-resources-image';
import {
  addUsed,
  nameReadings,
  namesInContent,
  type ResourceCategory,
  type UsedNames,
} from './scrub-resources-names';

export interface Scope {
  resources: PDFDict;
  used: UsedNames;
  /** Inline images were painted: their `/CS` can name any colour space here. */
  allColourSpaces: boolean;
  /** Owners with a dictionary of their own that this scope's instructions draw. */
  owners: Set<OwnerScope>;
}

export interface OwnerScope {
  /** Where the owner's /Resources entry lives: a stream's dictionary, or a Type 3 font. */
  holder: PDFDict;
  scope: Scope;
  readable: boolean;
}

export interface PageScan {
  /** 1-based. */
  page: number;
  /** Undefined when the page has no resources at all: nothing to trim. */
  scope?: Scope;
  readable: boolean;
}

export interface DocumentScan {
  pages: PageScan[];
  owners: OwnerScope[];
}

interface Owner {
  key: PDFObject;
  holder: PDFDict;
  /** Its instruction streams, decoded only when read: an owner already read is not decoded again. */
  read: () => (Uint8Array | null)[];
}

interface Walk {
  context: PDFContext;
  owners: Map<PDFObject, OwnerScope>;
  /** Owners without a dictionary of their own being read right now: a loop guard. */
  borrowing: Set<PDFObject>;
}

/** Reusable graphics nest; past this the page is called unreadable rather than guessed at. */
const MAX_DEPTH = 24;

/** Decoded bytes (in-memory streams included, see decodedStream), or null. */
function streamBytes(object: PDFObject | undefined): Uint8Array | null {
  return object instanceof PDFStream ? decodedStream(object) : null;
}

/** Parts of one logical stream, joined with a line break; null if any part is unreadable. */
function joined(parts: readonly (Uint8Array | null)[]): Uint8Array | null {
  if (parts.some((part) => part === null)) return null;
  const present = parts as readonly Uint8Array[];
  const bytes = new Uint8Array(present.reduce((sum, part) => sum + part.length + 1, 0));
  let at = 0;
  for (const part of present) {
    bytes.set(part, at);
    bytes[at + part.length] = 0x0a;
    at += part.length + 1;
  }
  return bytes;
}

/** A page's instructions, every part decoded and joined; null when a part cannot be decoded. */
export function pageContentBytes(context: PDFContext, node: PDFPageLeaf): Uint8Array | null {
  const contents = context.lookup(node.get(PDFName.Contents));
  if (contents === undefined) return new Uint8Array();
  const parts = contents instanceof PDFArray ? contents.asArray() : [contents];
  return joined(parts.map((part) => streamBytes(context.lookup(part))));
}

function nameAt(dict: PDFDict, key: string): string {
  const value = dict.lookup(PDFName.of(key));
  return value instanceof PDFName ? value.decodeText() : '';
}

function streamOwner(stream: PDFStream): Owner {
  return { key: stream, holder: stream.dict, read: () => [streamBytes(stream)] };
}

function type3Owners(context: PDFContext, font: PDFObject): Owner[] {
  if (!(font instanceof PDFDict) || nameAt(font, 'Subtype') !== 'Type3') return [];
  const procs = context.lookup(font.get(PDFName.of('CharProcs')));
  const glyphs = procs instanceof PDFDict ? procs.values() : [];
  return [
    {
      key: font,
      holder: font,
      read: () => glyphs.map((glyph) => streamBytes(context.lookup(glyph))),
    },
  ];
}

/** A soft mask's transparency group: a form drawn to make the mask. */
function softMaskOwners(context: PDFContext, state: PDFObject): Owner[] {
  const mask =
    state instanceof PDFDict ? context.lookup(state.get(PDFName.of('SMask'))) : undefined;
  const group = mask instanceof PDFDict ? context.lookup(mask.get(PDFName.of('G'))) : undefined;
  return group instanceof PDFStream ? [streamOwner(group)] : [];
}

type OwnersOf = (context: PDFContext, object: PDFObject) => Owner[];

/** The categories whose entries can carry drawing instructions of their own. */
const OWNERS_OF: Partial<Record<ResourceCategory, OwnersOf>> = {
  XObject: (_context, object) =>
    object instanceof PDFStream && nameAt(object.dict, 'Subtype') === 'Form'
      ? [streamOwner(object)]
      : [],
  // Only a tiling pattern is a stream; a shading pattern is a plain dictionary.
  Pattern: (_context, object) => (object instanceof PDFStream ? [streamOwner(object)] : []),
  Font: type3Owners,
  ExtGState: softMaskOwners,
};

function newScope(resources: PDFDict): Scope {
  return { resources, used: new Map(), allColourSpaces: false, owners: new Set() };
}

function categoryDict(
  context: PDFContext,
  resources: PDFDict,
  category: string
): PDFDict | undefined {
  const dict = context.lookup(resources.get(PDFName.of(category)));
  return dict instanceof PDFDict ? dict : undefined;
}

/** The objects behind the used names of one category. */
function usedObjects(
  context: PDFContext,
  scope: Scope,
  category: ResourceCategory,
  names: Set<string>
): PDFObject[] {
  const dict = categoryDict(context, scope.resources, category);
  const objects: PDFObject[] = [];
  for (const [key, value] of dict?.entries() ?? []) {
    const object = names.has(key.decodeText()) ? context.lookup(value) : undefined;
    if (object !== undefined) objects.push(object);
  }
  return objects;
}

function componentsIn(context: PDFContext, scope: Scope, name: string): number | undefined {
  const spaces = categoryDict(context, scope.resources, 'ColorSpace');
  const readings = new Set(nameReadings(name));
  const entry = spaces?.entries().find(([key]) => readings.has(key.decodeText()));
  return entry === undefined ? undefined : spaceComponents(context, entry[1]);
}

function walkContent(walk: Walk, content: Uint8Array | null, scope: Scope, depth: number): boolean {
  if (content === null || depth > MAX_DEPTH) return false;
  const names = namesInContent(content, (name) => componentsIn(walk.context, scope, name));
  if (names === null) return false;
  for (const [category, used] of names.used) addUsed(scope.used, category, used);
  if (names.inlineImages) scope.allColourSpaces = true;
  for (const [category, used] of names.used) {
    const ownersOf = OWNERS_OF[category];
    if (ownersOf === undefined) continue;
    for (const object of usedObjects(walk.context, scope, category, used)) {
      const owners = ownersOf(walk.context, object);
      if (!owners.every((owner) => walkOwner(walk, owner, scope, depth + 1))) return false;
    }
  }
  return true;
}

/** An owner without a dictionary of its own names things in the scope that draws it. */
function walkBorrowing(walk: Walk, owner: Owner, scope: Scope, depth: number): boolean {
  if (walk.borrowing.has(owner.key)) return true;
  walk.borrowing.add(owner.key);
  const readable = owner.read().every((content) => walkContent(walk, content, scope, depth));
  walk.borrowing.delete(owner.key);
  return readable;
}

function walkOwner(walk: Walk, owner: Owner, scope: Scope, depth: number): boolean {
  const own = walk.context.lookup(owner.holder.get(PDFName.Resources));
  if (!(own instanceof PDFDict)) return walkBorrowing(walk, owner, scope, depth);
  let state = walk.owners.get(owner.key);
  if (state === undefined) {
    // Registered before reading, so an owner that draws itself again stops here.
    const fresh: OwnerScope = { holder: owner.holder, scope: newScope(own), readable: true };
    walk.owners.set(owner.key, fresh);
    fresh.readable = owner
      .read()
      .every((content) => walkContent(walk, content, fresh.scope, depth));
    state = fresh;
  }
  scope.owners.add(state);
  return state.readable;
}

/**
 * The page's notes and form fields draw with resources of their own. One that
 * cannot be read keeps its dictionary whole, which only matters when that
 * dictionary is the page's own: then the page counts as unreadable too.
 */
function appearancesReadable(walk: Walk, node: PDFPageLeaf, scope: Scope): boolean {
  return appearanceStreams(walk.context, node).every((stream) => {
    const held = walk.context.lookup(stream.dict.get(PDFName.Resources));
    return walkOwner(walk, streamOwner(stream), scope, 0) || held !== scope.resources;
  });
}

function scanPage(walk: Walk, node: PDFPageLeaf, page: number): PageScan {
  let resources: PDFDict | undefined;
  try {
    resources = node.Resources();
  } catch {
    return { page, readable: false };
  }
  if (resources === undefined) {
    const readable = appearancesReadable(walk, node, newScope(walk.context.obj({})));
    return { page, readable };
  }
  const scope = newScope(resources);
  const readable = walkContent(walk, pageContentBytes(walk.context, node), scope, 0);
  return { page, scope, readable: appearancesReadable(walk, node, scope) && readable };
}

/** The owner scopes a scope draws, directly or through other owners. */
export function ownersReachedFrom(scope: Scope): Set<OwnerScope> {
  const reached = new Set<OwnerScope>();
  const pending = [...scope.owners];
  for (let owner = pending.pop(); owner !== undefined; owner = pending.pop()) {
    if (reached.has(owner)) continue;
    reached.add(owner);
    pending.push(...owner.scope.owners);
  }
  return reached;
}

/** One page read at each step, so a caller can let other work in between. */
function* scanSteps(document: PDFDocument): Generator<void, DocumentScan> {
  const walk: Walk = { context: document.context, owners: new Map(), borrowing: new Set() };
  const pages: PageScan[] = [];
  for (const [index, page] of document.getPages().entries()) {
    pages.push(scanPage(walk, page.node, index + 1));
    yield;
  }
  return { pages, owners: [...walk.owners.values()] };
}

/** Every page's scope and every owner scope reached, read once. */
export function scanDocument(document: PDFDocument): DocumentScan {
  const steps = scanSteps(document);
  let step = steps.next();
  while (step.done !== true) step = steps.next();
  return step.value;
}

/** The same scan, giving way between pages: reading 300 of them takes most of a second. */
export async function scanDocumentInTurns(document: PDFDocument): Promise<DocumentScan> {
  const steps = scanSteps(document);
  const turn = new Turn();
  let step = steps.next();
  while (step.done !== true) {
    await turn.giveWay();
    step = steps.next();
  }
  return step.value;
}
