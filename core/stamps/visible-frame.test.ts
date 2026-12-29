import { expect, it } from 'vitest';
import {
  picture,
  inkBounds,
  screenBox,
  sheetBytes,
  sheets,
  viewportOf,
} from '../ops/visible-frame.testkit';
import { insertBlankPages } from '../ops/insert';
import { encodeRgbPng } from '../redact/png-encode';
import {
  applyBates,
  applyExhibitStamp,
  applyPageNumbers,
  applyWatermark,
  insertSlipSheet,
  applyHighlight,
  applyWhiteout,
  addTextBox,
  placeSignature,
} from './index';

const style = { pages: [1], fontSize: 16, margin: 20 };
const color = '#000000';
const at = { x: 130, y: 220 };
const rect = { ...at, width: 40, height: 18 };

async function ink(result: { bytes: Uint8Array }) {
  return inkBounds(await picture(result.bytes));
}

function near(actual: number, expected: number, slack = 3) {
  expect(Math.abs(actual - expected), `found ${actual}, expected ${expected}`).toBeLessThanOrEqual(
    slack
  );
}

it.each(sheets)('places corner stamps and the watermark on the screen – $name', async (spec) => {
  const bytes = await sheetBytes(spec);
  const { width, height } = await viewportOf(bytes);
  const bates = await ink(
    await applyBates(bytes, {
      ...style,
      prefix: 'B',
      padWidth: 2,
      startNumber: 1,
      whiteBackingBox: false,
      position: 'bottom-right',
    })
  );
  near(bates.right, width - 20);
  near(bates.bottom, height - 20, 4);
  const exhibit = await ink(
    await applyExhibitStamp(bytes, {
      ...style,
      label: 'DUNE',
      position: 'top-right',
      bordered: true,
    })
  );
  near(exhibit.top, 20);
  near(exhibit.right, width - 20);
  const number = await ink(
    await applyPageNumbers(bytes, {
      ...style,
      template: 'P{n}',
      placement: 'footer',
      alignment: 'center',
      startNumber: 1,
    })
  );
  near((number.left + number.right) / 2, width / 2);
  near(number.bottom, height - 20, 4);
  const mark = await ink(
    await applyWatermark(bytes, {
      ...style,
      text: 'DUNE',
      color,
      opacity: 0.7,
      orientation: 'horizontal',
    })
  );
  near((mark.left + mark.right) / 2, width / 2);
  near((mark.top + mark.bottom) / 2, height / 2);
});

it.each(sheets)('matches a new slip sheet and blank to the drawn page – $name', async (spec) => {
  const bytes = await sheetBytes(spec);
  const { width, height } = await viewportOf(bytes);
  const blank = await insertBlankPages(bytes, { atPage: 1, count: 1 });
  expect(await picture(blank.bytes)).toMatchObject({ widthPx: width, heightPx: height });
  const slip = await insertSlipSheet(bytes, { atPage: 1, label: 'DUNE' });
  const drawn = await picture(slip.bytes);
  expect(drawn).toMatchObject({ widthPx: width, heightPx: height });
  const box = inkBounds(drawn);
  near((box.left + box.right) / 2, width / 2);
  near((box.top + box.bottom) / 2, height / 2);
});

it.each(sheets)('keeps the clicked point and dragged corners – $name', async (spec) => {
  const bytes = await sheetBytes(spec);
  const view = await viewportOf(bytes);
  const expected = screenBox(view, rect);
  expect(await ink(await applyHighlight(bytes, { page: 1, rects: [rect] }))).toEqual(expected);
  expect(await ink(await applyWhiteout(bytes, { page: 1, rect, color }))).toEqual(expected);
  const { left, bottom } = screenBox(view, { ...at, width: 0, height: 0 });
  const png = encodeRgbPng({ widthPx: 8, heightPx: 4, rgb: new Uint8Array(96) });
  const signature = await ink(
    await placeSignature(bytes, { at, page: 1, png, widthPt: 42, heightPt: 16 })
  );
  expect(signature).toEqual({ left, bottom, right: left + 42, top: bottom - 16 });
  const text = await ink(
    await addTextBox(bytes, { at, page: 1, text: 'DUNE', color, fontSize: 14 })
  );
  near(text.left, left);
  near(text.bottom, bottom, 4);
  near(text.top, bottom - 13);
});
