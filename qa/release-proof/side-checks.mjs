// Rows that need a second look at a file: the layers of the mixed production,
// the controls (the same attack on the untouched original), and the comments
// that left the file.
import { readFileSync } from 'node:fs';
import { attackFile, stillHolds } from './attack.mjs';
import { row } from './checks.mjs';
import { readWithPdfjs } from './pdfjs-read.mjs';
import { readPagesBack } from './read-back.mjs';

const verdict = (ok) => (ok ? 'PASS' : 'FAIL');

/** Whether the checklist offered the printing layer on a line of its own, and left it unticked. */
function printLayerLine(checklist) {
  const words = (line) => `${line.label} ${line.note}`;
  const line = checklist.find(
    (entry) => /print/i.test(words(entry)) && /layer/i.test(words(entry))
  );
  if (line === undefined) {
    const none =
      'no such line was offered in this run – the page pictures and the two rows above carry the check';
    return row('layers: the checklist lists the printing layer by itself', 'NOTE', none);
  }
  const name = "layers: the printing layer's checklist line is unticked by default";
  return row(name, verdict(!line.checked), `"${line.label}"`);
}

/**
 * The layer rows: the switched-off layer's text must be out of the file; the
 * layer that is hidden on screen but prints must still be there, and must not
 * have been ticked for removal by default.
 */
export async function layerRows(doc, record, attack) {
  if (doc.layers === undefined) return [];
  const left = await stillHolds(record.savedPath, doc.layers.mustGo);
  const text = attack.pdfjs.pages?.[doc.layers.page - 1]?.text ?? '';
  const stayed = text.includes(doc.layers.mustStay);
  return [
    row(
      "layers: the switched-off layer's text is out of the file",
      verdict(left.length === 0),
      left.length === 0
        ? 'not found in any encoding'
        : `still there: ${left.slice(0, 3).join(' | ')}`
    ),
    row(
      'layers: the layer that is hidden on screen but prints was NOT removed',
      verdict(stayed),
      stayed
        ? 'its text is still in the saved file'
        : 'its text is gone – a reader of the paper copy would have seen it (red team R6-H1)'
    ),
    printLayerLine(record.hidden.checklist),
  ];
}

function byteControl(doc, original) {
  const name = 'control: the byte scan finds the terms in the untouched original';
  if (doc.ocr !== undefined) {
    const scan =
      'not applicable – the original is a scan with no text; the picture read-back is the control';
    return row(name, 'NOTE', scan);
  }
  const blind = doc.terms.filter((term) => original.found[term.text].length === 0);
  if (blind.length > 0) {
    return row(name, 'FAIL', `the scan is blind to ${blind.map((term) => term.text).join(', ')}`);
  }
  const places = doc.terms.map(
    (term) => `"${term.text}" in ${original.found[term.text].length} places`
  );
  return row(name, 'PASS', places.join('; '));
}

function readBackControl(doc, readBack) {
  const name = 'control: the picture read-back sees the terms in the untouched original';
  const unseen = doc.terms.filter((term) => readBack[term.text].length === 0);
  if (unseen.length === 0) return row(name, 'PASS', 'both terms read off the original pages');
  const which = unseen.map((term) => `"${term.text}"`).join(', ');
  const why = `Tesseract cannot read ${which} even in the original, so its clean result on the saved file proves nothing for that term`;
  return row(name, 'WARN', why);
}

/** The same attack on the UNTOUCHED original must find the terms, or a clean result means nothing. */
export async function controlRows(doc, tools, scratch, appDir) {
  const terms = doc.terms.map((term) => term.text);
  const original = await attackFile(doc.file, terms, tools, scratch, appDir);
  const rows = [byteControl(doc, original)];
  const readBack = readPagesBack(tools, doc.file, original.structure.pages, terms, scratch);
  if (readBack !== null) rows.push(readBackControl(doc, readBack));
  return rows;
}

/**
 * Comments of the original that are not in the saved file, page by page. A
 * comment may leave only when the app said so (it quoted a redacted term, or
 * it sat on a page that became a picture); its icon is then left out of the
 * picture comparison.
 */
export async function goneComments(doc, record, attack) {
  const original = await readWithPdfjs(readFileSync(doc.file));
  const key = (a) => `${a.subtype}|${a.contents}`;
  const isComment = (a) => !['Widget', 'Link', 'Popup'].includes(a.subtype);
  const pages = original.pages.map((page, index) => {
    const kept = (attack.pdfjs.pages[index]?.annotations ?? []).map(key);
    return page.annotations.filter((a) => isComment(a) && !kept.includes(key(a)));
  });
  const where = pages.flatMap((list, index) => list.map((a) => `page ${index + 1} ${a.subtype}`));
  if (where.length === 0) return { pages, rows: [] };
  const reports = record.rounds.map((round) => round.text ?? '').join('\n');
  const said = /Removed [\d,]+ comments?|other markup on the redacted pages/.exec(reports);
  const detail =
    said === null
      ? `gone without a word: ${where.join(', ')}`
      : `${where.join(', ')} – the redaction report says "${said[0]}…"`;
  const name = 'receipts: every comment that left the file was reported';
  return { pages, rows: [row(name, verdict(said !== null), detail)] };
}
