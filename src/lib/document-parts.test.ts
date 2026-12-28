import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DocumentSession } from '@shared/types';
import { byteLengthOf, keepingSameBytes, ownedBytes, rememberParts } from './document-parts';

const FILE = Uint8Array.from({ length: 10 }, (_value, index) => index + 1);

function large(version = 3): DocumentSession {
  return {
    id: 'doc-1',
    filePath: '/in/scan.pdf',
    fileName: 'scan.pdf',
    bytes: new Uint8Array(0),
    inParts: { version, byteLength: FILE.byteLength },
    pageCount: 1,
    dirty: false,
  };
}

function serve(readPart: (docId: string, version: number, offset: number) => Promise<Uint8Array>) {
  const mock = vi.fn(readPart);
  vi.stubGlobal('window', { librarius: { file: { readPart: mock } } });
  return mock;
}

afterEach(() => vi.unstubAllGlobals());

describe('#seam:document-parts – the window', () => {
  it('fetches a large document part by part, into one buffer', async () => {
    const readPart = serve(async (_docId, _version, at) => FILE.slice(at, at + 4));
    const session = large();
    rememberParts(session);
    expect(await ownedBytes(session.bytes)).toEqual(FILE);
    expect(readPart.mock.calls).toEqual([
      ['doc-1', 3, 0],
      ['doc-1', 3, 4],
      ['doc-1', 3, 8],
    ]);
  });

  it.each([
    ['nothing', new Uint8Array(0)],
    ['more than the document holds', new Uint8Array(11)],
  ])('refuses a part that brings %s', async (_what, part) => {
    serve(async () => part);
    const session = large();
    rememberParts(session);
    await expect(ownedBytes(session.bytes)).rejects.toThrow(/did not arrive whole/);
  });

  it('copies a small document, so pdf.js can take the copy over', async () => {
    const owned = await ownedBytes(FILE);
    expect(owned).toEqual(FILE);
    expect(owned.buffer).not.toBe(FILE.buffer);
  });

  it('refuses empty bytes that stand for no document', async () => {
    await expect(ownedBytes(new Uint8Array(0))).rejects.toThrow(/empty document/);
  });

  it('says how big the document really is', () => {
    expect(byteLengthOf(large())).toBe(10);
    expect(byteLengthOf({ ...large(), bytes: FILE, inParts: undefined })).toBe(10);
  });

  it('keeps the bytes on screen when a save left the document as it was', () => {
    const current = large(3);
    const saved = { ...large(3), dirty: false, fileName: 'renamed.pdf' };
    const kept = keepingSameBytes(current, saved);
    expect(kept.bytes).toBe(current.bytes);
    expect(kept.fileName).toBe('renamed.pdf');
    const changed = large(4);
    expect(keepingSameBytes(current, changed).bytes).toBe(changed.bytes);
  });
});
