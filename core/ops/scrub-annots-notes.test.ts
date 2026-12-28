/**
 * Notes on a removed page must not survive in the file through a note that
 * stayed: a reply, a pop-up, or the structure tree. Same method as the form
 * cases: real rebuild, cut, real save, forensic search, with a leak control.
 */

import { PDFArray, PDFDict, PDFName } from 'pdf-lib';
import type { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { cutOrphanAnnotations } from './scrub-annots';
import {
  NAME_VALUE,
  RADIO_OPTION,
  SECOND_BOX,
  SHARED_DEFAULT,
  SHARED_VALUE,
  plantNestedFields,
  plantRadio,
  plantSharedField,
} from './scrub-annots-forms.testkit';
import {
  KEPT_NOTE,
  KEPT_POPUP,
  NOTE_POPUP,
  NOTE_TEXT,
  POPUP_COPY,
  REPLY_TEXT,
  TAGGED_NOTE,
  plantPopupAcross,
  plantReplyAcross,
  plantTaggedNotes,
  plantUnlistedPopup,
} from './scrub-annots-notes.testkit';
import {
  annotsOf,
  dictAt,
  entry,
  firstAnnot,
  keepPages,
  keepPagesUncut,
  rebuildKeeping,
  reopen,
  sizeAt,
  textAt,
  threePages,
} from './scrub-annots-rebuild.testkit';
import { CLEAN_STRUCTURE, fileStructure, forensicHits } from './scrub-forensics.testkit';

describe('notes that reach a removed page', () => {
  it('a reply on a kept page loses the note it answered, and keeps working', async () => {
    const source = await threePages(plantReplyAcross);
    expect(forensicHits(await keepPagesUncut(source, [1]), NOTE_TEXT)).toBeGreaterThan(0);

    const { bytes, cut } = await keepPages(source, [1]);
    expect(cut).toEqual({ annotationsCut: 2, fieldsDropped: 0 });
    expect(forensicHits(bytes, NOTE_TEXT)).toBe(0);
    expect(forensicHits(bytes, NOTE_POPUP)).toBe(0);
    const document = await reopen(bytes);
    const reply = firstAnnot(document, 1);
    expect(annotsOf(document, 1)).toHaveLength(1);
    expect(reply.has(PDFName.of('IRT'))).toBe(false);
    expect(textAt(document, reply, 'Contents')).toBe(REPLY_TEXT);
  });

  it('a pop-up on a kept page whose note was removed goes with its note', async () => {
    const source = await threePages(plantPopupAcross);
    const leaked = await keepPagesUncut(source, [1]);
    expect(forensicHits(leaked, NOTE_TEXT)).toBeGreaterThan(0);

    const { bytes, cut } = await keepPages(source, [1]);
    expect(cut).toEqual({ annotationsCut: 2, fieldsDropped: 0 });
    expect(forensicHits(bytes, NOTE_TEXT)).toBe(0);
    expect(forensicHits(bytes, POPUP_COPY)).toBe(0);
    const document = await reopen(bytes);
    expect(annotsOf(document, 1)).toHaveLength(1);
    expect(textAt(document, firstAnnot(document, 1), 'Contents')).toBe(KEPT_NOTE);
  });

  it('the structure tree loses the removed note and keeps the kept one', async () => {
    const source = await threePages(plantTaggedNotes);
    const leaked = await keepPagesUncut(source, [1], ['StructTreeRoot']);
    expect(forensicHits(leaked, TAGGED_NOTE)).toBeGreaterThan(0);

    const { bytes, cut } = await keepPages(source, [1], ['StructTreeRoot']);
    expect(cut).toEqual({ annotationsCut: 1, fieldsDropped: 0 });
    expect(forensicHits(bytes, TAGGED_NOTE)).toBe(0);
    const document = await reopen(bytes);
    const root = dictAt(document, document.catalog, 'StructTreeRoot');
    const elements = entry(document, root, 'K');
    const sizes = elements instanceof PDFArray ? elementSizes(document, elements) : [];
    expect(sizes).toEqual([1, 0]);
    expect(await fileStructure(bytes)).toEqual(CLEAN_STRUCTURE);
  });

  it('a kept note keeps its pop-up even when no page lists the pop-up', async () => {
    const { bytes, cut } = await keepPages(await threePages(plantUnlistedPopup), [1]);
    expect(cut).toEqual({ annotationsCut: 0, fieldsDropped: 0 });
    const document = await reopen(bytes);
    const popup = dictAt(document, firstAnnot(document, 1), 'Popup');
    expect(textAt(document, popup, 'Contents')).toBe(KEPT_POPUP);
  });
});

/** How many entries each structure element's /K holds. */
function elementSizes(document: PDFDocument, elements: PDFArray): (number | undefined)[] {
  return elements.asArray().map((element) => {
    const dict = document.context.lookup(element);
    return dict instanceof PDFDict ? sizeAt(document, dict, 'K') : undefined;
  });
}

describe('everything together', () => {
  const planters = [
    plantSharedField,
    plantNestedFields,
    plantRadio(RADIO_OPTION),
    plantReplyAcross,
  ];
  const removed = [SECOND_BOX, NAME_VALUE, RADIO_OPTION, NOTE_TEXT, NOTE_POPUP];

  it('leaves one clean revision with nothing from the removed page', async () => {
    const { bytes } = await keepPages(await threePages(...planters), [1]);
    expect(await fileStructure(bytes)).toEqual(CLEAN_STRUCTURE);
    for (const marker of removed) expect(forensicHits(bytes, marker)).toBe(0);
    expect(forensicHits(bytes, SHARED_VALUE)).toBeGreaterThan(0);
  });

  it('keeping only page 3 keeps nothing of pages 1 and 2', async () => {
    const { bytes } = await keepPages(await threePages(...planters), [3]);
    expect(await fileStructure(bytes)).toEqual(CLEAN_STRUCTURE);
    for (const marker of [...removed, SHARED_VALUE, SHARED_DEFAULT]) {
      expect(forensicHits(bytes, marker)).toBe(0);
    }
  });

  it('a second run finds nothing more to cut', async () => {
    const document = await rebuildKeeping(await threePages(...planters), [1]);
    expect(cutOrphanAnnotations(document).annotationsCut).toBeGreaterThan(0);
    expect(cutOrphanAnnotations(document)).toEqual({ annotationsCut: 0, fieldsDropped: 0 });
  });
});
