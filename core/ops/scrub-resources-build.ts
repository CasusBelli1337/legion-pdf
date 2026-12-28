/**
 * Building the resource dictionary a scope's instructions actually use, and
 * counting what the current one holds beyond that.
 *
 * Kept whatever the instructions say: `/ProcSet` (a list of names, nothing
 * else), the `DefaultGray`/`DefaultRGB`/`DefaultCMYK` colour spaces (a viewer
 * consults them whenever a device colour is set, without any name naming
 * them), and every colour space when inline images were painted (their `/CS`
 * can name one). Everything else stays only if a name in the instructions
 * names it, with the very same value, so every name still resolves to the
 * same object. Keys that are no resource category at all are dropped: no
 * viewer draws from them.
 */

import { PDFDict, PDFName, PDFPageTree } from 'pdf-lib';
import type { PDFContext, PDFDocument, PDFObject } from 'pdf-lib';
import { RESOURCE_CATEGORIES, type ResourceCategory } from './scrub-resources-names';
import type { Scope } from './scrub-resources-walk';

const KEPT_WHOLE = new Set(['ProcSet']);
const DEFAULT_SPACES = new Set(['DefaultGray', 'DefaultRGB', 'DefaultCMYK']);
const CATEGORIES = new Set<string>(RESOURCE_CATEGORIES);

function isCategory(key: string): key is ResourceCategory {
  return CATEGORIES.has(key);
}

function keeps(scope: Scope, category: ResourceCategory, name: string): boolean {
  if (scope.used.get(category)?.has(name) === true) return true;
  return category === 'ColorSpace' && (scope.allColourSpaces || DEFAULT_SPACES.has(name));
}

interface Partition {
  /** Top-level entries to write, category dictionaries already cut down. */
  entries: [PDFName, PDFObject][];
  dropped: number;
}

/** One category dictionary cut down to the used names; null when nothing in it is used. */
function keptCategory(
  context: PDFContext,
  scope: Scope,
  category: ResourceCategory,
  value: PDFObject
): { dict: PDFDict | null; dropped: number } {
  const original = context.lookup(value);
  if (!(original instanceof PDFDict)) return { dict: null, dropped: 1 };
  const kept = original.entries().filter(([key]) => keeps(scope, category, key.decodeText()));
  const dropped = original.entries().length - kept.length;
  if (kept.length === 0) return { dict: null, dropped };
  const dict = PDFDict.withContext(context);
  for (const [key, entry] of kept) dict.set(key, entry);
  return { dict, dropped };
}

function partition(context: PDFContext, scope: Scope): Partition {
  const result: Partition = { entries: [], dropped: 0 };
  for (const [key, value] of scope.resources.entries()) {
    const name = key.decodeText();
    if (KEPT_WHOLE.has(name)) {
      result.entries.push([key, value]);
      continue;
    }
    if (!isCategory(name)) {
      result.dropped += 1;
      continue;
    }
    const kept = keptCategory(context, scope, name, value);
    result.dropped += kept.dropped;
    if (kept.dict !== null) result.entries.push([key, kept.dict]);
  }
  return result;
}

/** How many entries the scope's dictionary holds that its instructions never use. */
export function unusedEntries(context: PDFContext, scope: Scope): number {
  return partition(context, scope).dropped;
}

/** A new direct dictionary holding only what the scope's instructions use. */
export function trimmedResources(
  context: PDFContext,
  scope: Scope
): { dict: PDFDict; dropped: number } {
  const { entries, dropped } = partition(context, scope);
  const dict = PDFDict.withContext(context);
  for (const [key, value] of entries) dict.set(key, value);
  return { dict, dropped };
}

/**
 * Gives every page its resources directly and takes them off the page-tree
 * nodes, where every page under a node could otherwise still reach them. A
 * page not trimmed keeps the very dictionary it inherited, only now held
 * itself, so it draws exactly as before.
 */
export function settleInheritedResources(document: PDFDocument): void {
  for (const page of document.getPages()) {
    if (page.node.get(PDFName.Resources) !== undefined) continue;
    const inherited = page.node.getInheritableAttribute(PDFName.Resources);
    if (inherited !== undefined) page.node.set(PDFName.Resources, inherited);
  }
  const root = document.catalog.Pages();
  root.delete(PDFName.Resources);
  root.traverse((node) => {
    if (node instanceof PDFPageTree) node.delete(PDFName.Resources);
  });
}
