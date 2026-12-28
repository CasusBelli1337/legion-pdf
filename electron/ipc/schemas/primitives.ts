/**
 * The building blocks every channel schema is made of. Nothing the renderer
 * sends is trusted to be the size or shape its TypeScript type promises: every
 * string has a ceiling, every array a length, every number must be finite, and
 * every object refuses fields the contract does not name.
 */

import { z } from 'zod';
import { PATH_TOKEN_PATTERN } from '@shared/path-grants';

export const MAX_ID = 128;
export const MAX_LABEL = 512;
export const MAX_FREE_TEXT = 100_000;
export const MAX_SECRET = 4096;
export const MAX_URL = 2048;
export const MAX_RANGE_SPEC = 10_000;
export const MAX_PAGES = 100_000;
export const MAX_BOXES = 50_000;

/** PDF user space is at most 14,400 points a side; this leaves room for odd files. */
const MAX_COORDINATE = 10_000_000;

/**
 * An id the main process minted (a document, a request, a library signature)
 * or derived from the PDF (a comment's "12-0"). Never free text.
 */
export const mintedId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);

/** An id the renderer or an outside service made up: bounded, one line, no control characters. */
export const looseId = z
  .string()
  .min(1)
  .max(MAX_ID)
  .regex(/^[^\p{Cc}\s]+$/u);

export const docId = mintedId;

/** A path never crosses as text: this is the opaque token main issued for it. */
export const pathToken = z.string().regex(PATH_TOKEN_PATTERN);

export const label = z.string().max(MAX_LABEL);
export const freeText = z.string().max(MAX_FREE_TEXT);
export const secret = z.string().max(MAX_SECRET);
export const url = z.string().max(MAX_URL);
export const rangeSpec = z.string().max(MAX_RANGE_SPEC);
export const emailAddress = z.string().max(320);
/** "#RRGGBB" in practice; core parses it, this only stops it being a novel. */
export const color = z.string().max(32);
export const isoDate = z.string().max(64);

export const flag = z.boolean();

/** Any real measurement or position on a page. `z.number()` already refuses NaN and Infinity. */
export const coordinate = z.number().min(-MAX_COORDINATE).max(MAX_COORDINATE);
/** A size, a font size, a margin: never negative. */
export const measure = z.number().min(0).max(MAX_COORDINATE);
/** A count of things. */
export const count = z.number().int().min(0).max(1_000_000_000);
/** A 1-based page number. */
export const page = z.number().int().min(1).max(10_000_000);
export const pages = z.array(page).max(MAX_PAGES);
export const dpi = z.number().min(36).max(1200);

export const point = z.strictObject({ x: coordinate, y: coordinate });
export const rect = z.strictObject({
  x: coordinate,
  y: coordinate,
  width: coordinate,
  height: coordinate,
});
export const rects = z.array(rect).max(MAX_BOXES);

/** Bytes that crossed structured clone. `z.instanceof` would narrow the buffer type, so this checks by hand. */
export function bytes(maxBytes: number): z.ZodType<Uint8Array> {
  return z.custom<Uint8Array>(
    (value) => value instanceof Uint8Array && value.byteLength <= maxBytes
  );
}

export const NO_ARGS = z.tuple([]);
export const DOC_ONLY = z.tuple([docId]);
