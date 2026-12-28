// What pdf.js – the app's own reader – reports about a file, outside the app:
// page text, comments, form values, bookmarks, attachments, properties and
// XMP. Used to search the saved file for the redacted terms, and to count
// bookmarks and form fields.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

function outlineTitles(items, out = []) {
  for (const item of items ?? []) {
    out.push(item.title);
    outlineTitles(item.items, out);
  }
  return out;
}

/** The first of the values that is there, as text. */
const text = (...values) =>
  String(values.find((value) => value !== undefined && value !== null) ?? '');

async function pageFacts(page) {
  const content = await page.getTextContent();
  const words = content.items.map((item) => item.str ?? '');
  const annotations = await page.getAnnotations({ intent: 'display' });
  const [left, bottom, right, top] = page.view;
  return {
    text: `${words.join(' ')}\n${words.join('')}`,
    // Each run of text with its box as fractions of the page, from the top left (unrotated pages).
    runs: content.items
      .filter((item) => (item.str ?? '').trim() !== '')
      .map((item) => ({
        text: item.str,
        x: (item.transform[4] - left) / (right - left),
        y: (top - item.transform[5] - item.height) / (top - bottom),
        width: item.width / (right - left),
        height: item.height / (top - bottom),
      })),
    annotations: annotations.map((a) => ({
      subtype: a.subtype,
      contents: text(a.contentsObj?.str, a.contents),
      author: text(a.titleObj?.str),
      field: text(a.fieldName),
      value: text(a.fieldValue),
      url: text(a.url, a.unsafeUrl),
      // The same fractions of the page as `runs`.
      x: (a.rect[0] - left) / (right - left),
      y: (top - a.rect[3]) / (top - bottom),
      width: (a.rect[2] - a.rect[0]) / (right - left),
      height: (a.rect[3] - a.rect[1]) / (top - bottom),
    })),
  };
}

/** Everything pdf.js can read from these bytes. Throws when pdf.js cannot open them. */
export async function readWithPdfjs(bytes) {
  const task = getDocument({
    data: new Uint8Array(bytes),
    verbosity: 0,
    useSystemFonts: false,
    isEvalSupported: false,
  });
  const document = await task.promise;
  try {
    const pages = [];
    for (let number = 1; number <= document.numPages; number += 1) {
      pages.push(await pageFacts(await document.getPage(number)));
    }
    const metadata = await document.getMetadata().catch(() => null);
    const attachments = (await document.getAttachments().catch(() => null)) ?? {};
    return {
      pageCount: document.numPages,
      pages,
      info: metadata?.info ?? {},
      xmp: metadata?.metadata?.getRaw?.() ?? '',
      bookmarks: outlineTitles(await document.getOutline().catch(() => null)),
      attachments: Object.values(attachments).map((file) => ({
        name: file.filename,
        content: Buffer.from(file.content ?? []).toString('latin1'),
      })),
    };
  } finally {
    await task.destroy();
  }
}

/** All of it as one text, for the term search. */
export function pdfjsText(facts) {
  return JSON.stringify(facts);
}
