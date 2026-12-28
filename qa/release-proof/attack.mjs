// The attack on one saved file: everything opposing counsel's examiner would
// try, with whatever tools this machine has. The repo's own scanner always
// runs; each outside tool adds its own view of the file and is named on the
// report as run or skipped.
import { mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { PDFDict, PDFName, PDFStream } from 'pdf-lib';
import { pdfjsText, readWithPdfjs } from './pdfjs-read.mjs';
import { findTerms, structureOf } from './scan-bytes.mjs';
import { run } from './tools.mjs';

const HERE = import.meta.dirname;
const squeeze = (buffer) => Buffer.from(buffer.toString('latin1').replace(/\s+/g, ''), 'latin1');

/** A text tool's output twice: as printed, and with all white space out (a term wrapped over two lines). */
function textPieces(label, output) {
  return [
    [label, output],
    [`${label}, line breaks and spaces removed`, squeeze(output)],
  ];
}

function popplerPieces(tools, pdf, scratch) {
  const pieces = [];
  for (const mode of [[], ['-layout'], ['-raw']]) {
    pieces.push(
      ...textPieces(`pdftotext ${mode.join(' ')}`.trim(), run(tools.pdftotext, [...mode, pdf, '-']))
    );
  }
  if (tools.pdfinfo !== null) {
    for (const flag of ['-meta', '-dests', '-js', '-struct-text']) {
      pieces.push([`pdfinfo ${flag}`, run(tools.pdfinfo, [flag, pdf])]);
    }
    pieces.push(['pdfinfo', run(tools.pdfinfo, [pdf])]);
  }
  if (tools.pdfdetach !== null)
    pieces.push(['pdfdetach -list', run(tools.pdfdetach, ['-list', pdf])]);
  if (tools.pdfimages !== null) {
    const dir = path.join(scratch, 'images');
    mkdirSync(dir, { recursive: true });
    run(tools.pdfimages, ['-all', pdf, path.join(dir, 'img')]);
    const files = readdirSync(dir).map((name) => readFileSync(path.join(dir, name)));
    pieces.push(['pdfimages -all (the pictures, as files)', Buffer.concat(files)]);
    rmSync(dir, { recursive: true, force: true });
  }
  return pieces;
}

function otherToolPieces(tools, pdf, scratch) {
  const pieces = [];
  if (tools.gs !== null) {
    const args = [
      '-q',
      '-dNOPAUSE',
      '-dBATCH',
      '-dSAFER',
      '-sDEVICE=txtwrite',
      '-sOutputFile=-',
      pdf,
    ];
    pieces.push(...textPieces('Ghostscript txtwrite', run(tools.gs, args)));
  }
  if (tools.mutool !== null) {
    pieces.push(
      ...textPieces(
        'mutool draw -F text',
        run(tools.mutool, ['draw', '-q', '-F', 'text', '-o', '-', pdf])
      )
    );
    pieces.push([
      'mutool show (every object)',
      run(tools.mutool, ['show', pdf, 'trailer', 'grep']),
    ]);
  }
  if (tools.qpdf !== null) {
    const out = path.join(scratch, 'qdf.pdf');
    run(tools.qpdf, ['--qdf', '--object-streams=disable', '--decode-level=all', pdf, out]);
    try {
      pieces.push(['qpdf --qdf (every stream decoded)', readFileSync(out)]);
    } catch {
      pieces.push(['qpdf --qdf', Buffer.from('[tool failed: qpdf]')]);
    }
    rmSync(out, { force: true });
  }
  return pieces;
}

/** pikepdf and pymupdf, when python has them. Returns their pieces and qpdf's own unreachable list. */
function pythonPieces(tools, pdf, scratch) {
  if (tools.pikepdf === null && tools.pymupdf === null) return { pieces: [], unreachable: null };
  const dump = path.join(scratch, 'python-dump.bin');
  const said = run(tools.python, [path.join(HERE, 'extra_checks.py'), pdf, dump]).toString('utf8');
  try {
    const report = JSON.parse(said);
    const body = readFileSync(dump);
    return {
      pieces: [
        ['pikepdf / pymupdf (objects unparsed, streams decoded, text, comments, fields)', body],
        ['pikepdf / pymupdf, white space removed', squeeze(body)],
      ],
      unreachable:
        report.pikepdf.ran && report.pikepdf.error === null ? report.pikepdf.unreachable : null,
    };
  } catch {
    return {
      pieces: [['pikepdf / pymupdf', Buffer.from('[tool failed: extra_checks.py]')]],
      unreachable: null,
    };
  } finally {
    rmSync(dump, { force: true });
  }
}

function parsedJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The red team's own scanner, where it is installed: its verdict per term, in its own words. */
function redTeamVerdict(tools, pdf, terms, appDir) {
  if (tools.redTeamScanner === null) return null;
  const env = { ...process.env, REDTEAM_REPO: appDir };
  const said = run(tools.python, [tools.redTeamScanner, pdf, ...terms], { env }).toString('utf8');
  const structure = run(tools.python, [tools.redTeamScanner, '--report', pdf], { env }).toString(
    'utf8'
  );
  const recovered = {};
  let current = null;
  for (const line of said.split('\n')) {
    const head = /^(RECOVERED|not found) (.*)$/.exec(line);
    if (head !== null) {
      current = head[2].trim();
      recovered[current] = [];
    } else if (current !== null && line.trim() !== '') recovered[current].push(line.trim());
  }
  const report = parsedJson(structure);
  const complete = terms.every((term) => recovered[term] !== undefined) && report !== null;
  return { complete, recovered, structure: report, raw: complete ? '' : said.slice(-600) };
}

/** What is left of the document's properties, XMP and the other carriers of hidden information. */
function carriers(document) {
  const context = document.context;
  const info =
    context.trailerInfo.Info === undefined ? undefined : context.lookup(context.trailerInfo.Info);
  const properties = {};
  if (info instanceof PDFDict) {
    for (const [key, value] of info.entries()) {
      const text = typeof value.decodeText === 'function' ? value.decodeText() : value.toString();
      if (text.trim() !== '') properties[key.decodeText()] = text;
    }
  }
  let xmpStreams = 0;
  for (const [, object] of context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFStream)) continue;
    const kind = `${object.dict.get(PDFName.of('Type'))} ${object.dict.get(PDFName.of('Subtype'))}`;
    if (/\/Metadata|\/XML/.test(kind)) xmpStreams += 1;
  }
  return {
    properties,
    xmpStreams,
    catalogKeys: document.catalog.keys().map((key) => key.decodeText()),
  };
}

/**
 * Attacks `pdf`. `terms` are strings that must not be in it; `mustStay` are
 * strings that must still be (checked by the caller from `pdfjs`).
 */
export async function attackFile(pdf, terms, tools, scratch, appDir) {
  mkdirSync(scratch, { recursive: true });
  const bytes = readFileSync(pdf);
  const structure = await structureOf(bytes);
  const pdfjs = await readWithPdfjs(bytes).catch((error) => ({
    error: String(error.message ?? error),
  }));
  const python = pythonPieces(tools, pdf, scratch);
  const extra = [
    ...textPieces(
      'pdf.js (text, comments, fields, bookmarks, attachments, properties)',
      Buffer.from(pdfjsText(pdfjs), 'utf8')
    ),
    ...popplerPieces(tools, pdf, scratch),
    ...otherToolPieces(tools, pdf, scratch),
    ...python.pieces,
  ];
  const failedTools = extra
    .filter(([, body]) => body.includes('[tool failed'))
    .map(([label]) => label);
  const squeezedTerms = terms.map((term) => term.replace(/\s+/g, ''));
  const hits = findTerms(
    bytes,
    structure.document,
    [...new Set([...terms, ...squeezedTerms])],
    extra
  );
  const found = Object.fromEntries(
    terms.map((term) => [
      term,
      [...new Set([...hits[term], ...(hits[term.replace(/\s+/g, '')] ?? [])])],
    ])
  );
  return {
    bytes: bytes.length,
    structure: { ...structure, document: undefined },
    qpdfUnreachable: python.unreachable,
    carriers: structure.document === null ? null : carriers(structure.document),
    pdfjs,
    found,
    failedTools,
    redTeam: redTeamVerdict(tools, pdf, terms, appDir),
  };
}

/** A further string search with the same scanner (a layer's text that must be gone). */
export async function stillHolds(pdf, text) {
  const bytes = readFileSync(pdf);
  const structure = await structureOf(bytes);
  return findTerms(bytes, structure.document, [text])[text];
}
