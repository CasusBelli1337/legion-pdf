#!/usr/bin/env node
// The last gate of a signed build (scripts/build-win-vm.sh): every program and library the
// installer carries must be signed by us, or - for a library only - carry its maker's signature
// that Windows itself accepts. Anything else stops the build, naming the file.
//
//   node scripts/signing/check-shipped.mjs <log> <installer> <extracted folder> <windows.tsv>
//
// <extracted folder> is the installer taken apart with 7z (NSIS's plugins in $PLUGINSDIR, the
// uninstaller in $R0, the app folder from app-64.7z in app/). <windows.tsv> is what
// Get-AuthenticodeSignature said on the build VM about every program and library it built
// (sha256, status, signer, path); a file is matched to Windows's verdict by its SHA-256, so the
// verdict is about these exact bytes.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { currentPlan, osslVerify } from './sign-windows.mjs';
import { isShippedBinary, judgeShipped } from './signature-check.mjs';

const say = (line) => process.stdout.write(`${line}\n`);

/** sha256 → Windows's verdict, from the build VM's tab-separated list. */
export function readWindowsVerdicts(text) {
  const verdicts = new Map();
  for (const line of text.split(/\r?\n/)) {
    const [sha256, status, signer = ''] = line.split('\t');
    if (/^[0-9a-f]{64}$/i.test(sha256 ?? '') && status) {
      verdicts.set(sha256.toLowerCase(), { status, signer });
    }
  }
  return verdicts;
}

/** Every program and library under a folder, recursively. */
export function shippedBinaries(root) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && isShippedBinary(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

/** The three files a build without which is not a Legion PDF build at all. */
export function missingEssentials(paths, productName) {
  const names = new Set(paths.map((path) => basename(path)));
  return [`${productName}.exe`, `Uninstall ${productName}.exe`].filter((name) => !names.has(name));
}

function main([log, installer, extracted, tsv]) {
  if (tsv === undefined) {
    say(
      'usage: node scripts/signing/check-shipped.mjs <log> <installer> <extracted> <windows.tsv>'
    );
    return 1;
  }
  const plan = currentPlan();
  if (plan.mode !== 'artifact-signing') {
    say(`signing is off (${plan.mode}): nothing to check`);
    return plan.mode === 'invalid' ? 1 : 0;
  }
  const signer = plan.settings.WIN_SIGNER;
  const verdicts = readWindowsVerdicts(readFileSync(tsv, 'utf8'));
  const paths = [installer, ...shippedBinaries(extracted)];
  const missing = missingEssentials(paths, 'Legion PDF');
  if (missing.length > 0) {
    say(`not in the installer: ${missing.join(', ')} - the extraction or the build went wrong`);
    return 1;
  }
  const files = paths.map((path) => ({
    path: path === installer ? basename(path) : relative(extracted, path),
    own: osslVerify(path, log),
    windows: verdicts.get(createHash('sha256').update(readFileSync(path)).digest('hex')) ?? null,
  }));
  const { problems, ours, theirs } = judgeShipped(files, signer, log);
  for (const problem of problems) say(problem);
  if (problems.length > 0) return 1;
  say(`every program and library checked: ${files.length} files, ${ours} signed by ${signer}`);
  for (const kept of theirs)
    say(`  kept with its maker's signature: ${kept.path} (${kept.signer})`);
  return 0;
}

if (process.argv[1]?.endsWith('check-shipped.mjs')) process.exit(main(process.argv.slice(2)));
