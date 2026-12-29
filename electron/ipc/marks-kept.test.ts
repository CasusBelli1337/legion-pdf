// #seam:page-moves
/**
 * Mark first, then go on working, then apply. The real operations, the real
 * store and the window's own follower: what only adds to a page leaves its marks,
 * what moves a page takes them along, and what rewrites or turns it clears them.
 * Whatever stays is applied, and the marked words are gone from the page they
 * are on now.
 */

import { PDFDocument, StandardFonts } from 'pdf-lib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PageNews, RedactionBox, RedactVerifyResult } from '@shared/types';
import { picture } from '@core/ops/visible-frame.testkit';
import { extractTextItems } from '@core/ocr/pdfjs-extract.testkit';
import { writeTextLayer } from '@core/ocr/text-layer';
import { encodeRgbPng, toOpaqueRgb } from '@core/redact';
import { DocStore } from '../services/doc-store';
import { ADDS_ONLY } from '../services/page-ledger';
import type { IpcContext } from './context';

type Handler = (event: null, ...args: unknown[]) => Promise<{ value: { detail: unknown } }>;
const handlers = new Map<string, Handler>();
vi.mock('electron', () => ({
  app: { getPath: () => '/tmp', getAppPath: () => '/tmp', isPackaged: false },
  ipcMain: { handle: (channel: string, fn: Handler) => handlers.set(channel, fn) },
}));
vi.mock('./redact-reocr', () => ({ reOcrBurnedPages: vi.fn() }));

const { trustSender } = await import('./guard');
const { registerRedactHandlers } = await import('./redact');
const { registerOpsHandlers } = await import('./ops');
const { registerStampHandlers } = await import('./stamp');
const { registerCommentHandlers } = await import('./comments');
const { registerEditHandlers } = await import('./edit');
trustSender(() => true);

/** The window's half, loaded by a path in a variable: another TypeScript project. */
const FOLLOW: string = '../../src/features/redact/page-follow';
interface Followed {
  marks: RedactionBox[];
  note: string | null;
}
const { followMarks } = (await import(/* @vite-ignore */ FOLLOW)) as {
  followMarks(marks: readonly RedactionBox[], news: PageNews): Followed;
};

const PAGES = 6;
const word = (page: number): string => `Quillfeather${page}`;

let store: DocStore;
let id: string;
let marks: RedactionBox[];
let notes: string[];

async function call(channel: string, ...args: unknown[]): Promise<unknown> {
  const handler = handlers.get(channel);
  if (!handler) throw new Error(`No handler for ${channel}.`);
  return (await handler(null, ...args)).value.detail;
}

beforeEach(async () => {
  notes = [];
  store = new DocStore({
    recentFilePath: 'unused.json',
    onPagesMoved: (_docId, news) => {
      const followed = followMarks(marks, news);
      marks = followed.marks;
      if (followed.note !== null) notes.push(followed.note);
    },
  });
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let page = 1; page <= PAGES; page += 1) {
    const sheet = doc.addPage([320, 550]);
    sheet.drawText(`${word(page)} signed`, { x: 42, y: 320, size: 14, font });
    sheet.drawText('and nobody else', { x: 42, y: 200, size: 14, font });
  }
  ({ id } = await store.adopt(await doc.save(), 'Dune.pdf'));
  const width = font.widthOfTextAtSize(word(5), 14);
  const quad = { x: 42, y: 317, width, height: 15 };
  marks = [
    {
      id: 'find-5',
      page: 5,
      rect: { x: 40, y: 315, width: width + 3, height: 19 },
      sourceMatch: { page: 5, text: word(5), index: 0, quads: [quad] },
      made: { revision: 0, page: 5 },
    },
  ];
  const context: IpcContext = {
    store,
    getWindow: () => null,
    emitProgress: () => undefined,
    requestLayout: () => Promise.reject(new Error('Not used here.')),
    requestRaster: async ({ docId, page, dpi }) => {
      const photo = await picture(store.bytes(docId), dpi, page);
      return { ...photo, requestId: 'page', png: encodeRgbPng(toOpaqueRgb(photo)) };
    },
  };
  registerRedactHandlers(context);
  registerOpsHandlers(context);
  registerStampHandlers(context);
  registerCommentHandlers(context);
  registerEditHandlers(context);
});

/** Applies what is left and reads every page of the result. */
async function applied(): Promise<string[]> {
  const receipt = (await call('redact:apply', id, {
    boxes: marks,
    dpi: 72,
    reOcr: false,
    verifyStrings: [word(5)],
    revision: store.session(id).revision,
  })) as RedactVerifyResult;
  expect(receipt.verified).toBe(true);
  const bytes = store.bytes(receipt.docId ?? '');
  const count = store.session(receipt.docId ?? '').pageCount;
  const texts: string[] = [];
  for (let page = 1; page <= count; page += 1)
    texts.push((await extractTextItems(bytes, page)).map(({ str }) => str).join(' '));
  return texts;
}

const STAMP = { fontSize: 10, margin: 20 };
const ADDING: Record<string, () => Promise<unknown>> = {
  'Bates numbers': () =>
    call('stamp:bates', id, {
      ...STAMP,
      pages: [1, 2, 3, 4, 5, 6],
      prefix: 'VD',
      padWidth: 4,
      startNumber: 1,
      position: 'bottom-right',
      whiteBackingBox: true,
    }),
  'page numbers': () =>
    call('stamp:pageNumbers', id, {
      ...STAMP,
      template: 'Page {n} of {total}',
      pages: [5],
      placement: 'footer',
      alignment: 'center',
      startNumber: 1,
    }),
  'an exhibit stamp': () =>
    call('stamp:exhibit', id, {
      ...STAMP,
      label: 'EXHIBIT A',
      pages: [5],
      position: 'bottom-right',
      bordered: true,
    }),
  'a watermark': () =>
    call('stamp:watermark', id, {
      text: 'DRAFT',
      pages: [5],
      orientation: 'diagonal',
      opacity: 0.1,
      fontSize: 30,
      color: '#c0c0c0',
    }),
  'a highlight': () =>
    call('stamp:highlight', id, {
      page: 5,
      rects: [{ x: 42, y: 195, width: 60, height: 16 }],
      color: '#ffff00',
    }),
  'a comment': () =>
    call('comments:add', id, { page: 5, at: { x: 200, y: 200 }, text: 'See', author: 'V. Dune' }),
  bookmarks: () => call('ops:bookmarksSet', id, [{ title: 'One', page: 5, children: [] }]),
  // `ocr:run` needs its workers; this is the change it hands to the store.
  'a recognized text layer': async () => {
    const box = { x0: 200, y0: 20, x1: 260, y1: 34 };
    const words = [{ text: 'margin', confidence: 99, box }];
    const page = { page: 5, widthPx: 320, heightPx: 550, words, blank: false };
    const { bytes } = await writeTextLayer(store.bytes(id), [page]);
    await store.setBytes(id, bytes, undefined, undefined, undefined, ADDS_ONLY);
  },
};

describe('marks stay through what only adds to the page', () => {
  it.each(Object.entries(ADDING))('%s, then apply', async (_name, change) => {
    const before = marks;
    await change();
    expect(marks).toEqual(before);
    expect(notes).toEqual([]);
    const texts = await applied();
    expect(texts[4]).not.toContain(word(5));
    expect(texts[3]).toContain(word(4));
  });

  it('several of them, with an Undo and a Redo between', async () => {
    await ADDING['Bates numbers']?.();
    await store.undo(id);
    await store.redo(id);
    await ADDING['a comment']?.();
    expect(marks).toHaveLength(1);
    expect((await applied())[4]).not.toContain(word(5));
  });
});

const MOVING: [string, number, () => Promise<unknown>][] = [
  ['page 5 moved to 2', 2, () => call('ops:reorder', id, { order: [1, 5, 2, 3, 4, 6] })],
  ['another page deleted', 4, () => call('ops:delete', id, { pages: [2] })],
  ['a blank page inserted before', 6, () => call('ops:insertBlank', id, { atPage: 1, count: 1 })],
  ['a slip sheet inserted before', 6, () => call('stamp:slipSheet', id, { label: 'A', atPage: 3 })],
];

describe('marks go with their page', () => {
  it.each(MOVING)('%s, then apply', async (_name, lands, move) => {
    await move();
    expect(marks.map(({ page }) => page)).toEqual([lands]);
    // Main is not told where: the mark still says where it was made.
    expect(marks[0]?.made).toEqual({ revision: 0, page: 5 });
    const texts = await applied();
    expect(texts.join(' ')).not.toContain(word(5));
    for (const page of [1, 3, 4, 6]) expect(texts.join(' ')).toContain(word(page));
  });

  it('moved, stamped, moved again and undone', async () => {
    await call('ops:reorder', id, { order: [1, 5, 2, 3, 4, 6] });
    await ADDING['Bates numbers']?.();
    await call('ops:delete', id, { pages: [1] });
    expect(marks[0]?.page).toBe(1);
    await store.undo(id);
    expect(marks[0]?.page).toBe(2);
    const texts = await applied();
    expect(texts.join(' ')).not.toContain(word(5));
    expect(texts[0]).toContain(word(1));
  });
});

describe('a form answer clears the marks over its own field and no others', () => {
  /** A page 5 field away from the mark on the page's words. */
  const FIELD = { x: 42, y: 100, width: 120, height: 20 };
  const over = (rect: RedactionBox['rect']): RedactionBox => {
    const { revision = 0 } = store.session(id);
    return { id: 'drawn', page: 5, rect, made: { revision, page: 5 } };
  };
  const answer = (value: string): Promise<unknown> =>
    call('ops:fillForm', id, { values: [{ name: 'witness', value }] });

  beforeEach(async () => {
    const form = await PDFDocument.load(store.bytes(id));
    form
      .getForm()
      .createTextField('witness')
      .addToPage(form.getPage(4), { ...FIELD, borderWidth: 0 });
    await store.setBytes(id, await form.save(), undefined, undefined, undefined, ADDS_ONLY);
    await answer('Violet Dune');
    expect(marks).toHaveLength(1);
    expect(notes).toEqual([]);
  });

  it.each([
    ['inside the field', { x: 50, y: 104, width: 30, height: 10 }],
    ['over one end of it', { x: 150, y: 90, width: 80, height: 60 }],
  ])('a mark %s goes, on the first answer after it, and on Undo of one', async (_name, rect) => {
    const [kept] = marks;
    marks = [...marks, over(rect)];
    await answer('Perpetua Lindqvist');
    expect(marks).toEqual([kept]);
    expect(notes).toEqual([expect.stringContaining('1 redaction mark on it was removed')]);
    marks = [...marks, over(rect)];
    await store.undo(id);
    expect(marks).toEqual([kept]);
    expect((await applied())[4]).not.toContain(word(5));
  });

  it('main refuses one the window failed to clear', async () => {
    const stale = over({ x: 50, y: 104, width: 30, height: 10 });
    await answer('Perpetua Lindqvist');
    marks = [stale];
    await expect(applied()).rejects.toThrow(/NOT applied: 1 mark on page 5/);
  });

  it('a mark over the field on another page stays', async () => {
    const elsewhere = { ...over(FIELD), page: 4 };
    marks = [...marks, elsewhere];
    await answer('Perpetua Lindqvist');
    expect(marks).toContain(elsewhere);
  });
});

describe('marks are cleared, and the attorney told, when what is under them changed', () => {
  const whiteout = { page: 5, rect: { x: 40, y: 190, width: 90, height: 20 } };
  it.each<[string, () => Promise<unknown>]>([
    ['a turn', () => call('ops:rotate', id, { pages: [5], degrees: 90 })],
    ['a whiteout', () => call('stamp:whiteout', id, { ...whiteout, removeCoveredText: true })],
    [
      'a text edit',
      async () => {
        const block = await handlers.get('edit:inspect')?.(null, id, {
          page: 5,
          at: { x: 50, y: 203 },
        });
        await call('edit:replaceText', id, { page: 5, block: block?.value, text: 'and no one' });
      },
    ],
  ])('%s of that page', async (_name, change) => {
    await change();
    expect(marks).toEqual([]);
    expect(notes).toEqual([expect.stringContaining('removed. Nothing has been redacted')]);
  });

  it('but not by a turn of another page', async () => {
    await call('ops:rotate', id, { pages: [1, 6], degrees: 90 });
    expect(marks).toHaveLength(1);
    expect((await applied())[4]).not.toContain(word(5));
  });

  it('and with the page itself, when it is deleted', async () => {
    await call('ops:delete', id, { pages: [5] });
    expect(marks).toEqual([]);
    expect(notes).toEqual([expect.stringContaining('left the document')]);
  });
});
