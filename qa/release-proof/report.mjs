// The plain table the proof ends with, and the JSON beside it.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export function cmpBytes(a, b) {
  return readFileSync(a).equals(readFileSync(b));
}

const GROUPS = [
  'flow',
  'control',
  'bytes',
  'structure',
  'metadata',
  'receipts',
  'layers',
  'save',
  'pictures',
];
const groupOf = (check) => check.split(':')[0].split(' ')[0];

/** FAIL beats WARN beats PASS; NOTE never changes a verdict. */
function worst(rows) {
  if (rows.some((r) => r.status === 'FAIL')) return 'FAIL';
  if (rows.some((r) => r.status === 'WARN')) return 'warn';
  return rows.some((r) => r.status === 'PASS') ? 'pass' : '-';
}

export const proved = (result) =>
  result.rows.length > 0 && !result.rows.some((r) => r.status === 'FAIL');

function clip(text, width) {
  const flat = text.replace(/\s+/g, ' ');
  return flat.length > width ? `${flat.slice(0, width - 1)}…` : flat;
}

function documentBlock(result, index, detailWidth) {
  const pages =
    result.record === null ? '?' : `${result.record.pagesIn} in, ${result.record.pagesOut} out`;
  const lines = [
    `\n${index + 1}. ${result.doc.title} – ${proved(result) ? 'PROVED' : 'NOT PROVED'}  (pages ${pages}; ${result.seconds} s)`,
    `   source: ${result.doc.made}`,
  ];
  for (const r of result.rows)
    lines.push(`   ${r.status.padEnd(4)}  ${r.check}\n         ${clip(r.detail, detailWidth)}`);
  return lines.join('\n');
}

function summaryTable(results) {
  const head = ['document', 'pages in/out', ...GROUPS, 'result'];
  const body = results.map((result) => [
    result.doc.title,
    result.record === null ? '?' : `${result.record.pagesIn}/${result.record.pagesOut}`,
    ...GROUPS.map((group) => worst(result.rows.filter((r) => groupOf(r.check) === group))),
    proved(result) ? 'PROVED' : 'NOT PROVED',
  ]);
  const widths = head.map((_, i) =>
    Math.max(head[i].length, ...body.map((cells) => cells[i].length))
  );
  const line = (cells) => cells.map((cell, i) => cell.padEnd(widths[i])).join('  ');
  return [line(head), line(widths.map((w) => '-'.repeat(w))), ...body.map(line)].join('\n');
}

function toolBlock(toolLines) {
  const ran = toolLines.filter((t) => t.present).map((t) => t.name);
  const skipped = toolLines.filter((t) => !t.present);
  const lines = [`Tools that ran: ${ran.join(', ')}`];
  for (const tool of skipped) lines.push(`WARN  skipped ${tool.name} (${tool.need}): ${tool.what}`);
  return lines.join('\n');
}

/** The whole report as text. `detailWidth` clips the detail lines (0 = do not clip). */
function passLine(partial) {
  if (partial) {
    return 'RESULT: PARTIAL RUN – the checks that ran held, but only the full run is the release proof.';
  }
  return 'RESULT: PASS – every required check held on every document.';
}

export function reportText(report, detailWidth = 0) {
  const { results, toolLines, header, expectedDocuments, partial } = report;
  const width = detailWidth === 0 ? Number.MAX_SAFE_INTEGER : detailWidth;
  const provedCount = results.filter(proved).length;
  const pagesOk = results.every(
    (result) => result.record !== null && result.record.pagesIn === result.record.pagesOut
  );
  const failures = results.flatMap((result) =>
    result.rows.filter((r) => r.status === 'FAIL').map((r) => `${result.doc.title}: ${r.check}`)
  );
  const ok = provedCount === expectedDocuments && results.length === expectedDocuments && pagesOk;
  return [
    header,
    toolBlock(toolLines),
    ...results.map((result, index) => documentBlock(result, index, width)),
    '',
    summaryTable(results),
    '',
    `Count check: ${expectedDocuments} documents in, ${results.length} run, ${provedCount} proved; pages in = pages out for ${results.filter((r) => r.record !== null && r.record.pagesIn === r.record.pagesOut).length} of ${results.length}.`,
    ok
      ? passLine(partial)
      : `RESULT: FAIL – ${failures.length} required check(s) did not hold:\n${failures.map((f) => `  - ${f}`).join('\n')}`,
    '',
  ].join('\n');
}

export function releaseOk({ results, expectedDocuments }) {
  return (
    results.length === expectedDocuments &&
    results.every(proved) &&
    results.every(
      (result) => result.record !== null && result.record.pagesIn === result.record.pagesOut
    )
  );
}

export function writeReport(outDir, report) {
  writeFileSync(path.join(outDir, 'report.txt'), reportText(report));
  const json = {
    ...report,
    results: report.results.map((result) => ({ ...result, doc: { ...result.doc } })),
  };
  writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(json, null, 1));
}
