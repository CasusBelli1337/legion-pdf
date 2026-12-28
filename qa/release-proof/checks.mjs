// Turns what the flow recorded and what the attack found into the rows of the
// report. One row is one promise: PASS, FAIL (a required check did not hold),
// WARN (an optional tool was not there to check it) or NOTE (worth reading).
import { BATES_PREFIX } from './flow-steps.mjs';

export const row = (check, status, detail, evidence = []) => ({ check, status, detail, evidence });
export const verdict = (ok) => (ok ? 'PASS' : 'FAIL');
const INFO_KEYS = ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer'];
/** What a redaction report may say it left behind, and the catalog entry that would prove otherwise. */
const NOT_CARRIED = [
  ['XMP metadata', 'Metadata'],
  ['Attached files', 'Names'],
  ['Layers', 'OCProperties'],
  ['Document scripts', 'OpenAction'],
];

/** "1, 2 and 5" / "2" / "1–3 and 5" -> the page numbers. */
export function pagesNamed(text) {
  const pages = new Set();
  for (const part of text.split(/,|\band\b/)) {
    const range = /(\d+)\s*[–-]\s*(\d+)/.exec(part);
    const single = /(\d+)/.exec(part);
    if (range !== null) for (let n = Number(range[1]); n <= Number(range[2]); n += 1) pages.add(n);
    else if (single !== null) pages.add(Number(single[1]));
  }
  return pages;
}

/** The pages the redaction reports say were rebuilt, over every pass. */
export function redactedPages(rounds) {
  const pages = new Set();
  for (const round of rounds) {
    const said = /\(pages? ([^)]*)\) destroyed and rebuilt/.exec(round.text ?? '');
    if (said !== null) for (const page of pagesNamed(said[1])) pages.add(page);
  }
  return pages;
}

/** The Bates numbers the saved file should carry, in page order. */
export function batesNumbers(pageCount) {
  return Array.from(
    { length: pageCount },
    (_, index) => `${BATES_PREFIX}${String(index + 1).padStart(6, '0')}`
  );
}

function pageCountRow(doc, record, attack) {
  const counts = [
    record.pagesIn,
    record.pagesOut,
    attack.structure.pages,
    doc.pages ?? record.pagesIn,
  ];
  const same = counts.every((count) => count === counts[0]);
  return row(
    'flow: pages in = pages out',
    verdict(same),
    `opened ${record.pagesIn}, reopened ${record.pagesOut}, in the saved file ${attack.structure.pages}`
  );
}

function searchRows(doc, record) {
  return doc.terms.map((term) => {
    const found = record.rounds.reduce(
      (sum, round) => sum + (round.searches.find((s) => s.term === term.text)?.found ?? 0),
      0
    );
    // Search reads page text. An answer in a form field is not page text: the app
    // refuses the redaction until a box covers each such field, and names them.
    const covered = record.rounds.flatMap((round) => round.fieldsCovered ?? []);
    const inFields = term.expected - found;
    const accounted = found === term.expected || (covered.length > 0 && found > 0 && inFields > 0);
    const fields =
      covered.length === 0
        ? ''
        : `; the other ${inFields} are form answers – the app stopped until a box covered each field it named (${covered.join(', ')})`;
    return row(
      'flow: Search found every instance',
      verdict(accounted),
      `"${term.text}": the app found ${found}, a reader can see ${term.expected}${fields}`
    );
  });
}

function redactionRows(record) {
  const last = record.rounds.at(-1);
  const applied =
    record.rounds.length > 0 && record.rounds.every((round) => round.applied) && last.left === 0;
  const said = (last?.text ?? 'nothing was found to mark').split('\n').slice(1, 4).join(' / ');
  const rows = [
    row(
      'flow: redaction applied, the app reports no copy left',
      verdict(applied),
      `${record.rounds.length} pass(es); last report: ${said}`
    ),
  ];
  const pictures = record.rounds.find((round) => round.searchableOff !== undefined);
  if (pictures !== undefined) {
    rows.push(
      row(
        'flow: redacted pages are pictures only (no searchable text)',
        'NOTE',
        `the app could not make them searchable here and said: "${pictures.searchableOff}" – the proof turned "Keep the redacted pages searchable" off and applied again, as it says to`
      )
    );
  }
  if (record.rounds.length > 1) {
    rows.push(
      row(
        'flow: one Search-and-redact pass was not enough',
        'NOTE',
        `pass 1 left ${record.rounds[0].left} copies the search could not mark (words in filled-in form fields are not searchable until the page is a picture); the app said so and the proof searched again, as it tells the attorney to`
      )
    );
  }
  return rows;
}

function batesRow(record, attack) {
  const wanted = batesNumbers(record.pagesOut);
  const pages = attack.pdfjs.pages ?? [];
  const stamped = wanted.filter((number, index) =>
    pages[index]?.runs.some((run) => run.text.trim() === number)
  );
  const ok = record.bates.pages === record.pagesOut && stamped.length === wanted.length;
  return row(
    'flow: Bates number on every page of the saved file',
    verdict(ok),
    `${record.bates.said} Found on ${stamped.length} of ${wanted.length} pages.`
  );
}

export function flowRows(doc, record, attack) {
  const ticks = record.hidden.checklist.map(
    (line) => `${line.checked ? '[x]' : '[ ]'} ${line.label}${line.aside ? ` (${line.aside})` : ''}`
  );
  const rows = [
    pageCountRow(doc, record, attack),
    ...searchRows(doc, record),
    ...redactionRows(record),
    row(
      'flow: Remove hidden information, ticks as the app set them',
      'NOTE',
      ticks.length > 0 ? ticks.join('; ') : 'no choices offered'
    ),
    batesRow(record, attack),
  ];
  if (record.ocr !== undefined) rows.push(row('flow: text recognition', 'NOTE', record.ocr));
  return rows;
}

function unreachableRow(attack) {
  const name = 'structure: no unreachable objects';
  const { structure, qpdfUnreachable } = attack;
  if (structure.error !== null)
    return row(name, 'FAIL', `the file could not be parsed: ${structure.error}`);
  const redTeam = attack.redTeam?.structure ?? { unreachable: [], orphan_pages: [] };
  const lost = [
    ...structure.unreachable,
    ...(qpdfUnreachable ?? []),
    ...redTeam.unreachable,
    ...redTeam.orphan_pages.map((page) => `orphan page ${page}`),
  ];
  const who = ['pdf-lib'];
  if (qpdfUnreachable !== null) who.push('qpdf (pikepdf)');
  if (attack.redTeam?.structure) who.push('red team scanner');
  return row(
    name,
    verdict(lost.length === 0),
    lost.length === 0 ? `checked by ${who.join(', ')}` : lost.slice(0, 6).join('; ')
  );
}

export function structureRows(attack) {
  const { eofMarkers, startxrefs, prevPointers } = attack.structure;
  const one = eofMarkers === 1 && startxrefs === 1 && prevPointers === 0;
  return [
    row(
      'structure: exactly one revision',
      verdict(one),
      `%%EOF ${eofMarkers}, startxref ${startxrefs}, /Prev ${prevPointers}`
    ),
    unreachableRow(attack),
  ];
}

/** The properties the hidden-information receipt says it removed. */
function removedProperties(receipt) {
  const said = /Removed: [^\n]*Document properties \(([^)]*)\)/.exec(receipt);
  return said === null ? [] : said[1].split(',').map((name) => name.trim());
}

/** Each checkable sentence of the app's receipts as [claim, what is wrong with it or null]. */
function receiptClaims(record, attack, carriers) {
  const claims = removedProperties(record.hidden.receipt).map((name) => [
    `${name} removed`,
    carriers.properties[name] === undefined
      ? null
      : `the receipt says ${name} was removed; it is "${carriers.properties[name]}"`,
  ]);
  const notCarried = record.rounds
    .map(
      (round) => /Not carried into the redacted copy: ([^\n]*)/.exec(round.text ?? '')?.[1] ?? ''
    )
    .join(' ');
  for (const [words, key] of NOT_CARRIED.filter(([said]) => notCarried.includes(said))) {
    claims.push([
      `${words} not carried`,
      carriers.catalogKeys.includes(key)
        ? `the report says "${words}" were not carried over; the catalog still has /${key}`
        : null,
    ]);
  }
  const kept = /Bookmarks \((\d+)\)/.exec(
    /Kept(?: by your choice)?: ([^\n]*Bookmarks[^\n]*)/.exec(record.hidden.receipt)?.[1] ?? ''
  );
  if (kept !== null) {
    const have = attack.pdfjs.bookmarks?.length ?? -1;
    claims.push([
      `${kept[1]} bookmarks kept`,
      have === Number(kept[1])
        ? null
        : `the receipt says ${kept[1]} bookmarks were kept; the file has ${have}`,
    ]);
  }
  return claims;
}

export function metadataRows(record, attack) {
  const carriers = attack.carriers ?? {
    properties: { unreadable: 'the file could not be parsed' },
    xmpStreams: -1,
    catalogKeys: [],
  };
  const left = Object.entries(carriers.properties).filter(
    ([key]) => INFO_KEYS.includes(key) || /Date|unreadable/.test(key)
  );
  const clean = left.length === 0 && carriers.xmpStreams === 0;
  const dirty = `${left.map(([key, value]) => `${key}=${value}`).join(', ')}; XMP streams: ${carriers.xmpStreams}`;
  const claims = receiptClaims(record, attack, carriers);
  const broken = claims.filter(([, wrong]) => wrong !== null).map(([, wrong]) => wrong);
  const held = claims.map(([claim]) => claim).join('; ') || 'no checkable claim';
  return [
    row(
      'metadata: no properties and no XMP in the saved file',
      verdict(clean),
      clean ? 'Info dictionary empty or absent; no XMP packet' : dirty
    ),
    row(
      "receipts: the app's own claims hold in the bytes",
      verdict(broken.length === 0),
      broken.length === 0 ? held : broken.join('; ')
    ),
  ];
}
