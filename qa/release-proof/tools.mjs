// Which outside tools are on this machine. Poppler is required (it is the
// second reader every page is compared in); everything else is optional, and
// an optional tool that is missing is a WARNING on the report – never a pass.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

/** The red team's examiner. Called where it is installed; never copied into the repo. */
const RED_TEAM_SCANNER =
  process.env.RELEASE_PROOF_FORENSIC ??
  path.join(homedir(), '.cache/legion-pdf-redteam/suite/forensic.py');

function onPath(name) {
  const found = spawnSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8' });
  return found.status === 0 ? found.stdout.trim() : null;
}

function pythonHas(python, module) {
  if (python === null) return false;
  return spawnSync(python, ['-c', `import ${module}`], { stdio: 'ignore' }).status === 0;
}

const TOOL_NOTES = {
  pdftoppm: ['required', 'poppler – the second reader every page is drawn in'],
  pdftotext: ['required', 'poppler – text as a stock tool reports it'],
  pdfimages: ['optional', 'poppler – pictures pulled out of the file'],
  pdfinfo: ['optional', 'poppler – properties, XMP, scripts'],
  pdfdetach: ['optional', 'poppler – attachment names'],
  gs: ['optional', 'Ghostscript – a third reader, and its text extraction'],
  mutool: [
    'optional',
    'MuPDF command line – a fourth reader (pymupdf stands in when it is missing)',
  ],
  qpdf: ['optional', 'qpdf command line – structure check (pikepdf stands in when it is missing)'],
  tesseract: ['optional', 'reads the saved PICTURES back, to catch a term still visible on a page'],
  soffice: ['optional', 'LibreOffice – prints the declaration fresh (else the committed print)'],
  pikepdf: [
    'optional',
    'python – every object unparsed, every stream decoded, unreachable objects',
  ],
  pymupdf: ['optional', 'python – MuPDF as a reader and text extractor'],
  redTeamScanner: ['optional', "the red team's examiner (forensic.py), when it is on this machine"],
};

/** Paths (or true) for the tools that are here, null for the ones that are not. */
export function detectTools() {
  const python = onPath('python3');
  const tools = { python };
  for (const name of [
    'pdftoppm',
    'pdftotext',
    'pdfimages',
    'pdfinfo',
    'pdfdetach',
    'gs',
    'mutool',
    'qpdf',
    'tesseract',
    'soffice',
  ]) {
    tools[name] = onPath(name);
  }
  tools.pikepdf = pythonHas(python, 'pikepdf') ? python : null;
  tools.pymupdf = pythonHas(python, 'pymupdf') ? python : null;
  // The red team's scanner needs pikepdf itself; without it, it cannot be called.
  tools.redTeamScanner =
    tools.pikepdf !== null && existsSync(RED_TEAM_SCANNER) ? RED_TEAM_SCANNER : null;
  return tools;
}

/** One line per tool: ran, or skipped – for the top of the report. */
export function toolLines(tools) {
  return Object.entries(TOOL_NOTES).map(([name, [need, what]]) => ({
    name,
    need,
    what,
    present: tools[name] !== null,
  }));
}

export function missingRequired(tools) {
  return toolLines(tools)
    .filter((line) => line.need === 'required' && !line.present)
    .map((line) => line.name);
}

/** Runs a tool; never throws. Output is bytes (text tools and binary dumps alike). */
export function run(command, args, { timeout = 180000, env } = {}) {
  try {
    return execFileSync(command, args, {
      timeout,
      env,
      maxBuffer: 1 << 30,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (error) {
    return Buffer.concat([
      error.stdout ?? Buffer.alloc(0),
      Buffer.from(`\n[tool failed: ${command}]`),
    ]);
  }
}
