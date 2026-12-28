#!/usr/bin/env node
// The last gate of a Mac build, run on the app unpacked from the very zip that would ship: every
// program in it runs on both kinds of Mac, carries the expected signature with the hardened runtime
// and exactly the permissions it should, and holds what the Windows build's gate asks for too (the
// version, the kind of build, the fuses, the update address, text recognition, the notices).
//
// It reads what is written in the files. Whether Apple's own tools agree is asked on a real Mac
// (scripts/mac/hosted-check/check.sh).
//
//   node scripts/mac/check-app.mjs <.app> --version X.Y.Z --tier adhoc|developer-id [--team ID]
//   prints:  version / kind / fuses / signatures / ticket, tab-separated; exit 1 names what is wrong
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { judgeFuses, kindOf } from '../check-packaged-app.mjs';
import { entitlementKeys } from './code-signature.mjs';
import { readMachO } from './macho.mjs';
import { ENTITLEMENTS, helperApp, programsIn } from './sign-app.mjs';
import { ARCHITECTURES, OLDEST_MACOS, checkBundle } from './tesseract-bundle.mjs';

const require = createRequire(import.meta.url);
const FRAMEWORK = 'Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework';
/** Apple's ticket, stapled into the app itself. */
const TICKET = 'Contents/CodeResources';
const NEEDED = [
  'Contents/_CodeSignature/CodeResources',
  'Contents/Resources/app-update.yml',
  'Contents/Resources/LICENSE.txt',
  'Contents/Resources/THIRD-PARTY-NOTICES.txt',
  'Contents/Resources/LICENSES.chromium.html',
  'Contents/Resources/icon.icns',
];

/** pdf.js's canvas addon ships once per processor; everything else must run on both. */
function wantedArchitectures(path) {
  if (path.endsWith('.darwin-arm64.node')) return ['arm64'];
  if (path.endsWith('.darwin-x64.node')) return ['x86_64'];
  return ARCHITECTURES;
}

/** The permissions a program must have, no more and no fewer. */
export function wantedEntitlements(path, runs, tier) {
  const { file, everyProgram } = ENTITLEMENTS[tier];
  const own = path.startsWith('Contents/MacOS/') || helperApp(path) !== null;
  return own || (runs && everyProgram) ? entitlementKeys(readFileSync(file, 'utf8')) : [];
}

function signatureProblem(slice, wanted, { tier, team }) {
  const { signature } = slice;
  if (signature === null) return 'is not signed';
  if (tier === 'developer-id') {
    if (!signature.certified || signature.adhoc) return 'has no Developer ID signature';
    if (signature.team !== team) return `is signed by team ${signature.team}, not ${team}`;
  }
  if (slice.type === 'program' && !signature.runtime) return 'lacks the hardened runtime';
  const same = [...signature.entitlements].sort().join() === [...wanted].sort().join();
  return same ? null : `is allowed [${signature.entitlements}], not [${wanted}]`;
}

/** What is wrong with one program of the app; [] when nothing is. */
export function programProblems({ path, runs }, slices, expected) {
  const has = slices.map((slice) => slice.arch).sort();
  const wants = [...wantedArchitectures(path)].sort();
  if (has.join() !== wants.join()) return [`${path} runs on ${has}, not ${wants}`];
  const wanted = wantedEntitlements(path, runs, expected.tier);
  return slices.flatMap((slice) => {
    const problem = signatureProblem(slice, wanted, expected);
    const old = Number.parseInt(slice.minimumMacos ?? '99', 10) <= OLDEST_MACOS;
    return [
      ...(problem === null ? [] : [`${path} (${slice.arch}) ${problem}`]),
      ...(old ? [] : [`${path} (${slice.arch}) needs macOS ${slice.minimumMacos}`]),
    ];
  });
}

/** Electron's fuse settings, once per processor: a universal framework holds two sets. */
export function fuseWires(bytes, sentinel) {
  const wires = [];
  for (let at = bytes.indexOf(sentinel); at >= 0; at = bytes.indexOf(sentinel, at + 1)) {
    const start = at + sentinel.length;
    wires.push([...bytes.subarray(start + 2, start + 2 + bytes[start + 1])]);
  }
  return wires;
}

function readFuses(app) {
  const { FuseV1Options } = require('@electron/fuses');
  const { FuseState, SENTINEL } = require('@electron/fuses/dist/constants');
  const wires = fuseWires(readFileSync(join(app, FRAMEWORK)), SENTINEL);
  const verdicts = wires.map((wire) => judgeFuses(wire, FuseV1Options, FuseState));
  const wrong = verdicts.flatMap((verdict) => verdict.wrong);
  if (wires.length !== ARCHITECTURES.length) wrong.push(`${wires.length} sets of fuses, not two`);
  return { line: verdicts[0]?.line ?? 'none', wrong };
}

function readVersions(app) {
  const asar = require('@electron/asar');
  const inside = asar.extractFile(join(app, 'Contents/Resources/app.asar'), 'package.json');
  const plist = readFileSync(join(app, 'Contents/Info.plist'), 'utf8');
  const shown = /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)/.exec(plist)?.[1];
  return { pkg: JSON.parse(inside), shown };
}

/** Everything about one finished app: the facts for SUMMARY.txt, and what is wrong with it. */
export function checkApp(app, expected) {
  const problems = NEEDED.filter((path) => !existsSync(join(app, path))).map(
    (path) => `${path} is missing`
  );
  const { pkg, shown } = readVersions(app);
  for (const version of new Set([pkg.version, shown])) {
    if (version !== expected.version) problems.push(`it says version ${version}`);
  }
  const fuses = readFuses(app);
  problems.push(...fuses.wrong);
  const programs = programsIn(app);
  for (const program of programs) {
    const slices = readMachO(readFileSync(join(app, program.path)));
    problems.push(...programProblems(program, slices, expected));
  }
  checkBundle(join(app, 'Contents/Resources/tesseract-mac'));
  const ticket = existsSync(join(app, TICKET));
  if (expected.tier === 'developer-id' && !ticket) problems.push('no notarization ticket stapled');
  const who = expected.tier === 'developer-id' ? `Apple team ${expected.team}` : 'no one (ad hoc)';
  const facts = {
    version: pkg.version,
    kind: kindOf(pkg),
    fuses: fuses.line,
    signatures: `every program and library checked: ${programs.length} files, signed by ${who}`,
    ticket: ticket ? 'stapled' : 'none',
  };
  return { facts, problems };
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      version: { type: 'string' },
      tier: { type: 'string' },
      team: { type: 'string' },
    },
  });
  try {
    const { facts, problems } = checkApp(positionals[0], values);
    for (const [name, fact] of Object.entries(facts)) process.stdout.write(`${name}\t${fact}\n`);
    for (const problem of problems) process.stderr.write(`${problem}\n`);
    process.exit(problems.length === 0 ? 0 : 1);
  } catch (error) {
    process.stderr.write(
      `could not read the app: ${error instanceof Error ? error.message : error}\n`
    );
    process.exit(1);
  }
}
