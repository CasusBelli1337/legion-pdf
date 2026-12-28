// Optional: read the saved PAGES back as pictures (poppler draws, Tesseract
// reads) and look for the redacted terms in what a person would see. The byte
// scan cannot do this – a term left visible inside a page picture is in no
// string anywhere. Text recognition can misread, so a clean result here is
// supporting evidence, not proof; a hit is a failure.
import { rmSync } from 'node:fs';
import path from 'node:path';
import { run } from './tools.mjs';

const squeezed = (text) => text.replace(/\s+/g, '').toLowerCase();

/** `{ term: [page numbers where the term can still be read] }`, or null when Tesseract is not installed. */
export function readPagesBack(tools, pdf, pageCount, terms, scratch) {
  if (tools.tesseract === null) return null;
  const seen = Object.fromEntries(terms.map((term) => [term, []]));
  for (let number = 1; number <= pageCount; number += 1) {
    const stem = path.join(scratch, `read-back-${number}`);
    run(tools.pdftoppm, [
      '-cropbox',
      '-r',
      '200',
      '-gray',
      '-f',
      String(number),
      '-l',
      String(number),
      '-singlefile',
      pdf,
      stem,
    ]);
    const text = squeezed(
      run(tools.tesseract, [`${stem}.pgm`, 'stdout'], {
        env: { ...process.env, OMP_THREAD_LIMIT: '2' },
      }).toString('utf8')
    );
    rmSync(`${stem}.pgm`, { force: true });
    for (const term of terms) if (text.includes(squeezed(term))) seen[term].push(number);
  }
  return seen;
}
