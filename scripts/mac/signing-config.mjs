// The Mac signing settings file: where it is, what it says, and what that means for a build. The
// Mac's half of scripts/signing/signing-config.mjs, with the same rules. Pure functions only
// (signing-config.test.ts); sign-app.mjs does the work.
//
// The file is LEGION_PDF_MAC_SIGNING_CONF when that is set, else ~/.config/legion-pdf/
// mac-signing.conf. It names key files, so it lives in no repository, at mode 600; its shape is
// signing.example.conf. A release build without one stops: a Mac would refuse to open it. A test
// build is then signed "ad hoc" (no identity), which runs only where its owner approves it.
//
// #seam:mac-signing-tiers: the tiers and the keys each one needs. The owner's other Mac product
// reads the same table, so one settings file can serve both; a new tier is added to both.

import { join } from 'node:path';

export const CONF_VARIABLE = 'LEGION_PDF_MAC_SIGNING_CONF';
/** Under the home folder: where a build looks when CONF_VARIABLE is not set. */
export const DEFAULT_CONF = '.config/legion-pdf/mac-signing.conf';

/** Keys that name a file; the rest are plain values. */
const FILE_KEYS = ['MAC_SIGN_KEY', 'MAC_SIGN_CERT', 'MAC_NOTARY_KEY_P8'];

/** #seam:mac-signing-tiers */
export const TIER_KEYS = Object.freeze({
  adhoc: [],
  'developer-id': [...FILE_KEYS, 'MAC_NOTARY_KEY_ID', 'MAC_NOTARY_ISSUER_ID'],
});

const KEY = /^MAC_[A-Z0-9_]+$/;

/** @param {Record<string, string | undefined>} env @param {string} home */
export function confPath(env, home) {
  const named = env[CONF_VARIABLE]?.trim();
  return named ? named : join(home, DEFAULT_CONF);
}

/** KEY=VALUE lines, no quotes; a leading ~/ is the home folder. */
export function parseConf(text, home) {
  const settings = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const at = line.indexOf('=');
    if (line.startsWith('#') || at <= 0) continue;
    const key = line.slice(0, at).trim();
    if (KEY.test(key))
      settings[key] = line
        .slice(at + 1)
        .trim()
        .replace(/^~\//, `${home}/`);
  }
  return settings;
}

/**
 * What a build does with this file. `text` is null when there is no file.
 * @returns {{ mode: 'adhoc', reason: string, missing?: boolean }
 *   | { mode: 'developer-id', settings: Record<string, string>, notarize: boolean }
 *   | { mode: 'invalid', problem: string }}
 */
export function resolveSigning({ path, text, home, exists }) {
  if (text === null) return { mode: 'adhoc', reason: `no settings file at ${path}`, missing: true };
  const settings = { MAC_SIGNING: 'adhoc', MAC_NOTARIZE: '1', ...parseConf(text, home) };
  const tier = settings.MAC_SIGNING;
  if (!Object.hasOwn(TIER_KEYS, tier)) {
    return {
      mode: 'invalid',
      problem: `${path}: MAC_SIGNING must be adhoc or developer-id, not ${tier}`,
    };
  }
  if (tier === 'adhoc') return { mode: 'adhoc', reason: `MAC_SIGNING=adhoc in ${path}` };
  const unset = TIER_KEYS[tier].find((key) => !settings[key]);
  if (unset !== undefined) return { mode: 'invalid', problem: `${path}: ${unset} is not set` };
  const lost = FILE_KEYS.find((key) => !exists(settings[key]));
  if (lost !== undefined) {
    return { mode: 'invalid', problem: `${path}: the file ${lost} names does not exist` };
  }
  return { mode: 'developer-id', settings, notarize: settings.MAC_NOTARIZE !== '0' };
}

/**
 * Who a certificate says is signing, or why it cannot sign a download.
 * @param {{ subject: string, validTo: string }} certificate node's X509Certificate
 */
export function readCertificate(certificate, now) {
  const field = (name) => new RegExp(`^${name}=(.*)$`, 'm').exec(certificate.subject)?.[1] ?? '';
  const signer = field('CN');
  const until = new Date(certificate.validTo);
  if (!signer.startsWith('Developer ID Application:')) {
    return {
      problem: `the certificate is "${signer}", not a Developer ID Application certificate`,
    };
  }
  if (!(until > now)) {
    return { problem: `the certificate expired on ${until.toISOString().slice(0, 10)}` };
  }
  return { signer, team: field('OU'), until: until.toISOString().slice(0, 10) };
}

/** What a build is told: a tab-separated mode and detail, or the reason it must stop. */
export function buildPlanLine(plan, build) {
  if (plan.mode === 'invalid') return { ok: false, line: plan.problem };
  if (plan.mode === 'developer-id') {
    if (build.release && !plan.notarize) {
      return { ok: false, line: 'a release build must be notarized: MAC_NOTARIZE=0 is for trials' };
    }
    return { ok: true, line: `developer-id\t${build.signer}` };
  }
  if (build.release) {
    return {
      ok: false,
      line:
        `a release build must be signed and notarized, and there is no Developer ID to do it with ` +
        `(${plan.reason}). Point at yours: export ${CONF_VARIABLE}=/path/to/signing.conf (its ` +
        'shape: scripts/mac/signing.example.conf). Only a --test-version build may go without.',
    };
  }
  return { ok: true, line: `adhoc\t${plan.reason}` };
}
