/**
 * Notes that reach across pages: a reply on page 1 to a note on page 2, a
 * pop-up on page 1 belonging to a note on page 2, a tagged file whose
 * structure tree names a note on each page, and a kept note whose pop-up no
 * page lists. Every author and word is fictional.
 */

import { PDFDict, PDFHexString, PDFName, PDFString } from 'pdf-lib';
import type { PDFDocument, PDFPage, PDFRef } from 'pdf-lib';
import type { Planter } from './scrub-annots-rebuild.testkit';
import { annotate } from './scrub-plant.testkit';

export const NOTE_TEXT = 'ZQXPageTwoNoteText';
export const NOTE_POPUP = 'ZQXPageTwoPopupText';
export const POPUP_COPY = 'ZQXPopupCopyOnPageOne';
export const TAGGED_NOTE = 'ZQXTaggedPageTwoNote';
export const REPLY_TEXT = 'Agreed, see the schedule';
export const KEPT_NOTE = 'Plain note that stays';
export const KEPT_POPUP = 'Plain pop-up that stays';

const AUTHOR = PDFHexString.fromText('Daniel R. Ashford');

function note(document: PDFDocument, page: PDFPage, text: string): PDFRef {
  return annotate(document, page, {
    Subtype: 'Text',
    T: AUTHOR,
    Contents: PDFHexString.fromText(text),
  });
}

/** A pop-up for `owner`, listed on `page`, that points back at its note. */
function popupFor(document: PDFDocument, page: PDFPage, owner: PDFRef, text: string): PDFRef {
  const popup = annotate(document, page, {
    Subtype: 'Popup',
    Parent: owner,
    Contents: PDFString.of(text),
  });
  document.context.lookup(owner, PDFDict).set(PDFName.of('Popup'), popup);
  return popup;
}

/** Page 2 has a note with its pop-up; page 1 has a reply to it. */
export const plantReplyAcross: Planter = (document, [one, two]) => {
  const parent = note(document, two, NOTE_TEXT);
  popupFor(document, two, parent, NOTE_POPUP);
  annotate(document, one, {
    Subtype: 'Text',
    T: AUTHOR,
    IRT: parent,
    Contents: PDFString.of(REPLY_TEXT),
  });
};

/** Page 1 lists a pop-up (holding a copy of the text) whose note is on page 2. */
export const plantPopupAcross: Planter = (document, [one, two]) => {
  note(document, one, KEPT_NOTE);
  popupFor(document, one, note(document, two, NOTE_TEXT), POPUP_COPY);
};

/** A tagged file: the structure tree names the note on page 1 and the one on page 2. */
export const plantTaggedNotes: Planter = (document, [one, two]) => {
  const { context } = document;
  const element = (page: PDFPage, text: string): PDFRef => {
    const objr = context.obj({ Type: 'OBJR', Obj: note(document, page, text), Pg: page.ref });
    return context.register(context.obj({ S: 'Annot', K: [objr], Alt: PDFString.of('note') }));
  };
  const kids = [element(one, KEPT_NOTE), element(two, TAGGED_NOTE)];
  const root = context.obj({ Type: 'StructTreeRoot', K: kids });
  document.catalog.set(PDFName.of('StructTreeRoot'), context.register(root));
};

/** A note on page 1 whose pop-up no page lists: it belongs to the note and stays. */
export const plantUnlistedPopup: Planter = (document, [one]) => {
  const { context } = document;
  const owner = note(document, one, KEPT_NOTE);
  const popup = context.register(
    context.obj({
      Type: 'Annot',
      Subtype: 'Popup',
      Rect: [50, 50, 150, 100],
      Parent: owner,
      Contents: PDFString.of(KEPT_POPUP),
    })
  );
  context.lookup(owner, PDFDict).set(PDFName.of('Popup'), popup);
};
