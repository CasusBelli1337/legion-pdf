import { createRequire } from 'node:module';
import { StandardFontEmbedder, StandardFonts } from 'pdf-lib';

const require = createRequire(import.meta.url);
const { DOMParser } = createRequire(require.resolve('mammoth'))('@xmldom/xmldom');
const font = StandardFontEmbedder.for(StandardFonts.TimesRoman);
const TOLERANCE_PT = 2;
const EXPECTED = {
  'caption horizontal': [169.92],
  'caption vertical': [72],
  'table horizontal': [216, 216, 216],
  'table vertical': [72, 72, 72],
  'underline Filed inventory noted': [99.36],
  'underline Clerk verified copies': [101.04],
};

const children = (node) => Array.from(node.childNodes).filter((child) => child.nodeType === 1);
const byTag = (node, name) => children(node).filter((child) => child.nodeName === `w:${name}`);
const first = (node, name) => byTag(node, name)[0];
const attr = (node, name) => node?.getAttribute(`w:${name}`);
const textOf = (node) =>
  Array.from(node.getElementsByTagName('w:t'), (text) => text.textContent).join('');
const active = (node) =>
  Boolean(node) && !['0', 'false', 'off', 'nil', 'none'].includes(attr(node, 'val'));

function measure(node, name, factor) {
  const value = attr(node, name);
  if (!value || !Number.isFinite(Number(value)) || Number(value) <= 0) {
    throw new Error(`Missing or invalid Word measurement w:${name}`);
  }
  return Number(value) / factor;
}

function pagesOf(xml) {
  const fail = (error) => {
    throw new Error(`Cannot read scan-lines.docx: ${error}`);
  };
  const document = new DOMParser({ errorHandler: fail }).parseFromString(xml, 'application/xml');
  const body = document.getElementsByTagName('w:body').item(0);
  if (!body) throw new Error('Word document has no body.');
  const pages = [[]];
  let sectionBreak = false;
  for (const block of children(body)) {
    if (block.nodeName === 'w:sectPr') continue;
    const properties = first(block, 'pPr') ?? block;
    if (sectionBreak || active(first(properties, 'pageBreakBefore'))) pages.push([]);
    pages.at(-1).push(block);
    sectionBreak = Boolean(first(properties, 'sectPr'));
  }
  return pages;
}

/** In Word, an underline is the advance of its run at the stored font size and scale. */
function underlineWidth(run, properties) {
  const name = attr(first(properties, 'rFonts'), 'ascii');
  if (
    name !== 'Times New Roman' ||
    active(first(properties, 'b')) ||
    active(first(properties, 'i'))
  ) {
    throw new Error(`Unexpected scan underline font or style: ${name}`);
  }
  const size = measure(first(properties, 'sz'), 'val', 2);
  const scale = first(properties, 'w');
  return font.widthOfTextAtSize(textOf(run), size) * (scale ? measure(scale, 'val', 100) : 1);
}

function underlines(paragraph) {
  const lengths = [];
  let length = 0;
  for (const run of byTag(paragraph, 'r')) {
    const properties = first(run, 'rPr') ?? run;
    if (active(first(properties, 'u'))) {
      length += underlineWidth(run, properties);
    } else if (length > 0) {
      lengths.push(length);
      length = 0;
    }
  }
  if (length > 0) lengths.push(length);
  return lengths;
}

/** Cell borders share edges. Count each continuous line of the grid once. */
function traces(lines, sizes) {
  return lines.flatMap((line) => {
    const lengths = [];
    let length = 0;
    sizes.forEach((size, index) => {
      if (line.has(index)) length += size;
      else if (length > 0) {
        lengths.push(length);
        length = 0;
      }
    });
    if (length > 0) lengths.push(length);
    return lengths;
  });
}

function tableRules(table) {
  const columns = byTag(first(table, 'tblGrid'), 'gridCol').map((column) =>
    measure(column, 'w', 20)
  );
  const rows = byTag(table, 'tr');
  const heights = rows.map((row) => {
    const height = first(first(row, 'trPr'), 'trHeight');
    if (attr(height, 'hRule') !== 'exact') throw new Error('Scan table row has no exact height.');
    return measure(height, 'val', 20);
  });
  const horizontal = Array.from({ length: rows.length + 1 }, () => new Set());
  const vertical = Array.from({ length: columns.length + 1 }, () => new Set());
  rows.forEach((row, y) => {
    const cells = byTag(row, 'tc');
    if (cells.length !== columns.length)
      throw new Error('Scan table does not match its Word grid.');
    cells.forEach((cell, x) => {
      const borders = first(first(cell, 'tcPr'), 'tcBorders');
      if (active(first(borders, 'top'))) horizontal[y].add(x);
      if (active(first(borders, 'bottom'))) horizontal[y + 1].add(x);
      if (active(first(borders, 'left'))) vertical[x].add(y);
      if (active(first(borders, 'right'))) vertical[x + 1].add(y);
    });
  });
  return { horizontal: traces(horizontal, columns), vertical: traces(vertical, heights) };
}

function tableName(table) {
  const text = textOf(table);
  if (text.includes('Bramble Fen Studio')) return 'caption';
  if (text.includes('Sample') && text.includes('Checked')) return 'table';
  return 'unidentified table';
}

function rulesOf(blocks) {
  const found = new Map();
  const add = (kind, lengths) => {
    if (lengths.length > 0) found.set(kind, [...(found.get(kind) ?? []), ...lengths]);
  };
  for (const block of blocks) {
    const hasBorders = ['pBdr', 'tblBorders'].some((tag) =>
      Array.from(block.getElementsByTagName(`w:${tag}`)).some((borders) =>
        children(borders).some(active)
      )
    );
    const hasLeader = Array.from(block.getElementsByTagName('w:tab')).some(
      (tab) => attr(tab, 'leader') === 'underscore'
    );
    if (hasBorders || hasLeader)
      throw new Error('Unexpected paragraph rule, table-wide border or underscore leader.');
    if (block.nodeName === 'w:tbl') {
      const name = tableName(block);
      for (const [side, lengths] of Object.entries(tableRules(block)))
        add(`${name} ${side}`, lengths);
      continue;
    }
    if (block.nodeName === 'w:p') add(`underline ${textOf(block)}`, underlines(block));
  }
  return found;
}

export function checkScanLines(xml, check) {
  const pages = pagesOf(xml);
  check(pages.length === 2, `scan-lines.pdf Word page blocks (${pages.length}/2)`);
  for (const [index, blocks] of pages.entries()) {
    const found = rulesOf(blocks);
    const keys = new Set([...Object.keys(EXPECTED), ...found.keys()]);
    for (const label of keys) {
      const expected = EXPECTED[label] ?? [];
      const actual = (found.get(label) ?? []).sort((a, b) => a - b);
      const ok =
        actual.length === expected.length &&
        actual.every((length, i) => Math.abs(length - expected[i]) <= TOLERANCE_PT);
      const format = (lengths) => lengths.map((length) => length.toFixed(2)).join(', ') || 'none';
      check(
        ok,
        `scan-lines.pdf page ${index + 1} ${label} (${actual.length}/${expected.length}; ${format(actual)} vs ${format(expected)} pt)`
      );
    }
  }
}
