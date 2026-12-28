// The signing settings file: where it is, what it says, and what that means for a build.
// Pure functions only (signing-config.test.ts); sign-windows.mjs does the work.
//
// The file is LEGION_PDF_SIGNING_CONF when that is set, else ~/.config/legion-pdf/signing.conf
// (DEFAULT_CONF). It holds a secret, so it lives in no repository, at mode 600; its shape is
// signing.example.conf. A release build without one stops (buildPlanLine): it would go out
// unsigned, and every signed copy would refuse it as an update. A test build may go unsigned, and
// a file saying WIN_SIGNING=none builds unsigned on purpose.
//
// #seam:win-signing-tiers: the tiers and the keys each one needs. The other product's signing
// script carries the same table; a new tier is added to both.

import { join } from 'node:path';

export const CONF_VARIABLE = 'LEGION_PDF_SIGNING_CONF';
/** Under the home folder: where a build looks when CONF_VARIABLE is not set. */
export const DEFAULT_CONF = '.config/legion-pdf/signing.conf';

export const DEFAULTS = Object.freeze({
  WIN_SIGNING: 'none',
  WIN_SIGNER: 'Arthur Rothrock',
  WIN_TIMESTAMP: 'http://timestamp.acs.microsoft.com',
});

/** #seam:win-signing-tiers */
export const TIER_KEYS = Object.freeze({
  none: [],
  'artifact-signing': [
    'AZURE_TENANT_ID',
    'AZURE_CLIENT_ID',
    'AZURE_CLIENT_SECRET',
    'SIGNING_ENDPOINT',
    'SIGNING_ACCOUNT',
    'SIGNING_PROFILE',
  ],
});

const KEY = /^(WIN|AZURE|SIGNING)_[A-Z0-9_]+$/;

/** @param {Record<string, string | undefined>} env @param {string} home */
export function confPath(env, home) {
  const named = env[CONF_VARIABLE]?.trim();
  return named ? named : join(home, DEFAULT_CONF);
}

/**
 * The path a build looked at, and why there, for the line that stops it.
 * @param {Record<string, string | undefined>} env @param {string} home
 */
export function lookedAt(env, home) {
  const named = Boolean(env[CONF_VARIABLE]?.trim());
  const why = named ? `named by ${CONF_VARIABLE}` : `the default; ${CONF_VARIABLE} is not set`;
  return `${confPath(env, home)} (${why})`;
}

/**
 * KEY=VALUE lines, no quotes; `#` comments and anything that is not a signing key are ignored.
 * @param {string} text
 * @returns {Record<string, string>}
 */
export function parseConf(text) {
  /** @type {Record<string, string>} */
  const settings = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const at = line.indexOf('=');
    if (at <= 0) continue;
    const key = line.slice(0, at).trim();
    if (KEY.test(key)) settings[key] = line.slice(at + 1).trim();
  }
  return settings;
}

/**
 * What a build does with this file. `text` is null when there is no file (`missing`: a release
 * build stops on it, buildPlanLine).
 * @param {string} path @param {string | null} text
 * @returns {{ mode: 'unsigned', reason: string, missing?: boolean }
 *   | { mode: 'artifact-signing', settings: Record<string, string> }
 *   | { mode: 'invalid', problem: string }}
 */
export function resolveSigning(path, text) {
  if (text === null) {
    return { mode: 'unsigned', reason: `no signing file at ${path}`, missing: true };
  }
  const settings = { ...DEFAULTS, ...parseConf(text) };
  const tier = settings.WIN_SIGNING;
  if (!Object.hasOwn(TIER_KEYS, tier)) {
    return {
      mode: 'invalid',
      problem: `${path}: WIN_SIGNING must be none or artifact-signing, not ${tier}`,
    };
  }
  if (tier === 'none') return { mode: 'unsigned', reason: `WIN_SIGNING=none in ${path}` };
  const missing = TIER_KEYS[tier].find((key) => !settings[key]);
  if (missing !== undefined) {
    return {
      mode: 'invalid',
      problem: `${path}: ${missing} is not set (needed for WIN_SIGNING=${tier})`,
    };
  }
  return { mode: 'artifact-signing', settings };
}

/**
 * What `sign-windows.mjs --plan` tells a build: a tab-separated mode and detail, or the reason it
 * must stop. A RELEASE build with no settings file stops, naming the path it looked at and how
 * to point at the real one: it must not go out unsigned by accident.
 * @param {ReturnType<typeof resolveSigning>} plan
 * @param {{ release: boolean, lookedAt: string }} build
 * @returns {{ ok: boolean, line: string }}
 */
export function buildPlanLine(plan, build) {
  if (plan.mode === 'invalid') return { ok: false, line: plan.problem };
  if (plan.mode === 'artifact-signing') {
    return { ok: true, line: `artifact-signing\t${publisherName(plan.settings)}` };
  }
  if (plan.missing === true && build.release) {
    return {
      ok: false,
      line:
        `a release build must be signed, and there is no signing settings file at ${build.lookedAt}. ` +
        `Point at yours: export ${CONF_VARIABLE}=/path/to/signing.conf (its shape: ` +
        'scripts/signing/signing.example.conf). Only a --test-version build may go unsigned.',
    };
  }
  return { ok: true, line: `unsigned\t${plan.reason}` };
}

/** The plain line an unsigned build prints, naming what Windows will show. @param {string} reason @param {string[]} names */
export function unsignedLine(reason, names) {
  return `not signed (${reason}): Windows will say "Unknown publisher" for ${names.join(', ')}`;
}

/**
 * jsign's command line. The secret is NOT here: jsign reads it from its environment (jsignEnv).
 * @param {Record<string, string>} settings @param {string[]} files
 */
export function jsignArgs(settings, files) {
  const endpoint = (settings.SIGNING_ENDPOINT ?? '').replace(/^https:\/\//, '').replace(/\/+$/, '');
  return [
    '--storetype',
    'TRUSTEDSIGNING',
    '--keystore',
    endpoint,
    '--alias',
    `${settings.SIGNING_ACCOUNT}/${settings.SIGNING_PROFILE}`,
    '--alg',
    'SHA-256',
    '--tsaurl',
    settings.WIN_TIMESTAMP ?? DEFAULTS.WIN_TIMESTAMP,
    '--tsmode',
    'RFC3161',
    '--replace',
    ...files,
  ];
}

/** @param {Record<string, string>} settings */
export function jsignEnv(settings) {
  return {
    AZURE_TENANT_ID: settings.AZURE_TENANT_ID ?? '',
    AZURE_CLIENT_ID: settings.AZURE_CLIENT_ID ?? '',
    AZURE_CLIENT_SECRET: settings.AZURE_CLIENT_SECRET ?? '',
  };
}

/**
 * What electron-updater must find on an update before it installs it (electron-builder's
 * win.signtoolOptions.publisherName, written into app-update.yml). WIN_PUBLISHER may give the
 * certificate's full subject for a stricter match; otherwise the signer's common name.
 * @param {Record<string, string>} settings
 */
export function publisherName(settings) {
  return settings.WIN_PUBLISHER || `CN=${settings.WIN_SIGNER ?? DEFAULTS.WIN_SIGNER}`;
}
