#!/usr/bin/env node
// Builds a feed folder for feed-server.mjs from a finished build (release/vm-<stamp>/), as GitHub
// would serve it - or a deliberately bad one, for proving that the installed app refuses it.
//
//   node scripts/win-qa/make-feed.mjs good      <build folder> <feed folder>
//   node scripts/win-qa/make-feed.mjs unsigned  <build folder> <feed folder> <offered version>
//   node scripts/win-qa/make-feed.mjs selfsigned <build folder> <feed folder> <offered version>
//   node scripts/win-qa/make-feed.mjs otherpublisher <signed .exe> <feed folder> <offered version>
//
// good: the build's installer, block map and latest.yml, untouched (block map of the installed
// version too, when given as LEGION_FEED_OLD_BUILD, so a differential download can be tried).
// unsigned: the installer with its signature removed. selfsigned: re-signed with a throwaway
// self-made certificate whose name is the real publisher's ("CN=Arthur Rothrock"), so only the
// chain of trust tells it apart. otherpublisher: any program validly signed by someone else.
// In the three bad feeds latest.yml is rewritten to the bad file's true size and SHA-512, so the
// download itself checks out and ONLY the signature check can refuse it.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join } from 'node:path';

const TOOLS = { ...process.env, PATH: `${join(homedir(), '.local/bin')}:${process.env.PATH}` };

/** latest.yml as electron-builder writes it, for one installer. */
export function latestYml(version, name, bytes, date = new Date().toISOString()) {
  const sha512 = createHash('sha512').update(bytes).digest('base64');
  return [
    `version: ${version}`,
    'files:',
    `  - url: ${name}`,
    `    sha512: ${sha512}`,
    `    size: ${bytes.length}`,
    `path: ${name}`,
    `sha512: ${sha512}`,
    `releaseDate: '${date}'`,
    '',
  ].join('\n');
}

function run(tool, args) {
  const result = spawnSync(tool, args, { env: TOOLS, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`${tool} failed: ${result.stdout}${result.stderr}`);
}

function installerOf(build) {
  const name = readdirSync(build).find((file) => /^LegionPDF-.*-Setup\.exe$/.test(file));
  if (name === undefined) throw new Error(`no LegionPDF-*-Setup.exe in ${build}`);
  return join(build, name);
}

function selfSign(input, output) {
  const scratch = mkdtempSync(join(tmpdir(), 'legion-selfsigned-'));
  try {
    const key = join(scratch, 'key.pem');
    const cert = join(scratch, 'cert.pem');
    run('openssl', [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      key,
      '-out',
      cert,
      '-days',
      '2',
      '-subj',
      '/CN=Arthur Rothrock',
      '-addext',
      'extendedKeyUsage=codeSigning',
    ]);
    run('osslsigncode', [
      'sign',
      '-certs',
      cert,
      '-key',
      key,
      '-h',
      'sha256',
      '-in',
      input,
      '-out',
      output,
    ]);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function main([kind, source, feed, version]) {
  mkdirSync(feed, { recursive: true });
  if (kind === 'good') {
    const setup = installerOf(source);
    for (const file of [setup, `${setup}.blockmap`, join(source, 'latest.yml')]) {
      copyFileSync(file, join(feed, basename(file)));
    }
    const old = process.env.LEGION_FEED_OLD_BUILD;
    if (old)
      copyFileSync(
        `${installerOf(old)}.blockmap`,
        join(feed, `${basename(installerOf(old))}.blockmap`)
      );
    return `good feed in ${feed}`;
  }
  if (!version) throw new Error('a bad feed needs the version it offers');
  const name = `LegionPDF-${version}-Setup.exe`;
  const out = join(feed, name);
  if (kind === 'unsigned')
    run('osslsigncode', ['remove-signature', '-in', installerOf(source), '-out', out]);
  else if (kind === 'selfsigned') selfSign(installerOf(source), out);
  else if (kind === 'otherpublisher') copyFileSync(source, out);
  else throw new Error(`unknown feed kind ${kind}`);
  writeFileSync(join(feed, 'latest.yml'), latestYml(version, name, readFileSync(out)));
  return `${kind} feed offering ${version} in ${feed}`;
}

if (process.argv[1]?.endsWith('make-feed.mjs')) {
  try {
    process.stdout.write(`${main(process.argv.slice(2))}\n`);
  } catch (error) {
    process.stdout.write(`make-feed: ${error instanceof Error ? error.message : error}\n`);
    process.exit(1);
  }
}
