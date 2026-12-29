/**
 * Regression: a web page added through Combine used to lose what its conversion
 * said ("3 linked items outside the page's folder were not loaded."), which a
 * page OPENED on its own does show. The real `ops:merge` handler over a real
 * doc store; only the HTML conversion is stood in for, because it needs
 * Chromium, and it answers exactly as chromium-print does: PDF bytes plus notes.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import type { MergeDetail, MergeOptions, OpResult } from '@shared/types';
import type * as ConvertService from '../services/convert';
import { DocStore } from '../services/doc-store';
import type { IpcContext } from './context';

type MergeHandler = (event: unknown, options: MergeOptions) => Promise<unknown>;

const handlers = new Map<string, MergeHandler>();
const REFUSED = "3 linked items outside the page's folder were not loaded.";
const FROM_INTERNET = '1 linked item from the internet was not loaded.';

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: MergeHandler) => handlers.set(channel, handler),
  },
}));

async function onePagePdf(): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  document.addPage([612, 792]);
  return document.save();
}

vi.mock('../services/convert', async (importOriginal) => {
  const actual = await importOriginal<typeof ConvertService>();
  return {
    ...actual,
    convertToPdf: async (filePath: string) => ({
      bytes: await onePagePdf(),
      fileName: actual.convertedName(filePath),
      pageCount: 1,
      engineId: 'text',
      notes: filePath.endsWith('notice.html') ? [REFUSED, FROM_INTERNET] : [],
    }),
  };
});

const { registerOpsHandlers } = await import('./ops');
const { trustSender } = await import('./guard');
const { tokenFor, valueOf } = await import('./guard.testkit');
const { pathGrants } = await import('../services/path-grants');

trustSender(() => true);
beforeEach(() => pathGrants.reset());

let workspace = '';

function merge(options: MergeOptions): Promise<OpResult<MergeDetail>> {
  const handler = handlers.get('ops:merge');
  if (handler === undefined) throw new Error('ops:merge was never registered.');
  // On the wire a file is its token, as the open dialog or a drop would have made it.
  const sources = options.sources.map((source) =>
    source.filePath === undefined
      ? source
      : { ...source, filePath: tokenFor('source', source.filePath, 'source') }
  );
  return valueOf(handler(null, { ...options, sources }));
}

async function seed(name: string, bytes: Uint8Array | string): Promise<string> {
  const filePath = join(workspace, name);
  await writeFile(filePath, bytes);
  return filePath;
}

beforeAll(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'legion-pdf-merge-notes-'));
  const context: IpcContext = {
    store: new DocStore({ recentFilePath: join(workspace, 'state', 'recent.json') }),
    getWindow: () => null,
    emitProgress: () => undefined,
    requestRaster: () => Promise.reject(new Error('no renderer in this suite')),
    requestLayout: () => Promise.reject(new Error('no renderer in this suite')),
  };
  registerOpsHandlers(context);
});

afterAll(async () => {
  if (workspace !== '') await rm(workspace, { recursive: true, force: true });
});

describe('ops:merge with a web page among the files', () => {
  it("carries the conversion's sentences into the receipt, led by the file's name", async () => {
    const brief = await seed('brief.pdf', await onePagePdf());
    const page = await seed('notice.html', '<p>Notice of hearing</p>');

    const result = await merge({
      sources: [{ filePath: brief }, { filePath: page }],
      preserveBookmarks: false,
    });

    expect(result.pagesOut).toBe(2);
    expect(result.detail.notes).toEqual([
      `notice.html: ${REFUSED}`,
      `notice.html: ${FROM_INTERNET}`,
    ]);
  });

  it('includes both attachment and conversion notices', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    await doc.attach(Buffer.from('Sample'), 'Table.txt');
    const brief = await seed('Exhibit A.pdf', await doc.save());
    const page = await seed('notice.html', '<p>Notice</p>');
    const result = await merge({
      sources: [{ filePath: brief }, { filePath: page }],
      preserveBookmarks: false,
    });
    expect(result.detail.notes).toEqual([
      'The 1 file attached to Exhibit A.pdf was not carried over.',
      `notice.html: ${REFUSED}`,
      `notice.html: ${FROM_INTERNET}`,
    ]);
  });

  it('says nothing extra when nothing was left out', async () => {
    const brief = await seed('reply.pdf', await onePagePdf());
    const plain = await seed('cover.html', '<p>Cover sheet</p>');

    const result = await merge({
      sources: [{ filePath: brief }, { filePath: plain }],
      preserveBookmarks: false,
    });

    expect(result.detail.notes).toEqual([]);
  });
});
