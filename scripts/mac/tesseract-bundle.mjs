#!/usr/bin/env node
// Puts the Mac text-recognition program where electron-builder.yml takes it from:
//
//   resources/tesseract-mac/bin/tesseract   runs on Intel and Apple Silicon
//   resources/tesseract-mac/lib/*.dylib     every library it needs that macOS does not have
//   resources/tesseract-mac/tessdata/       the same English models as the Windows build
//
// The folder is gitignored, like the Windows one. Everything downloaded is pinned by SHA-256 in
// tesseract-mac.json, kept in ~/.cache/legion-pdf/tesseract-mac, and checked again on every run.
// The finished folder is then read back: a library that is missing, that runs on only one kind of
// Mac, or that needs a newer macOS than the app does stops the build here, because on a Mac it
// would only show as text recognition that never starts.
//
//   node scripts/mac/tesseract-bundle.mjs                  build the folder
//   node scripts/mac/tesseract-bundle.mjs --check          only read it back
//   node scripts/mac/tesseract-bundle.mjs --refresh-texts  also copy the packages' licence texts
//                                                          into scripts/notices/texts/mac
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeUniversal } from './universal.mjs';
import { readMachO } from './macho.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const TARGET = join(ROOT, 'resources/tesseract-mac');
const CACHE = join(homedir(), '.cache/legion-pdf/tesseract-mac');
const TEXTS = join(ROOT, 'scripts/notices/texts/mac');
/** mac.minimumSystemVersion in electron-builder.yml (tesseract-bundle.test.ts holds them equal). */
export const OLDEST_MACOS = 12;
export const ARCHITECTURES = ['x86_64', 'arm64'];

export function readLock() {
  return JSON.parse(readFileSync(join(import.meta.dirname, 'tesseract-mac.json'), 'utf8'));
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** The pinned file from the cache, or downloaded into it. Wrong bytes are never kept or used. */
async function pinned(url, wanted) {
  const path = join(CACHE, `${wanted.slice(0, 12)}-${basename(url)}`);
  if (existsSync(path) && sha256(readFileSync(path)) === wanted) return path;
  process.stdout.write(`downloading ${url}\n`);
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url} answered ${answer.status}`);
  const bytes = Buffer.from(await answer.arrayBuffer());
  const got = sha256(bytes);
  if (got !== wanted) throw new Error(`${url} has SHA-256 ${got}, not the pinned ${wanted}`);
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(`${path}.part`, bytes);
  renameSync(`${path}.part`, path);
  return path;
}

/** A .conda file is a zip holding two compressed tars: the package (pkg-) and its record (info-). */
function unpack(file, work, part) {
  const outer = join(work, 'outer', basename(file));
  const inner = join(work, part, basename(file));
  mkdirSync(outer, { recursive: true });
  mkdirSync(inner, { recursive: true });
  execFileSync('unzip', ['-qo', file, '-d', outer]);
  const tar = readdirSync(outer).find((name) => name.startsWith(`${part}-`));
  if (tar === undefined) throw new Error(`${basename(file)} has no ${part} part`);
  execFileSync('tar', ['--zstd', '-xf', join(outer, tar), '-C', inner]);
  return inner;
}

function write(path, bytes, mode) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes, { mode });
}

async function addPackage(lock, pkg, work, out) {
  const folders = [];
  for (const arch of ARCHITECTURES) {
    const { file, sha256: wanted } = pkg[arch];
    folders.push(unpack(await pinned(`${lock.base}/${file}`, wanted), work, 'pkg'));
  }
  for (const file of pkg.files) {
    const parts = folders.map((folder) => readFileSync(join(folder, file)));
    write(join(out, file), makeUniversal(parts), 0o755);
  }
  for (const file of pkg.shared ?? []) {
    write(join(out, file.replace(/^share\//, '')), readFileSync(join(folders[0], file)), 0o644);
  }
}

/** What is wrong with one program or library of the bundle; [] when nothing is. */
export function bundleProblems(name, slices, present) {
  const problems = ARCHITECTURES.filter((arch) => !slices.some((s) => s.arch === arch)).map(
    (arch) => `${name} does not run on ${arch}`
  );
  for (const slice of slices) {
    if (Number.parseInt(slice.minimumMacos ?? '99', 10) > OLDEST_MACOS) {
      problems.push(`${name} (${slice.arch}) needs macOS ${slice.minimumMacos}`);
    }
    for (const load of slice.loads) {
      if (/^\/(usr\/lib|System\/Library)\//.test(load)) continue;
      const own = load.startsWith('@rpath/') && present.has(load.slice('@rpath/'.length));
      if (!own) problems.push(`${name} (${slice.arch}) needs ${load}, which is not in the bundle`);
    }
  }
  return problems;
}

function modelProblems(folder) {
  const problems = readLock()
    .models.files.filter(({ file, sha256: wanted }) => {
      const path = join(folder, 'tessdata', file);
      return !existsSync(path) || sha256(readFileSync(path)) !== wanted;
    })
    .map(({ file }) => `tessdata/${file} is missing or not the pinned one`);
  const hocr = existsSync(join(folder, 'tessdata/configs/hocr'));
  return hocr ? problems : [...problems, 'no tessdata/configs/hocr'];
}

/** Reads a finished folder back; the number of programs in it. Throws when it could not start. */
export function checkBundle(folder) {
  const libraries = readdirSync(join(folder, 'lib'));
  const present = new Set(libraries);
  const files = ['bin/tesseract', ...libraries.map((name) => `lib/${name}`)];
  const problems = files.flatMap((file) =>
    bundleProblems(file, readMachO(readFileSync(join(folder, file))), present)
  );
  problems.push(...modelProblems(folder));
  if (problems.length > 0) throw new Error(problems.join('\n'));
  return files.length;
}

/** Each package's own licence files, as one text the notices generator prints. */
async function refreshTexts(lock, work) {
  mkdirSync(TEXTS, { recursive: true });
  for (const pkg of lock.packages) {
    const { file, sha256: wanted } = pkg.arm64;
    const info = unpack(await pinned(`${lock.base}/${file}`, wanted), work, 'info');
    const texts = readdirSync(join(info, 'info/licenses'), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .sort()
      .map((path) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n').trimEnd());
    if (texts.length === 0) throw new Error(`${pkg.name} carries no licence text`);
    writeFileSync(join(TEXTS, `${pkg.name}.txt`), `${texts.join('\n\n')}\n`);
  }
}

async function build(lock, work) {
  const out = join(work, 'bundle');
  for (const pkg of lock.packages) await addPackage(lock, pkg, work, out);
  mkdirSync(join(out, 'tessdata'), { recursive: true });
  for (const { file, sha256: wanted } of lock.models.files) {
    copyFileSync(await pinned(`${lock.models.base}/${file}`, wanted), join(out, 'tessdata', file));
  }
  checkBundle(out);
  rmSync(TARGET, { recursive: true, force: true });
  mkdirSync(dirname(TARGET), { recursive: true });
  execFileSync('cp', ['-R', out, TARGET]);
}

async function main(argv) {
  const lock = readLock();
  if (!argv.includes('--check')) {
    const work = mkdtempSync(join(tmpdir(), 'legion-tesseract-mac-'));
    try {
      await build(lock, work);
      if (argv.includes('--refresh-texts')) await refreshTexts(lock, work);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }
  const count = checkBundle(TARGET);
  process.stdout.write(
    `Mac text recognition: ${count} programs and libraries, each for Intel and Apple Silicon, ` +
      `nothing missing (${TARGET})\n`
  );
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(
      `Mac text recognition: ${error instanceof Error ? error.message : error}\n`
    );
    process.exit(1);
  });
}
