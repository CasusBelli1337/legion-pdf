#!/usr/bin/env node
// Signs Windows programs in place (Authenticode) with the owner's Microsoft Artifact Signing
// certificate, then proves each one: the chain checks out up to Microsoft's root (revocation
// lists included), the signer is the expected one, and a trusted timestamp is attached.
// The same route as the owner's other signed product (#seam:win-signing-tiers), in Node so
// the decisions are unit tests: signing-config.mjs (the settings file) and signature-check.mjs
// (the proof). jsign signs from Linux; osslsigncode checks; both live in ~/.local/bin.
//
//   node scripts/signing/sign-windows.mjs [--verify] LOG FILE...   sign + prove (or prove only)
//   node scripts/signing/sign-windows.mjs --plan [--test]          say what a build would do
//
// --plan is for a release build unless --test: with no settings file a release build stops
// (exit 1), naming the path it looked at; a test build goes unsigned and says so. Signing with no
// settings file signs nothing, one line says so, exit 0. With one: every file is signed and
// proven or the run stops naming the file (exit 1). The secret reaches jsign through its
// environment only - never a command line, never printed; the tools' own words go to LOG.

import { spawnSync } from 'node:child_process';
import { appendFileSync, closeSync, existsSync, openSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  buildPlanLine,
  confPath,
  jsignArgs,
  jsignEnv,
  lookedAt,
  resolveSigning,
  unsignedLine,
} from './signing-config.mjs';
import { judgeSignature, readVerify } from './signature-check.mjs';

const say = (line) => process.stdout.write(`${line}\n`);
const ROOT_PEM = join(import.meta.dirname, 'microsoft-identity-verification-root-2020.pem');
const TOOL_PATH = `${join(homedir(), '.local/bin')}:${process.env.PATH ?? ''}`;

/** What the settings file says a build should do. */
export function currentPlan(env = process.env, home = homedir()) {
  const path = confPath(env, home);
  return resolveSigning(path, existsSync(path) ? readFileSync(path, 'utf8') : null);
}

function hasTool(name) {
  return (
    spawnSync('sh', ['-c', `command -v ${name}`], { env: { ...process.env, PATH: TOOL_PATH } })
      .status === 0
  );
}

function runJsign(settings, files, log) {
  const fd = openSync(log, 'a');
  try {
    const result = spawnSync('jsign', jsignArgs(settings, files), {
      env: { ...process.env, PATH: TOOL_PATH, ...jsignEnv(settings) },
      stdio: ['ignore', fd, fd],
    });
    return result.status === 0;
  } finally {
    closeSync(fd);
  }
}

// osslsigncode fetches Microsoft's revocation lists over plain HTTP; a fetch that stalls would
// otherwise hold the build for ever (seen 2026-12-15: 10 minutes on one file). Each try is cut
// off and the file tried again; a file that never answers fails the check by name.
const VERIFY_TIMEOUT_MS = 90_000;
const VERIFY_TRIES = 3;

/** osslsigncode's verdict on one file against Microsoft's root; its own words go to LOG. */
export function osslVerify(file, log) {
  for (let attempt = 1; attempt <= VERIFY_TRIES; attempt += 1) {
    const result = spawnSync(
      'osslsigncode',
      ['verify', '-in', file, '-CAfile', ROOT_PEM, '-TSA-CAfile', ROOT_PEM],
      {
        env: { ...process.env, PATH: TOOL_PATH },
        encoding: 'utf8',
        timeout: VERIFY_TIMEOUT_MS,
        killSignal: 'SIGKILL',
      }
    );
    const said = `${result.stdout ?? ''}${result.stderr ?? ''}`;
    const stalled = result.error?.code === 'ETIMEDOUT';
    appendFileSync(
      log,
      `== ${file}${stalled ? ` (try ${attempt}: no answer in 90 s)` : ''}\n${said}\n`
    );
    if (!stalled) return readVerify(said, result.status === 0);
  }
  return readVerify(`osslsigncode did not answer in ${VERIFY_TRIES} tries`, false);
}

function prove(file, expectedSigner, log) {
  const report = osslVerify(file, log);
  return { problem: judgeSignature(file, report, expectedSigner, log), report };
}

/**
 * Signs (unless verifyOnly) and proves. Returns the lines to print and whether it all held.
 * @param {{ verifyOnly: boolean, log: string, files: string[] }} request
 */
export function signAndProve({ verifyOnly, log, files }) {
  const missing = files.find((file) => !existsSync(file) || statSync(file).size === 0);
  if (missing !== undefined) return { ok: false, lines: [`no file to sign at ${missing}`] };
  const plan = currentPlan();
  if (plan.mode === 'invalid') return { ok: false, lines: [plan.problem] };
  if (plan.mode === 'unsigned') {
    return {
      ok: true,
      signed: false,
      lines: [
        unsignedLine(
          plan.reason,
          files.map((file) => basename(file))
        ),
      ],
    };
  }
  const tool = ['jsign', 'osslsigncode'].find((name) => !hasTool(name));
  if (tool !== undefined) {
    return {
      ok: false,
      lines: [
        `${tool} is not installed (~/.local/bin/${tool}): Windows programs cannot be signed and checked`,
      ],
    };
  }
  const { settings } = plan;
  // One call for every file: each call also fetches the certificate, which counts against the month.
  if (!verifyOnly && !runJsign(settings, files, log)) {
    return {
      ok: false,
      lines: [
        `signing failed; see ${log} (a 403 means the signing identity has lost its role, or its secret has expired)`,
      ],
    };
  }
  const lines = [];
  for (const file of files) {
    const { problem, report } = prove(file, settings.WIN_SIGNER, log);
    if (problem !== null) return { ok: false, lines: [...lines, problem] };
    lines.push(
      `${verifyOnly ? 'signature checked' : 'signed and checked'}: ${basename(file)}, by ${settings.WIN_SIGNER}, timestamped ${report.timestampTime}`
    );
  }
  return { ok: true, signed: true, lines };
}

function main(argv) {
  if (argv[0] === '--plan') {
    const build = { release: argv[1] !== '--test', lookedAt: lookedAt(process.env, homedir()) };
    const { ok, line } = buildPlanLine(currentPlan(), build);
    say(line);
    return ok ? 0 : 1;
  }
  const verifyOnly = argv[0] === '--verify';
  const [log, ...files] = verifyOnly ? argv.slice(1) : argv;
  if (log === undefined || files.length === 0) {
    say('usage: node scripts/signing/sign-windows.mjs [--verify] LOG FILE...  |  --plan [--test]');
    return 1;
  }
  const { ok, lines } = signAndProve({ verifyOnly, log, files });
  for (const line of lines) say(line);
  return ok ? 0 : 1;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main(process.argv.slice(2)));
}
