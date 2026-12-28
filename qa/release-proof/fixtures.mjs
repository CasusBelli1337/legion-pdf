// The five FICTIONAL documents the release proof runs on, and what is known
// about each before the app touches it: its page count, the two terms to
// redact, and how many times a reader can see each term on the pages.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { declarationDocx } from './make-declaration.mjs';
import { formPdf } from './make-form.mjs';
import {
  LAYER_PAGE,
  OFF_LAYER_MARKER,
  PRINT_LAYER_MARKER,
  productionPdf,
} from './make-production.mjs';

const HERE = import.meta.dirname;
const COMMITTED = path.join(HERE, 'fixtures');
const WORD_CORPUS = path.resolve(HERE, '../fixtures/word-export');

/** The nonparty's surname and her account number: fictional, and unlike any other word in the files. */
const PERSON = { name: 'Brennecke', account: '4417-2290-8853' };

/** LibreOffice prints the declaration; without it the committed print is used. */
function printDeclaration(docx, outDir, soffice) {
  const committed = path.join(COMMITTED, 'declaration-libreoffice.pdf');
  const out = path.join(outDir, '2-declaration-libreoffice.pdf');
  if (soffice === null) {
    copyFileSync(committed, out);
    return { file: out, made: 'committed fixture (LibreOffice is not installed)' };
  }
  const work = path.join(outDir, 'lo');
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  const source = path.join(work, 'declaration.docx');
  writeFileSync(source, docx);
  try {
    // Its own profile folder: a LibreOffice already open elsewhere is not disturbed.
    execFileSync(
      soffice,
      [
        `-env:UserInstallation=file://${path.join(work, 'profile')}`,
        '--headless',
        '--convert-to',
        'pdf',
        '--outdir',
        work,
        source,
      ],
      { stdio: 'pipe', timeout: 120000 }
    );
    copyFileSync(path.join(work, 'declaration.pdf'), out);
    return { file: out, made: 'printed by LibreOffice in this run' };
  } catch (error) {
    copyFileSync(committed, out);
    return {
      file: out,
      made: `committed fixture (LibreOffice failed: ${String(error.message).split('\n')[0]})`,
    };
  }
}

const person = (name, account) => [
  { text: PERSON.name, expected: name },
  { text: PERSON.account, expected: account },
];

const BUILT_HERE = 'built by pdf-lib in this run';

/** What is known about each input: pages, the two terms, and how often a reader can see each. */
function manifest(files, declaration) {
  const term = (text, expected) => ({ text, expected });
  const layers = { page: LAYER_PAGE, mustGo: OFF_LAYER_MARKER, mustStay: PRINT_LAYER_MARKER };
  return [
    {
      id: 'pleading',
      title: 'Word-made pleading',
      file: files.pleading,
      made: 'committed fixture, printed by Microsoft Word (qa/fixtures/word-export)',
      pages: 4,
      terms: [term('Halverson', 18), term('Los Gatos', 1)],
    },
    {
      id: 'declaration',
      title: 'LibreOffice declaration',
      ...declaration,
      pages: 5,
      terms: person(7, 5),
    },
    {
      id: 'deposition',
      title: 'Scanned deposition',
      file: files.scan,
      made: 'committed fixture (qa/release-proof/make-scan.mjs), no text layer',
      pages: 3,
      terms: [term('Strand-Oyelaran', 3), term('Arbuthnot', 3)],
      ocr: { fallback: path.join(COMMITTED, 'deposition-scan-ocr.pdf') },
    },
    {
      id: 'form',
      title: 'Fillable court form',
      file: files.form,
      made: BUILT_HERE,
      pages: 1,
      terms: person(3, 3),
    },
    {
      id: 'production',
      title: 'Mixed production',
      file: files.production,
      made: BUILT_HERE,
      pages: 4,
      terms: person(5, 4),
      layers,
    },
  ];
}

/**
 * Writes the five inputs into `outDir` and returns what is known about them.
 * `tools.soffice` is a path or null.
 */
export async function buildFixtures(outDir, tools) {
  mkdirSync(outDir, { recursive: true });
  const files = {
    pleading: path.join(outDir, '1-pleading-word.pdf'),
    scan: path.join(outDir, '3-deposition-scan.pdf'),
    form: path.join(outDir, '4-form-fillable.pdf'),
    production: path.join(outDir, '5-production-mixed.pdf'),
  };
  copyFileSync(path.join(WORD_CORPUS, 'pleading-word.pdf'), files.pleading);
  const declaration = printDeclaration(await declarationDocx(PERSON), outDir, tools.soffice);
  copyFileSync(path.join(COMMITTED, 'deposition-scan.pdf'), files.scan);
  writeFileSync(files.form, await formPdf(PERSON));
  writeFileSync(files.production, await productionPdf(PERSON));
  return manifest(files, declaration);
}
