// The picture of every page AS THE APP SHOWED IT: the pixels of the viewer's
// own pdf.js canvas, read back page by page after going to each page with the
// footer's page box, the way an attorney pages through. Also the one developer
// path the proof uses: the open document's bytes, read over the app's bridge
// just before Save, so "before Save" and "the saved file" can be compared.
import { inflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { picture, toPng } from './pixels.mjs';

// The functions handed to page.evaluate run inside the app's window.
/* global document, window */

/** The visible viewer's element for one page, once its canvas holds a finished drawing. */
function readCanvas(pageNumber) {
  const holder = [...document.querySelectorAll(`[data-page="${pageNumber}"]`)].find(
    (element) => element.offsetParent !== null && element.querySelector(':scope > canvas') !== null
  );
  if (holder === undefined) return null;
  if (/Rendering page|could not be drawn/.test(holder.innerText)) return null;
  const canvas = [...holder.querySelectorAll(':scope > canvas')].find(
    (c) => c.style.opacity !== '0'
  );
  if (canvas === undefined || canvas.width === 0) return null;
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  const rgb = new Uint8Array(canvas.width * canvas.height * 3);
  for (let from = 0, to = 0; from < data.length; from += 4, to += 3) {
    rgb[to] = data[from];
    rgb[to + 1] = data[from + 1];
    rgb[to + 2] = data[from + 2];
  }
  const box = holder.getBoundingClientRect();
  return new Response(new Response(rgb).body.pipeThrough(new CompressionStream('deflate')))
    .arrayBuffer()
    .then((packed) => {
      const bytes = new Uint8Array(packed);
      let text = '';
      for (let i = 0; i < bytes.length; i += 32768) {
        text += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
      }
      return {
        width: canvas.width,
        height: canvas.height,
        cssWidth: box.width,
        packed: btoa(text),
      };
    });
}

async function goToPage(page, pageNumber) {
  const box = page.getByRole('textbox', { name: 'Page number', exact: true });
  await box.fill(String(pageNumber));
  await box.press('Enter');
}

/** One page's canvas, read twice a moment apart until both readings agree. */
async function settledCanvas(page, pageNumber) {
  const deadline = Date.now() + 60000;
  let last = null;
  while (Date.now() < deadline) {
    const now = await page.evaluate(readCanvas, pageNumber);
    if (now !== null && last !== null && now.packed === last.packed) return now;
    last = now;
    await page.waitForTimeout(350);
  }
  throw new Error(`Page ${pageNumber} never finished drawing in the app.`);
}

/** The zoom every picture is taken at: actual size, then Zoom in three times (1.25 each): 140 dpi. */
const CAPTURE_ZOOM = '195%';

/**
 * A fixed zoom, set the way an attorney sets it (Ctrl+1, then Zoom in three times).
 * The app opens a tab at "fit width", which follows the page being looked at:
 * in a file with portrait and landscape pages the same page would be drawn at
 * different sizes depending on where one came from.
 */
async function fixZoom({ app, page }) {
  await app.evaluate(({ Menu, BrowserWindow }) => {
    const find = (items) => {
      for (const item of items) {
        if (item.accelerator === 'CmdOrCtrl+1') return item;
        const inside = item.submenu ? find(item.submenu.items) : null;
        if (inside) return inside;
      }
      return null;
    };
    find(Menu.getApplicationMenu().items).click(undefined, BrowserWindow.getAllWindows()[0]);
  });
  const zoomIn = page.getByRole('button', { name: 'Zoom in', exact: true }).first();
  for (let press = 0; press < 3; press += 1) await zoomIn.click();
  await page.waitForFunction(
    (zoom) => document.body.innerText.includes(`· ${zoom} ·`),
    CAPTURE_ZOOM,
    {
      timeout: 15000,
    }
  );
}

/**
 * Every page as shown, written as PNG into `outDir` under `label`. Returns
 * the pictures (RGB) in page order.
 */
export async function capturePages(session, pageCount, outDir, label) {
  const { page } = session;
  await fixZoom(session);
  mkdirSync(outDir, { recursive: true });
  const pictures = [];
  for (let number = 1; number <= pageCount; number += 1) {
    await goToPage(page, number);
    const raw = await settledCanvas(page, number);
    const rgb = inflateSync(Buffer.from(raw.packed, 'base64'));
    const image = { ...picture(raw.width, raw.height, rgb), cssWidth: raw.cssWidth };
    writeFileSync(path.join(outDir, `${label}-p${number}.png`), toPng(image));
    pictures.push(image);
  }
  await goToPage(page, 1);
  return pictures;
}

/** How many pages the app says the open document has (the footer's "1 / 4"). */
export async function shownPageCount(page) {
  const text = await page.evaluate(() => document.body.innerText);
  const match = /·\s*\d+\s*\/\s*([\d,]+)\s*·/.exec(text);
  if (match === null) throw new Error('The footer does not show a page count.');
  return Number(match[1].replace(/,/g, ''));
}

/** The open document's id, from the viewer that is on screen (the page component's own prop). */
function visibleDocId() {
  const holder = [...document.querySelectorAll('[data-page]')].find(
    (element) => element.offsetParent !== null && element.querySelector(':scope > canvas') !== null
  );
  if (holder === undefined) return null;
  const key = Object.keys(holder).find((name) => name.startsWith('__reactFiber$'));
  for (let fiber = holder[key]; fiber; fiber = fiber.return) {
    const id = fiber.memoizedProps?.docId;
    if (typeof id === 'string') return id;
  }
  return null;
}

/** DEVELOPER PATH: the document's bytes as the app holds them right now. */
export async function inMemoryBytes(page) {
  const docId = await page.evaluate(visibleDocId);
  if (docId === null) throw new Error('Could not tell which document is on screen.');
  const packed = await page.evaluate(async (id) => {
    const { bytes } = await window.librarius.file.read(id);
    let text = '';
    for (let i = 0; i < bytes.length; i += 32768) {
      text += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
    }
    return btoa(text);
  }, docId);
  return Buffer.from(packed, 'base64');
}
