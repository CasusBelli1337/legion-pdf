#!/usr/bin/env node
// Puts pdf.js's canvas addon for both kinds of Mac into a build folder's node_modules, in place of
// the ones npm installed for the build machine. The versions, addresses and hashes are
// package-lock.json's own, checked as npm would check them.
//
//   node scripts/mac/canvas-addons.mjs <build folder>
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SCOPE = 'node_modules/@napi-rs';
const WANTED = ['canvas-darwin-arm64', 'canvas-darwin-x64'];

const root = process.argv[2];
if (root === undefined) {
  process.stderr.write('usage: node scripts/mac/canvas-addons.mjs <build folder>\n');
  process.exit(2);
}
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
for (const name of readdirSync(join(root, SCOPE))) {
  if (name.startsWith('canvas-')) rmSync(join(root, SCOPE, name), { recursive: true });
}
for (const name of WANTED) {
  const { resolved, integrity, version } = lock.packages[`${SCOPE}/${name}`];
  const answer = await fetch(resolved);
  if (!answer.ok) throw new Error(`${resolved} answered ${answer.status}`);
  const bytes = Buffer.from(await answer.arrayBuffer());
  if (`sha512-${createHash('sha512').update(bytes).digest('base64')}` !== integrity) {
    throw new Error(`${name} ${version} is not the file package-lock.json names`);
  }
  const folder = join(root, SCOPE, name);
  const packed = `${folder}.tgz`;
  mkdirSync(folder, { recursive: true });
  writeFileSync(packed, bytes);
  execFileSync('tar', ['-xzf', packed, '-C', folder, '--strip-components=1']);
  rmSync(packed);
}
process.stdout.write(`canvas addon: ${WANTED.join(', ')}, as package-lock.json pins them\n`);
