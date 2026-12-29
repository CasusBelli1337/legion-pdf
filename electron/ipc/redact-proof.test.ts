/** The actual IPC gate, including the temporary ids the renderer reads. */
import { CHANGED_SINCE_ASKED } from '@shared/redaction-count';
import { resolveQuit } from '../services/close-guard';
import { inTurn } from './turn-table';
import { hiddenRenderOf } from '../services/hidden-render';
import { describe, expect, it, vi } from 'vitest';
import { reorderPages } from '@core/ops';
import { PDFDocument, rgb } from 'pdf-lib';
import type { OpResult, RedactRequest, RedactVerifyResult } from '@shared/types';
import { detectSignatures } from '@core/esign';
import { buildSignedPdf } from '@core/esign/signed-pdf.testkit';
import { settleSignatures, signatureStatus } from '../services/signed-docs';
import { picture, sheetBytes } from '@core/ops/visible-frame.testkit';
import { encodeRgbPng, toOpaqueRgb } from '@core/redact';
import { writeTextLayer } from '@core/ocr/text-layer';
import { DocStore } from '../services/doc-store';
import type { IpcContext } from './context';

type Handler = (event: null, id: string, options: RedactRequest) => Promise<unknown>;
const handlers = new Map<string, Handler>();
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, fn: Handler) => handlers.set(channel, fn) },
}));
vi.mock('./redact-reocr', () => ({ reOcrBurnedPages: vi.fn() }));

const { trustSender } = await import('./guard');
const { registerRedactHandlers } = await import('./redact');
const { reOcrBurnedPages } = await import('./redact-reocr');
trustSender(() => true);

const options = {
  boxes: [
    {
      id: 'a',
      page: 1,
      rect: { x: 35, y: 310, width: 160, height: 35 },
      made: { revision: 0, page: 1 },
    },
  ],
  verifyStrings: [],
  dpi: 72,
  reOcr: true,
  revision: 0,
};

async function searchable(bytes: Uint8Array, damage: boolean, [widthPx, heightPx] = [320, 550]) {
  const words = [{ text: 'Guide', box: { x0: 50, y0: 50, x1: 90, y1: 65 }, confidence: 98 }];
  const written = await writeTextLayer(bytes, [
    { page: 1, widthPx: widthPx ?? 0, heightPx: heightPx ?? 0, words, blank: false },
  ]);
  if (!damage) return written.bytes;
  const doc = await PDFDocument.load(written.bytes);
  doc.getPage(0).drawRectangle({ x: 70, y: 320, width: 4, height: 4, color: rgb(1, 1, 1) });
  return doc.save();
}

it.each(['first draw fails', 'after OCR damaged', 'success'])(
  'closes every temporary drawing – %s',
  async (mode) => {
    const source = await sheetBytes({ name: 'Dune' }, (page) =>
      page.drawText('Record', { x: 42, y: 320, size: 14 })
    );
    const original = source.slice();
    const store = new DocStore({ recentFilePath: 'unused.json' });
    const { id } = await store.adopt(source, 'Dune.pdf');
    const proofs: string[] = [];
    const context: IpcContext = {
      store,
      getWindow: () => null,
      emitProgress: () => undefined,
      requestLayout: async () => {
        throw new Error('Unexpected layout request.');
      },
      requestRaster: async ({ docId, dpi, page }) => {
        if (docId !== id) {
          proofs.push(docId);
          await quitDuringProof(store, docId, id);
          if (mode === 'first draw fails') throw new Error('Cannot draw.');
        }
        const photo = await picture(store.bytes(docId), dpi, page);
        const image = toOpaqueRgb(photo);
        return {
          ...photo,
          requestId: 'draw',
          widthPx: image.widthPx,
          heightPx: image.heightPx,
          png: encodeRgbPng(image),
        };
      },
    };
    vi.mocked(reOcrBurnedPages).mockImplementation(async (_context, _id, bytes) => ({
      bytes: await searchable(bytes, mode === 'after OCR damaged'),
      pagesWithoutWords: [],
    }));
    registerRedactHandlers(context);
    const apply = handlers.get('redact:apply');
    if (!apply) throw new Error('Missing handler.');
    const attempt = apply(null, id, options);
    if (mode === 'success')
      await expect(attempt).resolves.toMatchObject({ value: { detail: { verified: true } } });
    else await expect(attempt).rejects.toThrow(/NOT applied.*original document was not changed/);
    expect(new Set(proofs).size).toBe(mode === 'first draw fails' ? 1 : 2);
    for (const temp of proofs) {
      expect(store.has(temp)).toBe(false);
      expect(() => store.session(temp)).toThrow();
    }
    expect(store.list()).toHaveLength(mode === 'success' ? 2 : 1);
    expect(store.bytes(id)).toEqual(original);
    for (const doc of store.list()) store.close(doc.id);
  }
);

async function quitDuringProof(store: DocStore, proof: string, original: string) {
  expect(store.session(proof).dirty).toBe(false);
  expect(store.versions(proof)).toEqual([store.bytes(proof)]);
  expect(store.list().map((d) => d.id)).toEqual([original]);
  expect(store.recent()).toEqual([]);
  await expect(store.save(proof)).rejects.toThrow(/No open document/);
  await expect(store.saveTo(proof, '')).rejects.toThrow(/No open document/);
  const saveAs = vi.fn(async () => true);
  const quit = await resolveQuit({
    openDocuments: () => store.list(),
    rendererWork: async () => [],
    ask: async () => 0,
    saveInRenderer: vi.fn(),
    save: vi.fn(),
    saveAs,
  });
  expect(quit).toBe(true);
  expect(saveAs).toHaveBeenCalledExactlyOnceWith(original);
}

async function contextForUndo() {
  const store = new DocStore({ recentFilePath: 'unused.json' });
  const doc = await PDFDocument.create();
  doc.addPage([320, 550]);
  doc.addPage([320, 550]);
  const first = await doc.save();
  const { id } = await store.adopt(first, 'Dune.pdf');
  doc.getPage(1).drawText('Update');
  const source = await doc.save();
  await store.setBytes(id, source);
  return { id, store, source, first };
}

it.each(['queued', 'forced'])('an Undo between two photographs is %s', async (mode) => {
  const { store, id, source, first } = await contextForUndo();
  const versions = new Set<string>();
  let undo: Promise<unknown> | undefined;
  const context: IpcContext = {
    store,
    getWindow: () => null,
    emitProgress: vi.fn(),
    requestLayout: vi.fn(),
    requestRaster: async ({ docId, page, dpi, redaction }) => {
      if (!redaction) throw new Error('Missing version.');
      const photo = await picture(store.bytes(docId), dpi, page);
      if (docId === id) {
        versions.add(redaction);
        if (page === 1) {
          if (mode === 'forced') await store.undo(id);
          else undo = inTurn('file:undo', [id], () => store.undo(id));
        } else expect(store.bytes(id)).toBe(source);
      }
      return { ...photo, requestId: 'page', png: encodeRgbPng(toOpaqueRgb(photo)) };
    },
  };
  registerRedactHandlers(context);
  const apply = handlers.get('redact:apply');
  if (!apply) throw new Error('Missing handler.');
  const { revision = -1 } = store.session(id);
  const boxes = [
    ...options.boxes.map((box) => ({ ...box, made: { revision, page: 1 } })),
    {
      id: 'b',
      page: 2,
      rect: { x: 40, y: 200, width: 30, height: 40 },
      made: { revision, page: 2 },
    },
  ];
  const result = apply(null, id, { ...options, reOcr: false, boxes, revision });
  if (mode === 'forced')
    await expect(result).rejects.toThrow(
      'The document changed while it was being redacted. Nothing was changed. Try again.'
    );
  else await expect(result).resolves.toMatchObject({ value: { detail: { verified: true } } });
  await undo;
  expect(versions.size).toBe(1);
  expect(store.bytes(id)).toBe(first);
  expect(store.list()).toHaveLength(mode === 'forced' ? 1 : 2);
});

it('refuses marks drawn on an older version, also when the Undo was only queued first', async () => {
  const { store, id } = await contextForUndo();
  const requestRaster = vi.fn();
  registerRedactHandlers({
    store,
    getWindow: () => null,
    emitProgress: vi.fn(),
    requestLayout: vi.fn(),
    requestRaster,
  });
  const apply = handlers.get('redact:apply');
  if (!apply) throw new Error('Missing handler.');
  const { revision = -1 } = store.session(id);
  const undo = inTurn('file:undo', [id], () => store.undo(id));
  await expect(apply(null, id, { ...options, reOcr: false, revision })).rejects.toThrow(
    CHANGED_SINCE_ASKED
  );
  await undo;
  expect(requestRaster).not.toHaveBeenCalled();
  expect(store.list()).toHaveLength(1);
});

describe('the main process checks each mark against its own record', () => {
  async function opened() {
    const store = new DocStore({ recentFilePath: 'unused.json' });
    const doc = await PDFDocument.create();
    for (const line of ['Violet', '7']) {
      doc.addPage([320, 550]).drawText(line, { x: 42, y: 320, size: 14 });
    }
    const { id } = await store.adopt(await doc.save(), 'Dune.pdf');
    const requestRaster = vi.fn<IpcContext['requestRaster']>(async ({ docId, page, dpi }) => {
      const photo = await picture(store.bytes(docId), dpi, page);
      return { ...photo, requestId: 'page', png: encodeRgbPng(toOpaqueRgb(photo)) };
    });
    registerRedactHandlers({
      store,
      getWindow: () => null,
      emitProgress: vi.fn(),
      requestLayout: vi.fn(),
      requestRaster,
    });
    /** The window claims today's version for the request, whatever the mark says. */
    const apply = async (page: number, made: { revision: number; page: number }) => {
      const handler = handlers.get('redact:apply');
      if (!handler) throw new Error('Missing handler.');
      const { revision = -1 } = store.session(id);
      const boxes = options.boxes.map((box) => ({ ...box, page, made }));
      return handler(null, id, { ...options, reOcr: false, boxes, revision });
    };
    const swap = async () => {
      const { bytes } = await reorderPages(store.bytes(id), { order: [2, 1] });
      await store.setBytes(id, bytes, undefined, undefined, [2, 1]);
    };
    const rewrite = async (pages: number[]) => {
      const next = await PDFDocument.load(store.bytes(id));
      next.setTitle('Next');
      await store.setBytes(id, await next.save(), undefined, undefined, undefined, pages);
    };
    return { apply, requestRaster, rewrite, store, id, swap };
  }

  // A stale hit over a lone digit, a letter or a scan passed every check of the engine.
  it('refuses a mark left behind when its page moved, over a lone digit', async () => {
    const { apply, requestRaster, swap } = await opened();
    await swap();
    await expect(apply(1, { revision: 0, page: 1 })).rejects.toThrow(/page 1 was made before/);
    expect(requestRaster).not.toHaveBeenCalled();
  });

  it('applies a mark that went with its page, also after Undo and Redo', async () => {
    const { apply, id, store, swap } = await opened();
    await swap();
    await expect(apply(2, { revision: 0, page: 1 })).resolves.toBeDefined();
    await store.undo(id);
    await expect(apply(1, { revision: 0, page: 1 })).resolves.toBeDefined();
    await store.redo(id);
    await expect(apply(1, { revision: 0, page: 1 })).rejects.toThrow(/made before/);
  });

  it('refuses a mark on a page rewritten since, and not one on another page', async () => {
    const { apply, id, rewrite, store } = await opened();
    await rewrite([1]);
    await expect(apply(1, { revision: 0, page: 1 })).rejects.toThrow(/made before/);
    await expect(apply(2, { revision: 0, page: 2 })).resolves.toBeDefined();
    await store.undo(id);
    await expect(apply(1, { revision: 1, page: 1 })).rejects.toThrow(/made before/);
    await expect(apply(1, { revision: 2, page: 1 })).resolves.toBeDefined();
  });

  it('refuses a version that has not been', async () => {
    const { apply } = await opened();
    await expect(apply(1, { revision: 5, page: 1 })).rejects.toThrow(/made before/);
  });
});

it.each([false, true])(
  'a file signed on another page is redacted (searchable: %s)',
  async (reOcr) => {
    const signed = await buildSignedPdf({
      pages: 2,
      signatures: [{ signer: 'Violet Dune', signedAt: "D:20261201153000-08'00'" }],
    });
    const store = new DocStore({
      recentFilePath: 'unused.json',
      // A file opened from disk keeps its signature; everything else goes the usual way.
      settleSignatures: async (next, previous) =>
        next === signed ? signed : settleSignatures(next, previous),
    });
    const { id } = await store.adopt(signed, 'Settlement.pdf');
    vi.mocked(reOcrBurnedPages).mockImplementation(async (_context, _id, bytes) => ({
      bytes: await searchable(bytes, false, [612, 792]),
      pagesWithoutWords: [],
    }));
    registerRedactHandlers({
      store,
      getWindow: () => null,
      emitProgress: vi.fn(),
      requestLayout: vi.fn(),
      requestRaster: async ({ docId, page, dpi }) => {
        const photo = await picture(store.bytes(docId), dpi, page);
        return { ...photo, requestId: 'page', png: encodeRgbPng(toOpaqueRgb(photo)) };
      },
    });
    const apply = handlers.get('redact:apply');
    if (!apply) throw new Error('Missing handler.');
    // The signature is on the last page; the mark is on the first.
    const { value } = (await apply(null, id, { ...options, reOcr })) as {
      value: OpResult<RedactVerifyResult>;
    };
    expect(value.detail.verified).toBe(true);
    const made = store.bytes(value.detail.docId ?? '');
    expect(made).toBe(value.bytes);
    expect(await detectSignatures(made)).toEqual([]);
    expect((await signatureStatus(made)).removed?.signatures).toHaveLength(1);
  }
);

it('quitting while the hidden-information check draws never saves its sheet', async () => {
  const { id, store, source } = await contextForUndo();
  let temp = '';
  const hidden = hiddenRenderOf(
    {
      store,
      getWindow: () => null,
      requestRaster: async ({ docId }) => {
        temp = docId;
        await quitDuringProof(store, docId, id);
        const image = toOpaqueRgb(await picture(store.bytes(docId)));
        return { ...image, requestId: 'proof', png: encodeRgbPng(image) };
      },
    },
    vi.fn()
  );
  await hidden.with(id, source, async (check) => {
    const drawing = await check.run?.port.open(source);
    if (!drawing) throw new Error('No drawing.');
    try {
      await drawing.picture(1, 72, 'all');
    } finally {
      await drawing.close();
    }
  });
  expect(temp).not.toBe('');
  expect(() => store.bytes(temp)).toThrow();
});
