/**
 * Deleting the `Do` that places a picture off the page stops it being drawn,
 * but the page's resources still name the picture, so its bytes would ride
 * along in the saved file. Once no page that shares those resources draws the
 * name any more, the entry goes too, and the save drops the picture itself
 * (scrub-reachable.ts) because nothing reaches it.
 */

import { PDFDict, PDFName } from 'pdf-lib';
import type { PDFDocument, PDFPage } from 'pdf-lib';
import { tokenize } from '../edit/content-lexer';
import { contentStreamsOf } from '../edit/page-resources';
import { joinStreams } from '../edit/remove-text-in-rect';
import { throwIfTooLarge } from '@core/streams/decode-capped';

function xobjectsOf(page: PDFPage): PDFDict | undefined {
  return page.node.Resources()?.lookupMaybe(PDFName.XObject, PDFDict);
}

/** Every name a page's own stream hands to `Do`. */
function namesDrawn(page: PDFPage, pageNumber: number, into: Set<string>): void {
  const tokens = tokenize(joinStreams(contentStreamsOf(page, pageNumber)).bytes);
  tokens.forEach((token, index) => {
    const previous = tokens[index - 1];
    if (token.kind === 'operator' && token.text === 'Do' && previous?.kind === 'name') {
      into.add(previous.text);
    }
  });
}

/**
 * Drops the named entries from the page's XObject resources when no page that
 * shares them still draws them. Returns how many went. A page that cannot be
 * read keeps every entry: dropping one it still uses would break that page.
 */
export function dropUnusedXObjects(
  document: PDFDocument,
  page: PDFPage,
  names: ReadonlySet<string>
): number {
  const xobjects = xobjectsOf(page);
  if (names.size === 0 || xobjects === undefined) return 0;
  const used = new Set<string>();
  try {
    document.getPages().forEach((other, index) => {
      if (xobjectsOf(other) === xobjects) namesDrawn(other, index + 1, used);
    });
  } catch (error) {
    throwIfTooLarge(error);
    return 0;
  }
  const unused = [...names].filter((name) => !used.has(name));
  for (const name of unused) xobjects.delete(PDFName.of(name));
  return unused.length;
}
