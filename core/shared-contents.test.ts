/**
 * Drift guard: whatever changes ONE page leaves the others looking exactly as they
 * did, also in a file whose pages share what they draw. pdf-lib and an in-place
 * rewrite both change a shared list or stream for every page that points at it, so an
 * operation that draws on pages or rewrites them belongs in this table.
 */

import { PDFDocument } from 'pdf-lib';
import { beforeAll, describe, expect, it } from 'vitest';
import { addComment } from './comments/add-comment';
import { addTextComment } from './comments/text-comment';
import { buildFillableForm } from './esign/fillable-form';
import { contentStreamsOf } from './edit/page-resources';
import { joinStreams } from './edit/remove-text-in-rect';
import { writeTextLayer } from './ocr/text-layer';
import { fillFormFields } from './ops/fill-form';
import { flattenAnnotations } from './ops/flatten';
import { rotatePages } from './ops/rotate';
import { picture } from './ops/visible-frame.testkit';
import { encodeRgbPng, toOpaqueRgb } from './redact';
import { rebuildWithImagePages } from './redact/image-pages';
import { sharingPdf, type Sharing } from './shared-contents.testkit';
import { applyBates } from './stamps/bates';
import { applyExhibitStamp } from './stamps/exhibit';
import { applyHighlight } from './stamps/highlight';
import { applyPageNumbers } from './stamps/page-numbers';
import { placeSignature } from './stamps/signature';
import { addTextBox } from './stamps/text-box';
import { applyWatermark } from './stamps/watermark';
import { applyWhiteout } from './stamps/whiteout';

type Change = (bytes: Uint8Array) => Promise<{ bytes: Uint8Array }>;

const PLACE = { fontSize: 10, margin: 12, pages: [2] };
const AREA = { x: 40, y: 40, width: 120, height: 30 };
const SIGNER = { id: 's', name: 'Violet Dune', email: 'violet@example.com', order: 1 };
const field = (kind: 'text' | 'signature') => ({
  signers: [SIGNER],
  fields: [{ id: 'f', kind, signerId: 's', page: 2, rect: AREA, required: false }],
});
const blackSquare = encodeRgbPng({ widthPx: 8, heightPx: 8, rgb: new Uint8Array(8 * 8 * 3) });

const withField: Change = (bytes) => buildFillableForm(bytes, field('text'));
const withAnswer: Change = async (bytes) => {
  const form = await withField(bytes);
  const [name = ''] = (await PDFDocument.load(form.bytes))
    .getForm()
    .getFields()
    .map((f) => f.getName());
  return fillFormFields(form.bytes, { values: [{ name, value: 'Perpetua' }] });
};

const CHANGES: Record<string, Change> = {
  'Bates numbers': (bytes) =>
    applyBates(bytes, {
      ...PLACE,
      prefix: 'VD',
      padWidth: 4,
      startNumber: 1,
      position: 'bottom-right',
      whiteBackingBox: true,
    }),
  'page numbers': (bytes) =>
    applyPageNumbers(bytes, {
      ...PLACE,
      template: 'Page {n} of {total}',
      placement: 'footer',
      alignment: 'center',
      startNumber: 1,
    }),
  'an exhibit stamp': (bytes) =>
    applyExhibitStamp(bytes, { ...PLACE, label: 'A', position: 'bottom-right', bordered: true }),
  'a watermark': (bytes) =>
    applyWatermark(bytes, {
      ...PLACE,
      text: 'DRAFT',
      orientation: 'diagonal',
      opacity: 0.4,
      color: '#808080',
      fontSize: 40,
    }),
  'a signature with its date': (bytes) =>
    placeSignature(bytes, {
      page: 2,
      png: blackSquare,
      at: { x: 40, y: 40 },
      widthPt: 60,
      heightPt: 30,
      dateText: '12/28/2026',
    }),
  'typed text': (bytes) =>
    addTextBox(bytes, {
      page: 2,
      at: { x: 40, y: 60 },
      text: 'Seen',
      fontSize: 12,
      color: '#000000',
    }),
  'a highlight': (bytes) => applyHighlight(bytes, { page: 2, rects: [AREA] }),
  'a whiteout': (bytes) =>
    applyWhiteout(bytes, { page: 2, rect: { ...AREA, y: 110 }, color: '#ff0000' }),
  'a comment': (bytes) =>
    addComment(bytes, { page: 2, at: { x: 100, y: 200 }, text: 'See', author: 'V. Dune' }),
  'a comment on words': (bytes) =>
    addTextComment(bytes, { page: 2, quads: [AREA], text: 'See', author: 'V. Dune', quote: 'x' }),
  'an e-signature field': withField,
  'an e-signature guide': (bytes) => buildFillableForm(bytes, field('signature')),
  'a form answer': withAnswer,
  'flattened form fields': async (bytes) => flattenAnnotations((await withAnswer(bytes)).bytes, {}),
  'flattened comments': async (bytes) => {
    const noted = await addTextComment(bytes, {
      page: 2,
      quads: [AREA],
      text: 'See',
      author: 'V. Dune',
      quote: 'x',
    });
    return flattenAnnotations(noted.bytes, { pages: [2] });
  },
  'a quarter turn': (bytes) => rotatePages(bytes, { pages: [2], degrees: 90 }),
  "redaction's rebuild": async (bytes) => {
    const { widthPx, heightPx } = await picture(bytes, 72, 2);
    const rgb = new Uint8Array(widthPx * heightPx * 3);
    const png = encodeRgbPng({ widthPx, heightPx, rgb });
    return rebuildWithImagePages(bytes, [{ page: 2, png, widthPx, heightPx }], {
      needles: [],
      marksByPage: new Map([[2, [AREA]]]),
      keepQuotingComments: false,
    });
  },
};

/** The recognized words are invisible: their own test reads them (ocr/text-layer.test.ts). */
const UNSEEN: Record<string, Change> = {
  'recognized words': (bytes) => {
    const box = { x0: 40, y0: 40, x1: 120, y1: 60 };
    const words = [{ text: 'margin', confidence: 99, box }];
    return writeTextLayer(bytes, [{ page: 2, widthPx: 300, heightPx: 300, words, blank: false }]);
  },
};

/** A page's own instructions, less the q and Q that pdf-lib wraps around them. */
async function instructions(bytes: Uint8Array): Promise<string[]> {
  const document = await PDFDocument.load(bytes);
  return document.getPages().map((page, index) => {
    const joined = joinStreams(contentStreamsOf(page, index + 1)).bytes;
    return Buffer.from(joined)
      .toString('latin1')
      .replace(/^[qQ\s]+|[qQ\s]+$/g, '');
  });
}

async function pictures(bytes: Uint8Array): Promise<Buffer[]> {
  const drawn: Buffer[] = [];
  for (const page of [1, 2, 3]) {
    const { widthPx, rgb } = toOpaqueRgb(await picture(bytes, 72, page));
    drawn.push(Buffer.concat([Buffer.from([widthPx & 255]), rgb]));
  }
  return drawn;
}

describe.each<Sharing>(['list', 'stream', 'graphic'])('pages sharing one %s', (how) => {
  let source: Uint8Array;
  let before: Buffer[];
  let said: string[];
  beforeAll(async () => {
    source = await sharingPdf(how);
    before = await pictures(source);
    said = await instructions(source);
  });

  it.each(Object.entries({ ...CHANGES, ...UNSEEN }))(
    '%s on page 2 stays there',
    async (name, change) => {
      const { bytes } = await change(source);
      const now = await instructions(bytes);
      expect([now[0], now[2]]).toEqual([said[0], said[2]]);
      const after = await pictures(bytes);
      expect(after.map((each, index) => each.equals(before[index] ?? each))).toEqual([
        true,
        name in UNSEEN,
        true,
      ]);
    }
  );
});
