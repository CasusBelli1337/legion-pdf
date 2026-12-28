// The rows about the bytes of the saved file: each term nowhere in it, by the
// repo's own scanner, by the red team's where it is installed, and (with
// Tesseract) by reading the pages back as pictures.
import { row, verdict } from './checks.mjs';

function redTeamRow(doc, attack) {
  const name = "bytes: the red team's scanner (forensic.py) recovers neither term";
  if (attack.redTeam === null)
    return row(
      name,
      'WARN',
      "skipped – the scanner (or pikepdf) is not on this machine; the repo's own scanner ran"
    );
  if (!attack.redTeam.complete)
    return row(name, 'FAIL', `the scanner did not give a verdict: ${attack.redTeam.raw}`);
  const recovered = doc.terms.filter((term) => attack.redTeam.recovered[term.text].length > 0);
  if (recovered.length === 0)
    return row(name, 'PASS', doc.terms.map((term) => `"${term.text}" not found`).join('; '));
  return row(
    name,
    'FAIL',
    recovered
      .map(
        (term) => `"${term.text}": ${attack.redTeam.recovered[term.text].slice(0, 3).join(' | ')}`
      )
      .join('; ')
  );
}

function readBackRow(doc, readBack) {
  const name = 'pictures read back (Tesseract): neither term can be read off a page';
  if (readBack === null)
    return row(
      name,
      'WARN',
      'skipped – Tesseract is not installed. A term left visible inside a page picture is NOT covered by the byte scan'
    );
  const seen = doc.terms.filter((term) => readBack[term.text].length > 0);
  if (seen.length === 0)
    return row(name, 'PASS', 'supporting evidence only – text recognition can misread');
  return row(
    name,
    'FAIL',
    seen
      .map((term) => `"${term.text}" readable on page(s) ${readBack[term.text].join(', ')}`)
      .join('; ')
  );
}

export function byteRows(doc, attack, readBack) {
  const rows = doc.terms.map((term) => {
    const places = attack.found[term.text];
    const detail =
      places.length === 0
        ? 'in no encoding, in no stream, by no tool'
        : `${places.length} place(s): ${places.slice(0, 4).join(' | ')}`;
    return row(`bytes: zero copies of "${term.text}"`, verdict(places.length === 0), detail);
  });
  rows.push(redTeamRow(doc, attack));
  if (attack.failedTools.length > 0)
    rows.push(row('bytes: a tool failed on this file', 'FAIL', attack.failedTools.join(', ')));
  rows.push(readBackRow(doc, readBack));
  return rows;
}
