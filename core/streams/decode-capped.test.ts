/**
 * The capped decoder against pdf-lib's own: the same bytes and the same
 * failures for every stream pdf-lib could read, and a refusal (never a
 * truncation, never "empty") once a stream unpacks past the limit. Small
 * limits stand in for the real 256 MB, so nothing large is ever allocated.
 */

import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import type { PDFContext } from 'pdf-lib';
import { StreamTooLargeError, decodeCapped, inflateCapped, throwIfTooLarge } from './decode-capped';

const CONTENT = Buffer.from('BT /F1 12 Tf 72 720 Td (Ashford v. Perrin Vale) Tj ET\n'.repeat(40));

async function context(): Promise<PDFContext> {
  return (await PDFDocument.create()).context;
}

/** A stream dictionary as plain values: names, arrays of names, and /DecodeParms numbers. */
type Entries = Record<string, string | string[] | Record<string, number>>;

function stream(ctx: PDFContext, dict: Entries, bytes: Uint8Array): PDFRawStream {
  return PDFRawStream.of(ctx.obj(dict), bytes);
}

/** What a decoder did: its bytes, or the name of the error it threw. */
function outcome(decode: () => Uint8Array): { bytes?: number[]; error?: string } {
  try {
    return { bytes: [...decode()] };
  } catch (error) {
    return { error: error instanceof Error ? error.constructor.name : String(error) };
  }
}

function sameAsPdfLib(subject: PDFRawStream): void {
  expect(outcome(() => decodeCapped(subject))).toEqual(
    outcome(() => decodePDFRawStream(subject).decode())
  );
}

/** RunLength: a length byte of 129 repeats the next byte 128 times; 128 ends the data. */
function runLength(runs: number): Uint8Array {
  const bytes: number[] = [];
  for (let run = 0; run < runs; run += 1) bytes.push(129, 0x20);
  bytes.push(128);
  return Uint8Array.from(bytes);
}

describe('decodeCapped', () => {
  it('unpacks Flate to exactly the bytes pdf-lib gives', async () => {
    const subject = stream(await context(), { Filter: 'FlateDecode' }, deflateSync(CONTENT));
    expect(Buffer.from(decodeCapped(subject)).equals(CONTENT)).toBe(true);
    sameAsPdfLib(subject);
  });

  it('refuses a stream that unpacks past the limit, rather than cutting it short', async () => {
    const subject = stream(await context(), { Filter: 'FlateDecode' }, deflateSync(CONTENT));
    expect(() => decodeCapped(subject, CONTENT.length - 1)).toThrow(StreamTooLargeError);
    expect(() => decodeCapped(subject, CONTENT.length - 1)).toThrow(
      `A part of this file unpacks to more than ${(CONTENT.length - 1).toLocaleString('en-US')} bytes – Legion PDF stopped rather than run out of memory.`
    );
  });

  it('passes a stream that unpacks to exactly the limit, or just under it', async () => {
    const subject = stream(await context(), { Filter: 'FlateDecode' }, deflateSync(CONTENT));
    expect(decodeCapped(subject, CONTENT.length)).toHaveLength(CONTENT.length);
    expect(decodeCapped(subject, CONTENT.length + 1)).toHaveLength(CONTENT.length);
  });

  it('leaves a predictor in place, as pdf-lib does, so a predictor stream decodes the same', async () => {
    const rows = Buffer.from([2, 1, 0, 0, 1, 2, 0, 0, 1, 0, 2, 0, 0, 1]);
    const params = { Predictor: 12, Columns: 6 };
    const subject = stream(
      await context(),
      { Filter: 'FlateDecode', DecodeParms: params },
      deflateSync(rows)
    );
    expect(Buffer.from(decodeCapped(subject)).equals(rows)).toBe(true);
    sameAsPdfLib(subject);
  });

  it('reads past a wrong checksum and trailing bytes the way pdf-lib does', async () => {
    const ctx = await context();
    const wrong = Buffer.from(deflateSync(CONTENT));
    wrong[wrong.length - 1] = (wrong[wrong.length - 1] ?? 0) ^ 0xff;
    sameAsPdfLib(stream(ctx, { Filter: 'FlateDecode' }, wrong));
    const trailing = Buffer.concat([deflateSync(CONTENT), Buffer.from('\r\n junk')]);
    sameAsPdfLib(stream(ctx, { Filter: 'FlateDecode' }, trailing));
  });

  it('fails or succeeds as pdf-lib does on a stream that is cut short or not Flate at all', async () => {
    const ctx = await context();
    const whole = deflateSync(CONTENT);
    sameAsPdfLib(stream(ctx, { Filter: 'FlateDecode' }, whole.subarray(0, whole.length - 12)));
    sameAsPdfLib(stream(ctx, { Filter: 'FlateDecode' }, Buffer.from('not compressed at all')));
    sameAsPdfLib(stream(ctx, { Filter: 'FlateDecode' }, new Uint8Array()));
  });

  it('undoes a chain of filters as pdf-lib does, each stage under the limit', async () => {
    const hex = Buffer.from(`${deflateSync(CONTENT).toString('hex')}>`, 'latin1');
    const subject = stream(await context(), { Filter: ['ASCIIHexDecode', 'FlateDecode'] }, hex);
    expect(Buffer.from(decodeCapped(subject)).equals(CONTENT)).toBe(true);
    sameAsPdfLib(subject);
  });

  it('refuses a second Flate stage that unpacks past the limit', async () => {
    const twice = deflateSync(deflateSync(Buffer.alloc(20_000, 0x20)));
    const subject = stream(await context(), { Filter: ['FlateDecode', 'FlateDecode'] }, twice);
    expect(() => decodeCapped(subject, 10_000)).toThrow(StreamTooLargeError);
    expect(decodeCapped(subject, 20_000)).toHaveLength(20_000);
  });

  it('refuses a non-Flate filter that expands past the limit, and matches pdf-lib under it', async () => {
    const subject = stream(await context(), { Filter: 'RunLengthDecode' }, runLength(100));
    expect(() => decodeCapped(subject, 1000)).toThrow(StreamTooLargeError);
    expect(decodeCapped(subject)).toHaveLength(12_800);
    sameAsPdfLib(subject);
  });

  it("gives pdf-lib's own error for a filter it cannot undo, never the size refusal", async () => {
    const subject = stream(await context(), { Filter: 'DCTDecode' }, Buffer.from([0xff, 0xd8]));
    expect(() => decodeCapped(subject)).toThrow(/DCTDecode/);
    expect(() => decodeCapped(subject)).not.toThrow(StreamTooLargeError);
  });

  it('returns an unfiltered stream as stored', async () => {
    const subject = stream(await context(), {}, CONTENT);
    expect(Buffer.from(decodeCapped(subject, 1)).equals(CONTENT)).toBe(true);
  });
});

describe('inflateCapped', () => {
  it('inflates under the limit and refuses past it', () => {
    const packed = deflateSync(CONTENT);
    expect(inflateCapped(packed, CONTENT.length).equals(CONTENT)).toBe(true);
    expect(() => inflateCapped(packed, CONTENT.length - 1)).toThrow(StreamTooLargeError);
  });

  it("lets zlib's own errors through unchanged", () => {
    expect(() => inflateCapped(Buffer.from('not compressed'))).toThrow(/incorrect header check/);
  });
});

describe('throwIfTooLarge', () => {
  it('throws the size refusal on and lets every other error be handled', () => {
    const refusal = new StreamTooLargeError(1024);
    expect(() => throwIfTooLarge(refusal)).toThrow(refusal);
    expect(() => throwIfTooLarge(new Error('Bad encoding in flate stream'))).not.toThrow();
  });
});
