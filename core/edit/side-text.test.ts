import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import type { PdfRect, ReplaceTextDetail } from '@shared/types';
import { inspectTextAt } from './inspect-text';
import { inlineReplacementCount } from './marked-content';
import { contentStreamsOf } from './page-resources';
import { joinStreams, removeTextInRect, type RemovalDetail } from './remove-text-in-rect';
import { replaceText } from './replace-text';
import { UnreadableTagsError } from './side-text';
import {
  elementText,
  fileHolds,
  makeTaggedPdf,
  taggedLine,
  type TaggedSpec,
} from './tagged-testkit';

const LEASE = 'The lease ends on the first of March.';
const DEPOSIT = 'The deposit is forfeited to Corvane Holdings.';
const TRUSTEE = 'Dana Hollis signs as trustee of the fund.';
const CLOSING = 'An untouched closing line stays.';

/**
 * The shapes Acrobat writes: a bare `/K 0`, an `/MCR` dictionary, `/Alt` on a
 * figure, `/E` on an abbreviation, a `/Span` with inline `/ActualText`, a
 * property list held by name, and a parent tree split into `/Kids`.
 */
function acrobat(parentTree: TaggedSpec['parentTree'] = 'kids'): Promise<Uint8Array> {
  const closing = [
    '/P <</MCID 3>> BDC',
    taggedLine(`/Span <</ActualText (${CLOSING})>>`, CLOSING, 200),
    'EMC',
  ].join('\n');
  const content = [
    taggedLine('/P <</MCID 0>>', LEASE, 320),
    taggedLine(`/Span <</Lang (en-US) /ActualText (${DEPOSIT}) /MCID 1>>`, DEPOSIT, 280),
    taggedLine('/Span /MC0', TRUSTEE, 240),
    closing,
    taggedLine('/Span <</MCID 4>>', 'MSA governs.', 160),
  ].join('\n');
  const section = {
    id: 'section',
    type: 'Sect',
    alt: 'A section saying the lease ends on the first of March',
    kids: [
      { id: 'lease', type: 'P', actualText: LEASE, alt: 'The March lease sentence', kids: [0] },
      { id: 'deposit', type: 'P', actualText: DEPOSIT, kids: [1] },
      {
        id: 'trustee',
        type: 'Figure',
        alt: 'Signature line of Dana Hollis',
        kids: [{ mcid: 2, page: 1 }],
      },
    ],
  };
  return makeTaggedPdf({
    parentTree,
    pages: [{ content, properties: { MC0: { mcid: 2, actualText: TRUSTEE, alt: TRUSTEE } } }],
    tree: [
      section,
      { id: 'closing', type: 'P', actualText: CLOSING, kids: [3] },
      {
        id: 'abbreviation',
        type: 'Span',
        expansion: 'Master Services Agreement governs.',
        kids: [4],
      },
    ],
  });
}

const RENT = 'Tenant shall pay rent of nine hundred dollars to Pellham Yard each month.';
const NOTICE = 'Notice of default must be sent by certified mail to the landlord.';
const OTHER = 'Page two has its own first paragraph.';

/**
 * The shapes Word's "Save as PDF" writes: `/Sect` over `/P`, a `/P` whose `/K`
 * lists several ids, a paragraph that runs on to the next page, and ids that
 * start again at 0 on every page.
 */
function word(): Promise<Uint8Array> {
  const first = [
    taggedLine('/P <</MCID 0>>', 'Tenant shall pay rent of nine hundred', 320),
    taggedLine('/P <</MCID 1>>', 'dollars to Pellham Yard each month.', 306),
    taggedLine('/P <</MCID 2>>', 'Notice of default must be sent by', 260),
  ].join('\n');
  const second = [
    taggedLine('/P <</MCID 0>>', 'certified mail to the landlord.', 320),
    taggedLine('/P <</MCID 1>>', OTHER, 280),
  ].join('\n');
  const paragraphs = [
    { id: 'rent', type: 'P', actualText: RENT, kids: [0, 1] },
    { id: 'notice', type: 'P', actualText: NOTICE, kids: [2, { mcid: 0, page: 2 }] },
    { id: 'other', type: 'P', page: 2, actualText: OTHER, kids: [1] },
  ];
  return makeTaggedPdf({
    pages: [{ content: first }, { content: second }],
    tree: [
      { id: 'document', type: 'Document', kids: [{ id: 'sect', type: 'Sect', kids: paragraphs }] },
    ],
  });
}

const lineBox = (y: number): PdfRect => ({ x: 40, y: y - 5, width: 340, height: 18 });

async function edit(
  bytes: Uint8Array,
  y: number,
  rewrite: (old: string) => string
): Promise<{ bytes: Uint8Array; detail: ReplaceTextDetail }> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  const block = await inspectTextAt(document, { page: 1, at: { x: 80, y: y + 3 } });
  if (block === null) throw new Error('The fixture paragraph was not found.');
  const result = await replaceText(bytes, { page: 1, block, text: rewrite(block.text) });
  return { bytes: result.bytes, detail: result.detail };
}

async function cover(
  bytes: Uint8Array,
  y: number,
  page = 1
): Promise<{ bytes: Uint8Array; detail: RemovalDetail }> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  const detail = await removeTextInRect(document, { page, rect: lineBox(y) });
  return { bytes: await document.save(), detail };
}

async function contentOf(bytes: Uint8Array): Promise<Uint8Array> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  return joinStreams(contentStreamsOf(document.getPage(0), 1)).bytes;
}

describe('Edit text on a tagged line (Acrobat tags)', () => {
  it('rewrites the string that said exactly the old words and removes the ones that quoted them', async () => {
    const source = await acrobat();
    expect(fileHolds(source, 'first of March')).toBe(true);
    const edited = await edit(source, 320, (old) => old.replace('first of March', 'ninth of June'));

    expect(await elementText(edited.bytes, 'lease', 'ActualText')).toBe(
      'The lease ends on the ninth of June.'
    );
    expect(await elementText(edited.bytes, 'lease', 'Alt')).toBeUndefined();
    expect(await elementText(edited.bytes, 'section', 'Alt')).toBeUndefined();
    expect(fileHolds(edited.bytes, 'first of March')).toBe(false);
    expect(fileHolds(edited.bytes, 'March')).toBe(false);
    expect(edited.detail.notes.join(' ')).toMatch(/still said the old words\. It was removed/);
    expect(edited.detail.notes.join(' ')).toMatch(/now says the new ones/);
  });

  it('leaves every other paragraph with the replacement text it had', async () => {
    const edited = await edit(await acrobat(), 320, (old) => old.replace('first', 'ninth'));
    expect(await elementText(edited.bytes, 'closing', 'ActualText')).toBe(CLOSING);
    expect(await elementText(edited.bytes, 'deposit', 'ActualText')).toBe(DEPOSIT);
    expect(await elementText(edited.bytes, 'trustee', 'Alt')).toBe('Signature line of Dana Hollis');
    expect(await elementText(edited.bytes, 'abbreviation', 'E')).toBe(
      'Master Services Agreement governs.'
    );
    expect(inlineReplacementCount(await contentOf(edited.bytes))).toBe(2);
  });

  it('drops inline /ActualText around the edited line and keeps the rest of the list', async () => {
    const edited = await edit(await acrobat(), 280, () => 'The deposit is returned in full.');
    const content = Buffer.from(await contentOf(edited.bytes)).toString('latin1');
    expect(content).toContain('/Lang (en-US)');
    expect(content).toContain('/MCID 1');
    expect(content).toContain(`/ActualText (${CLOSING})`);
    expect(inlineReplacementCount(await contentOf(edited.bytes))).toBe(1);
    expect(await elementText(edited.bytes, 'deposit', 'ActualText')).toBe(
      'The deposit is returned in full.'
    );
    expect(fileHolds(edited.bytes, 'Corvane')).toBe(false);
    expect(fileHolds(edited.bytes, 'forfeited')).toBe(false);
  });

  it('clears a property list held by name, and finds its owner through the list', async () => {
    const source = await acrobat();
    expect(fileHolds(source, 'Dana Hollis')).toBe(true);
    const edited = await edit(source, 240, () => 'A trustee signs for the fund.');
    expect(await elementText(edited.bytes, 'trustee', 'Alt')).toBeUndefined();
    expect(fileHolds(edited.bytes, 'Dana Hollis')).toBe(false);
    expect(await elementText(edited.bytes, 'closing', 'ActualText')).toBe(CLOSING);
  });
});

describe('Cover and retype on a tagged line (Acrobat tags)', () => {
  it('removes the owner’s strings and its ancestors’, even with no parent tree', async () => {
    const covered = await cover(await acrobat('none'), 320);
    expect(await elementText(covered.bytes, 'lease', 'ActualText')).toBeUndefined();
    expect(await elementText(covered.bytes, 'lease', 'Alt')).toBeUndefined();
    expect(await elementText(covered.bytes, 'section', 'Alt')).toBeUndefined();
    expect(fileHolds(covered.bytes, 'March')).toBe(false);
    expect(covered.detail.replacementTextRemoved).toBe(3);
    expect(covered.detail.notes).toHaveLength(1);
    expect(await elementText(covered.bytes, 'closing', 'ActualText')).toBe(CLOSING);
    expect(inlineReplacementCount(await contentOf(covered.bytes))).toBe(2);
  });

  it('removes an abbreviation’s expansion with the abbreviation', async () => {
    const covered = await cover(await acrobat(), 160);
    expect(await elementText(covered.bytes, 'abbreviation', 'E')).toBeUndefined();
    expect(fileHolds(covered.bytes, 'Master Services')).toBe(false);
  });

  it('clears nested marked content: the span’s inline text and the paragraph’s', async () => {
    const covered = await cover(await acrobat(), 200);
    expect(await elementText(covered.bytes, 'closing', 'ActualText')).toBeUndefined();
    expect(inlineReplacementCount(await contentOf(covered.bytes))).toBe(1);
    expect(fileHolds(covered.bytes, 'untouched closing')).toBe(false);
    expect(await elementText(covered.bytes, 'lease', 'ActualText')).toBe(LEASE);
  });

  it('says nothing, and changes nothing else, on a page with no tags', async () => {
    const covered = await cover(await acrobat(), 100);
    expect(covered.detail.glyphsRemoved).toBe(0);
    expect(covered.detail.replacementTextRemoved).toBe(0);
    expect(covered.detail.notes).toEqual([]);
  });

  it('refuses, in plain English, when the tags around the words cannot be read', async () => {
    const content = taggedLine('/Span <</ActualText [ >>', 'Words under a broken tag.', 300);
    const broken = await makeTaggedPdf({ pages: [{ content }], tree: [] });
    await expect(cover(broken, 300)).rejects.toThrow(UnreadableTagsError);
    await expect(cover(broken, 300)).rejects.toThrow(/Nothing was changed. Use Redact /);
  });
});

describe('Word tags: several ids under one paragraph, ids that restart on each page', () => {
  it('rewrites the paragraph’s /ActualText and leaves the other pages alone', async () => {
    const edited = await edit(await word(), 306, (old) =>
      old.replace('Pellham Yard', 'Orrin Vale')
    );
    expect(await elementText(edited.bytes, 'rent', 'ActualText')).toBe(
      RENT.replace('Pellham Yard', 'Orrin Vale')
    );
    expect(fileHolds(edited.bytes, 'Pellham')).toBe(false);
    expect(await elementText(edited.bytes, 'notice', 'ActualText')).toBe(NOTICE);
    // Page 2 has an id 1 of its own: it is not the id 1 that was edited on page 1.
    expect(await elementText(edited.bytes, 'other', 'ActualText')).toBe(OTHER);
  });

  it('removes the text of a paragraph that runs on to another page', async () => {
    const covered = await cover(await word(), 260);
    expect(await elementText(covered.bytes, 'notice', 'ActualText')).toBeUndefined();
    expect(fileHolds(covered.bytes, 'Notice of default')).toBe(false);
    expect(await elementText(covered.bytes, 'rent', 'ActualText')).toBe(RENT);
    expect(await elementText(covered.bytes, 'other', 'ActualText')).toBe(OTHER);
  });

  it('matches an id to its own page when covering text on page 2', async () => {
    const covered = await cover(await word(), 280, 2);
    expect(await elementText(covered.bytes, 'other', 'ActualText')).toBeUndefined();
    expect(await elementText(covered.bytes, 'rent', 'ActualText')).toBe(RENT);
    expect(await elementText(covered.bytes, 'notice', 'ActualText')).toBe(NOTICE);
  });
});
