/**
 * The document-structure lines of "Remove hidden information": bookmarks,
 * alternate text, link addresses, unused named destinations and page labels
 * (each counted for the checklist, then removed when ticked), and the two
 * that always go – Acrobat's embedded search index and fonts nothing draws
 * with.
 *
 * Every `…Count` / `…Findings` changes nothing. Every `remove…` mutates the
 * open document and returns how many it removed. Removal UNHOOKS: the save
 * sweep drops every object nothing reaches any more (scrub-reachable.ts), so
 * a removed bookmark's title, link's address or font's program is not in the
 * written file at all.
 *
 * Order matters for destinations: remove bookmarks and outward links first,
 * so the named destinations only they used are counted as unused.
 */

export { altTextFindings, removeAltText } from './scrub-items-alt-text';
export type { AltTextFindings } from './scrub-items-alt-text';
export { removeUnusedDestinations, unusedDestinations } from './scrub-items-dests';
export { removeUnusedFonts } from './scrub-items-fonts';
export { linkAddressCount, removeLinkAddresses } from './scrub-items-links';
export {
  bookmarkCount,
  pageLabelCount,
  removeBookmarks,
  removePageLabels,
  removeSearchIndex,
} from './scrub-items-outline';
