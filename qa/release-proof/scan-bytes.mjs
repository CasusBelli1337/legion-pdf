// The repo's own examiner: is this string ANYWHERE in this file's bytes, in any
// way a PDF can hold a string? It needs nothing but Node and pdf-lib, so the
// proof still means something on a machine with no forensic tools installed.
import { constants, inflateSync } from 'node:zlib';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFString,
  decodePDFRawStream,
} from 'pdf-lib';

const hex = (buffer) => buffer.toString('hex');

/** Every way one string can sit in a PDF, as [how, bytes]. All compared without regard to case. */
export function needleForms(term) {
  const plain = Buffer.from(term, 'latin1');
  const utf16be = Buffer.from(term, 'utf16le').swap16();
  const utf16le = Buffer.from(term, 'utf16le');
  const escaped = (escape) =>
    Buffer.from([...term].map((c) => (/[A-Za-z0-9]/.test(c) ? c : escape(c))).join(''), 'latin1');
  const code = (c) => c.charCodeAt(0);
  return [
    ['as plain text (PDFDocEncoding / UTF-8)', plain],
    ['as a hex string', Buffer.from(hex(plain), 'latin1')],
    ['as UTF-16BE', utf16be],
    ['as UTF-16LE', utf16le],
    ['as a UTF-16BE hex string', Buffer.from(hex(utf16be), 'latin1')],
    ['as a UTF-16LE hex string', Buffer.from(hex(utf16le), 'latin1')],
    ['as a #-escaped name', escaped((c) => `#${code(c).toString(16).padStart(2, '0')}`)],
    ['as XML with numeric entities', escaped((c) => `&#${code(c)};`)],
    ['as XML with hex entities', escaped((c) => `&#x${code(c).toString(16)};`)],
    ['as a percent-encoded address', escaped((c) => `%${code(c).toString(16).padStart(2, '0')}`)],
    ['with octal escapes', escaped((c) => `\\${code(c).toString(8).padStart(3, '0')}`)],
  ].filter(([, bytes], index, all) => all.findIndex(([, other]) => other.equals(bytes)) === index);
}

/** Inflate at every plausible zlib header – no trust in /Length, the xref or "stream" keywords. */
function* inflatedAnywhere(bytes) {
  for (
    let at = bytes.indexOf(0x78);
    at !== -1 && at < bytes.length - 2;
    at = bytes.indexOf(0x78, at + 1)
  ) {
    if (![0x01, 0x5e, 0x9c, 0xda].includes(bytes[at + 1])) continue;
    try {
      const body = inflateSync(bytes.subarray(at), {
        finishFlush: constants.Z_SYNC_FLUSH,
        maxOutputLength: 1 << 29,
      });
      if (body.length > 0) yield body;
    } catch {
      // Not a stream after all.
    }
  }
}

const ESCAPES = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };

function unescapeLiteral(body) {
  return body
    .replace(/\\([0-7]{1,3})/g, (_m, octal) => String.fromCharCode(parseInt(octal, 8) & 255))
    .replace(/\\\r?\n/g, '')
    .replace(/\\([\s\S])/g, (_m, c) => ESCAPES[c] ?? c);
}

/** Where the literal string opening at `start` closes (balanced brackets, escapes skipped). */
function literalEnd(text, start) {
  let depth = 0;
  for (let at = start; at < text.length; at += 1) {
    const c = text[at];
    if (c === '\\') at += 1;
    else if (c === '(') depth += 1;
    else if (c === ')' && --depth === 0) return at;
  }
  return -1;
}

/**
 * Every string operand end to end, nothing between them: a word split over
 * the pieces of a TJ array, or over separate Tj calls, reads whole again.
 * Only for bytes that hold text operators – a page picture is not walked.
 */
function joinedStrings(bytes) {
  const text = bytes.toString('latin1');
  if (!/T[jJ]/.test(text)) return null;
  const parts = [];
  for (let at = 0; at < text.length; at += 1) {
    if (text[at] === '(') {
      const end = literalEnd(text, at);
      if (end === -1) break;
      parts.push(unescapeLiteral(text.slice(at + 1, end)));
      at = end;
    } else if (text[at] === '<' && text[at + 1] !== '<') {
      const end = text.indexOf('>', at);
      const digits = end === -1 ? '' : text.slice(at + 1, end).replace(/\s/g, '');
      if (digits !== '' && /^[0-9A-Fa-f]+$/.test(digits)) {
        parts.push(Buffer.from(digits, 'hex').toString('latin1'));
        at = end;
      }
    }
  }
  return Buffer.from(parts.join(''), 'latin1');
}

/** Every string and name the parser finds, decoded the way a reader shows it. */
function decodedText(object) {
  try {
    return object.decodeText();
  } catch {
    return object.toString();
  }
}

const isTextValue = (object) =>
  object instanceof PDFString || object instanceof PDFHexString || object instanceof PDFName;

function dictOf(object) {
  if (object instanceof PDFStream) return object.dict;
  return object instanceof PDFDict ? object : null;
}

function decodedValues(object, out, seen) {
  if (isTextValue(object)) return void out.push(decodedText(object));
  if (object instanceof PDFArray)
    return void object.asArray().forEach((item) => decodedValues(item, out, seen));
  const dict = dictOf(object);
  if (dict === null || seen.has(dict)) return undefined;
  seen.add(dict);
  for (const [key, value] of dict.entries()) {
    decodedValues(key, out, seen);
    decodedValues(value, out, seen);
  }
  return undefined;
}

/** The file as a PDF parser sees it: every object written out, every stream decoded with all its filters. */
function* parsedPieces(document) {
  const values = [];
  const seen = new Set();
  for (const [, object] of document.context.enumerateIndirectObjects()) {
    decodedValues(object, values, seen);
    if (object instanceof PDFRawStream) {
      yield ['an object dictionary, as written', Buffer.from(object.dict.toString(), 'latin1')];
      try {
        const body = Buffer.from(decodePDFRawStream(object).decode());
        yield ['a stream decoded with all its filters', body];
        const joined = joinedStrings(body);
        if (joined !== null)
          yield ['a decoded stream, strings joined across text operators', joined];
      } catch {
        yield ['a stream the parser could not decode, raw', Buffer.from(object.contents)];
      }
    } else {
      yield ['an object, as written', Buffer.from(object.toString(), 'latin1')];
    }
  }
  yield [
    'a string or name value, decoded (bookmarks, fields, comments, attachment names, properties)',
    Buffer.from(values.join('\n'), 'utf8'),
  ];
  yield ['a string or name value, decoded', Buffer.from(values.join('\n'), 'latin1')];
}

/** Every piece of the file an examiner would look through, one at a time (pages rebuilt as pictures are big). */
export function* haystacks(bytes, document) {
  yield ['the raw file bytes (a hex editor)', bytes];
  const joinedRaw = joinedStrings(bytes);
  if (joinedRaw !== null) yield ['the raw bytes, strings joined across text operators', joinedRaw];
  for (const body of inflatedAnywhere(bytes)) {
    yield ['a stream inflated wherever a zlib header sits', body];
    const joined = joinedStrings(body);
    if (joined !== null) yield ['an inflated stream, strings joined across text operators', joined];
  }
  if (document !== null) yield* parsedPieces(document);
}

/**
 * Looks for each term in every piece. Returns `{ term: [where and how, ...] }`.
 * `extra` is more `[label, Buffer]` pieces (what the outside tools reported).
 */
export function findTerms(bytes, document, terms, extra = []) {
  const needles = terms.map((term) => [
    term,
    needleForms(term).map(([how, form]) => [how, form.toString('latin1').toLowerCase()]),
  ]);
  const hits = Object.fromEntries(terms.map((term) => [term, new Set()]));
  const look = (label, body) => {
    const text = body.toString('latin1').toLowerCase();
    for (const [term, forms] of needles) {
      for (const [how, form] of forms) if (text.includes(form)) hits[term].add(`${label} – ${how}`);
    }
  };
  for (const [label, body] of haystacks(bytes, document)) look(label, body);
  for (const [label, body] of extra) look(label, body);
  return Object.fromEntries(terms.map((term) => [term, [...hits[term]]]));
}

function reachableFrom(context) {
  const reached = new Set();
  const stack = Object.values(context.trailerInfo).filter((value) => value !== undefined);
  while (stack.length > 0) {
    const node = stack.pop();
    if (node instanceof PDFRef) {
      if (reached.has(node.tag)) continue;
      reached.add(node.tag);
      stack.push(context.lookup(node));
    } else if (node instanceof PDFArray) stack.push(...node.asArray());
    else if (node instanceof PDFDict) stack.push(...node.values());
    else if (node instanceof PDFStream) stack.push(...node.dict.values());
  }
  return reached;
}

function describe(object) {
  const dict =
    object instanceof PDFStream ? object.dict : object instanceof PDFDict ? object : null;
  if (dict === null) return object.constructor.name;
  const kind = [dict.get(PDFName.of('Type')), dict.get(PDFName.of('Subtype'))]
    .filter(Boolean)
    .join(' ');
  return `${object instanceof PDFStream ? 'stream' : 'dictionary'} ${kind}`.trim();
}

/** Objects no path from the trailer reaches (the file's own bookkeeping streams apart). */
function unreachableObjects(context) {
  const reached = reachableFrom(context);
  const lost = [];
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    const type = object instanceof PDFStream ? String(object.dict.get(PDFName.of('Type'))) : '';
    if (type === '/XRef' || type === '/ObjStm' || reached.has(ref.tag)) continue;
    lost.push(`${ref.tag}: ${describe(object)}`);
  }
  return lost;
}

/** One revision? Anything no path from the trailer reaches? */
export async function structureOf(bytes) {
  const text = bytes.toString('latin1');
  const report = {
    eofMarkers: (text.match(/%%EOF/g) ?? []).length,
    startxrefs: (text.match(/startxref/g) ?? []).length,
    prevPointers: (text.match(/\/Prev\s+\d+(?!\s+\d+\s+R)/g) ?? []).length,
    unreachable: [],
    document: null,
    error: null,
  };
  try {
    const document = await PDFDocument.load(bytes, {
      updateMetadata: false,
      throwOnInvalidObject: false,
    });
    report.unreachable = unreachableObjects(document.context);
    report.document = document;
    report.pages = document.getPageCount();
  } catch (error) {
    report.error = String(error.message ?? error);
  }
  return report;
}
