/**
 * What "Remove hidden information" removes on every run, whatever is ticked:
 * nothing here shows on a page, so nobody would want it kept.
 *
 *   unused fonts and search indexes  – never drawn, never shown;
 *   resources a page never draws     – a graphic or pattern listed and never
 *                                      painted holds text no reader sees;
 *   alternate versions of pictures   – a viewer shows the main picture;
 *   comments in drawing instructions – `% …` lines no viewer shows, which
 *                                      anyone can read from the file.
 *
 * Anything that could not be read for these is named, never passed over.
 */

import type { PDFDocument } from 'pdf-lib';
import { pagesPhrase } from '@shared/page-phrase';
import { trimFormResources } from './form-resources';
import { dropImageAlternates, stripContentComments } from './scrub-content-comments';
import { trimPageResources } from './scrub-resources';
import { removeSearchIndex, removeUnusedFonts } from './scrub-structure-items';

export interface AlwaysRemoved {
  cleared: string[];
  /** "Could not check" lines, with page numbers. */
  unchecked: string[];
}

function counted(label: string, count: number): string[] {
  return count > 0 ? [`${label} (${count})`] : [];
}

function pagesNote(reason: string, pages: readonly number[]): string[] {
  return pages.length > 0 ? [`${reason} (${pagesPhrase(pages)})`] : [];
}

/** Resources no page draws with; the pages that could not be read exactly are named. */
function unusedResources(document: PDFDocument): AlwaysRemoved {
  const trim = trimPageResources(document);
  return {
    cleared: counted('Pictures, fonts and graphics listed but never drawn', trim.entriesDropped),
    unchecked: [
      ...pagesNote(
        'drawing instructions that could not be read exactly – only what they name was kept',
        trim.isolatedPages
      ),
      ...pagesNote(
        'drawing instructions that could not be read – the pictures and fonts listed were kept',
        trim.unparsedPages
      ),
    ],
  };
}

/** Removed on every run. Comments go last: nothing draws on a page after them. */
export function removeAlways(document: PDFDocument): AlwaysRemoved {
  const resources = unusedResources(document);
  const alternates = dropImageAlternates(document);
  const comments = stripContentComments(document);
  return {
    cleared: [
      ...counted('Fonts nothing on the pages uses', removeUnusedFonts(document)),
      ...counted('Search indexes', removeSearchIndex(document)),
      ...resources.cleared,
      ...counted('Form fonts and pictures no field uses', trimFormResources(document)),
      ...counted('Alternate versions of pictures', alternates),
      ...counted('Notes hidden in the drawing instructions', comments.commentsRemoved),
    ],
    unchecked: [
      ...resources.unchecked,
      ...pagesNote(
        'drawing instructions that could not be read for hidden notes – left as they were',
        comments.couldNotCheckPages
      ),
    ],
  };
}
