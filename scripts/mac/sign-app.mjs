#!/usr/bin/env node
// Signs the finished Mac app (or its disk image) from Linux and has Apple notarize it.
//
//   node scripts/mac/sign-app.mjs --plan [--test]   say what a build would do; signs nothing
//   node scripts/mac/sign-app.mjs LOG <.app|.dmg>   sign, and with a Developer ID, notarize
//
// The settings file decides which (signing-config.mjs). Its keys are read by rcodesign from the
// files it names: no value is printed, logged or put on a command line.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { X509Certificate } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isMachOFile, readMachO } from './macho.mjs';
import { listFiles } from './merge-app.mjs';
import { notarize } from './notary.mjs';
import { rcodesign } from './rcodesign.mjs';
import { buildPlanLine, confPath, readCertificate, resolveSigning } from './signing-config.mjs';

const BUILD = join(import.meta.dirname, '../../build');

/**
 * What each tier allows the app's programs beyond the hardened runtime (each file says why).
 * `everyProgram`: an ad hoc signature names no team, so macOS would not let any of our programs
 * load our own libraries; with a Developer ID they share one, and only Chromium's need JIT.
 */
export const ENTITLEMENTS = Object.freeze({
  'developer-id': { file: join(BUILD, 'entitlements.mac.plist'), everyProgram: false },
  adhoc: { file: join(BUILD, 'entitlements.mac.test.plist'), everyProgram: true },
});

/** The app inside the app that a path belongs to: `…/Legion PDF Helper (GPU).app`, or null. */
export function helperApp(path) {
  return /^(Contents\/Frameworks\/[^/]+\.app)\//.exec(path)?.[1] ?? null;
}

/**
 * rcodesign gives the main program its settings and nothing else, unless each other one is named:
 * without this Apple refuses the app (helpers with no hardened runtime), and if it did not, every
 * window would crash (helpers with no permission to compile). `programs`: relative paths of the
 * app's Mac files, `runs` true for a program and false for a library.
 */
export function signArguments(programs, tier) {
  const { file, everyProgram } = ENTITLEMENTS[tier];
  const args = ['--code-signature-flags', 'runtime', '--entitlements-xml-file', file];
  for (const { path, runs } of programs) {
    // The main program has the settings above. `@` in a scope means "one processor's part", so a
    // folder like @napi-rs cannot be named; those are libraries, which need neither setting.
    if (path.startsWith('Contents/MacOS/') || path.includes('@')) continue;
    const helper = helperApp(path);
    const scope = helper ?? path;
    args.push('--code-signature-flags', `${scope}:runtime`);
    if (helper !== null || (runs && everyProgram)) {
      args.push('--entitlements-xml-file', `${scope}:${file}`);
    }
  }
  return args;
}

/** Every Mac program and library in the app. */
export function programsIn(app) {
  return listFiles(app)
    .filter(({ path, link }) => link === null && statSync(join(app, path)).size >= 8)
    .filter(({ path }) => isMachOFile(join(app, path)))
    .map(({ path }) => ({
      path,
      runs: readMachO(readFileSync(join(app, path)))[0].type === 'program',
    }));
}

function currentPlan() {
  const home = homedir();
  const path = confPath(process.env, home);
  const text = existsSync(path) ? readFileSync(path, 'utf8') : null;
  return resolveSigning({ path, text, home, exists: existsSync });
}

function signerOf(plan) {
  if (plan.mode !== 'developer-id') return { signer: '' };
  const read = readCertificate(
    new X509Certificate(readFileSync(plan.settings.MAC_SIGN_CERT)),
    new Date()
  );
  if (read.problem !== undefined) throw new Error(read.problem);
  return read;
}

function identityArguments(plan) {
  if (plan.mode !== 'developer-id') return [];
  const { MAC_SIGN_KEY: key, MAC_SIGN_CERT: certificate } = plan.settings;
  // --for-notarization makes rcodesign refuse whatever Apple would (no timestamp, wrong certificate).
  return ['--pem-file', key, '--certificate-der-file', certificate, '--for-notarization'];
}

async function sign(log, target) {
  const plan = currentPlan();
  if (plan.mode === 'invalid') throw new Error(plan.problem);
  const { signer } = signerOf(plan);
  const isApp = target.endsWith('.app');
  if (!isApp && plan.mode === 'adhoc') return `not signed (${plan.reason})`;
  const programs = isApp ? programsIn(target) : [];
  const settings = isApp ? signArguments(programs, plan.mode) : [];
  const args = ['sign', ...identityArguments(plan), ...settings, target];
  if (!rcodesign(args, log).ok) throw new Error(`signing failed; see ${log}`);
  const what = isApp ? `${programs.length} programs and libraries` : 'the disk image';
  if (plan.mode === 'adhoc') return `signed ad hoc, no identity (${plan.reason}): ${what}`;
  if (!plan.notarize) return `signed by ${signer}, NOT notarized (MAC_NOTARIZE=0): ${what}`;
  await notarize(target, plan.settings, log);
  return `signed by ${signer}, notarized by Apple and stapled: ${what}`;
}

async function main(argv) {
  if (argv[0] === '--plan') {
    const plan = currentPlan();
    const build = { release: !argv.includes('--test'), signer: signerOf(plan).signer };
    const { ok, line } = buildPlanLine(plan, build);
    process.stdout.write(`${line}\n`);
    return ok ? 0 : 1;
  }
  const [log, target] = argv;
  if (target === undefined) throw new Error('usage: sign-app.mjs --plan [--test] | LOG <app|dmg>');
  process.stdout.write(`${await sign(log, target)}\n`);
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      process.stdout.write(`${error instanceof Error ? error.message : error}\n`);
      process.exit(1);
    }
  );
}
