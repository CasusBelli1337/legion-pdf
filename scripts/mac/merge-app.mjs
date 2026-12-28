#!/usr/bin/env node
// Merges the Intel and the Apple Silicon Legion PDF.app into one app for every Mac. electron-builder
// can do this only on a Mac (@electron/universal refuses to start elsewhere), and the job is small:
// each pair of programs becomes one universal program, and everything else must already be the same
// in both. A difference nobody expected stops the build instead of shipping one half's version.
//
//   node scripts/mac/merge-app.mjs <x64 .app> <arm64 .app> <output .app>
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isMachOFile } from './macho.mjs';
import { makeUniversal } from './universal.mjs';

/** The one file each half has of its own: V8's start-up picture, named for its processor. */
const PER_PROCESSOR = /\/v8_context_snapshot\.(x86_64|arm64)\.bin$/;

/** Every file and link under `folder`, relative; links are listed, never followed. */
export function listFiles(folder, below = '') {
  return readdirSync(join(folder, below), { withFileTypes: true })
    .flatMap((entry) => {
      const path = below === '' ? entry.name : `${below}/${entry.name}`;
      if (entry.isDirectory()) return listFiles(folder, path);
      return [{ path, link: entry.isSymbolicLink() ? readlinkSync(join(folder, path)) : null }];
    })
    .sort((a, b) => (a.path < b.path ? -1 : 1));
}

function onlyIn(files, others) {
  const known = new Set(others.map((file) => file.path));
  return files.filter((file) => !known.has(file.path)).map((file) => file.path);
}

/** Joins or compares one file both halves have; the kind of thing it was. */
function mergeFile(x64, arm64, out, { path, link }) {
  if (link !== null) {
    if (readlinkSync(join(arm64, path)) !== link) throw new Error(`${path} links differently`);
    return 'link';
  }
  const [intel, silicon] = [join(x64, path), join(arm64, path)];
  const halves = [readFileSync(intel), readFileSync(silicon)];
  if (halves[0].equals(halves[1])) return 'same';
  if (!isMachOFile(intel) || !isMachOFile(silicon)) {
    throw new Error(`${path} is not the same in the Intel and the Apple Silicon build`);
  }
  writeFileSync(join(out, path), makeUniversal(halves), { mode: statSync(intel).mode });
  return 'joined';
}

/** Builds `out` from the two halves; how many files were joined, equal, and links. */
export function mergeApps(x64, arm64, out) {
  if (existsSync(out)) throw new Error(`${out} is already there`);
  const files = listFiles(x64);
  const others = listFiles(arm64);
  const strays = [...onlyIn(files, others), ...onlyIn(others, files)].filter(
    (path) => !PER_PROCESSOR.test(path)
  );
  if (strays.length > 0) throw new Error(`in only one of the two builds: ${strays.join(', ')}`);

  mkdirSync(dirname(out), { recursive: true });
  // cp -a keeps the frameworks' links and the programs' execute bits.
  execFileSync('cp', ['-a', x64, out]);
  for (const path of onlyIn(others, files)) copyFileSync(join(arm64, path), join(out, path));
  const counts = { joined: 0, same: 0, link: 0 };
  for (const file of files) {
    if (!PER_PROCESSOR.test(file.path)) counts[mergeFile(x64, arm64, out, file)] += 1;
  }
  if (counts.joined === 0) throw new Error('the two builds are for the same processor');
  return counts;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [x64, arm64, out] = process.argv.slice(2);
  if (out === undefined) {
    process.stderr.write('usage: node scripts/mac/merge-app.mjs <x64 .app> <arm64 .app> <out>\n');
    process.exit(2);
  }
  try {
    const { joined, same, link } = mergeApps(x64, arm64, out);
    process.stdout.write(
      `one app for both kinds of Mac: ${joined} programs joined, ${same} files equal in both, ${link} links\n`
    );
  } catch (error) {
    process.stderr.write(`merge: ${error instanceof Error ? error.message : error}\n`);
    process.exit(1);
  }
}
