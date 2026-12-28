#!/usr/bin/env node
// The fictional documents the hosted Mac opens (scripts/mac/hosted-check/check.sh): a declaration as
// a PDF, the same page as a picture for text recognition, and a short Word letter.
//
//   node scripts/mac/check-files.mjs <folder>
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Document, Packer, Paragraph } from 'docx';

const DECLARATION = resolve(
  import.meta.dirname,
  '../../qa/release-proof/fixtures/declaration-libreoffice.pdf'
);
const folder = process.argv[2];
if (folder === undefined) {
  process.stderr.write('usage: node scripts/mac/check-files.mjs <folder>\n');
  process.exit(2);
}
mkdirSync(folder, { recursive: true });
copyFileSync(DECLARATION, join(folder, 'declaration.pdf'));
const page = ['-png', '-r', '300', '-f', '1', '-l', '1', '-singlefile'];
execFileSync('pdftoppm', [...page, DECLARATION, join(folder, 'scan')]);
const letter = new Document({
  sections: [
    { children: [new Paragraph('Re: Ashford v. Meridian'), new Paragraph('A fictional letter.')] },
  ],
});
writeFileSync(join(folder, 'letter.docx'), await Packer.toBuffer(letter));
