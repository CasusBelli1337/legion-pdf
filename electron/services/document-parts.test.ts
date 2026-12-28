import { describe, expect, it } from 'vitest';
import type { DocumentSession } from '@shared/types';
import { forWindow, readPart } from './document-parts';

function session(bytes: Uint8Array): DocumentSession {
  return { id: 'doc-1', filePath: null, fileName: 'a.pdf', bytes, pageCount: 1, dirty: false };
}

const TEN = Uint8Array.from({ length: 10 }, (_value, index) => index);

describe('#seam:document-parts – the main process', () => {
  it('sends a small document whole', () => {
    const small = session(TEN);
    expect(forWindow(small, 11)).toBe(small);
  });

  it('sends a large one as its version and size, with no bytes', () => {
    const sent = forWindow(session(TEN), 10);
    expect(sent.bytes.byteLength).toBe(0);
    expect(sent.inParts?.byteLength).toBe(10);
  });

  it('names the same bytes the same way every time, and other bytes another way', () => {
    const first = forWindow(session(TEN), 10).inParts?.version;
    expect(forWindow(session(TEN), 10).inParts?.version).toBe(first);
    expect(forWindow(session(TEN.slice()), 10).inParts?.version).not.toBe(first);
  });

  it('hands out parts that add up to the document, each in a buffer of its own', () => {
    const version = forWindow(session(TEN), 10).inParts?.version ?? -1;
    const parts = [0, 4, 8].map((at) => readPart([TEN], version, at, 4));
    expect(parts.map((part) => [...part])).toEqual([
      [0, 1, 2, 3],
      [4, 5, 6, 7],
      [8, 9],
    ]);
    expect(parts[0]?.buffer.byteLength).toBe(4);
  });

  it('still hands out the version a change has just replaced', () => {
    const version = forWindow(session(TEN), 10).inParts?.version ?? -1;
    expect(readPart([new Uint8Array(3), TEN], version, 0, 2)).toEqual(TEN.slice(0, 2));
  });

  it('refuses a version nobody holds, and a part past the end', () => {
    const version = forWindow(session(TEN), 10).inParts?.version ?? -1;
    expect(() => readPart([TEN.slice()], version, 0)).toThrow(/changed since it was last shown/);
    expect(() => readPart([TEN], version, 10)).toThrow(RangeError);
  });
});
