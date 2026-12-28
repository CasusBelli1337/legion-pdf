#!/usr/bin/env node
// Proves latest.yml describes the installer beside it, byte for byte: same file name, same size,
// same SHA-512. electron-updater refuses a download whose hash differs, so an installer signed
// AFTER electron-builder wrote latest.yml would break every update. This is the check that
// catches it.   node scripts/signing/check-latest-yml.mjs <latest.yml> <Setup.exe>

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';

/** The first `files:` entry (url, sha512, size) and the version, read without a YAML library. */
export function readLatestYml(text) {
  const field = (name) =>
    text.match(new RegExp(`^\\s*-?\\s*${name}:\\s*'?([^'\\n]+?)'?\\s*$`, 'm'))?.[1] ?? null;
  const size = field('size');
  return {
    version: field('version'),
    url: field('url'),
    sha512: field('sha512'),
    size: size === null ? null : Number(size),
  };
}

/** Null when latest.yml matches the installer; otherwise what is wrong. */
export function compareLatest(entry, name, bytes) {
  const sha512 = createHash('sha512').update(bytes).digest('base64');
  if (entry.url !== name) return `latest.yml points at ${entry.url}, not ${name}`;
  if (entry.size !== bytes.length)
    return `latest.yml says ${entry.size} bytes; ${name} is ${bytes.length}`;
  if (entry.sha512 !== sha512)
    return `latest.yml's sha512 is not ${name}'s: an update would be refused`;
  return null;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [yml, setup] = process.argv.slice(2);
  const entry = readLatestYml(readFileSync(yml, 'utf8'));
  const problem = compareLatest(entry, basename(setup), readFileSync(setup));
  process.stdout.write(
    `${problem ?? `latest.yml matches ${basename(setup)} (version ${entry.version}, ${entry.size} bytes, sha512 equal)`}\n`
  );
  process.exit(problem === null ? 0 : 1);
}
