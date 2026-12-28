// Asks Apple to notarize a signed app or disk image, and staples Apple's ticket to it, so a Mac
// opens it without a warning even when it is offline.
//
// Apple's service sometimes drops the connection after an upload it accepted, or takes longer than
// one wait. The submission is still good, so it is waited on again by its number instead of failing
// the build (learned on the owner's other Mac product: a dropped poll cost a whole rebuild).

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rcodesign } from './rcodesign.mjs';

const DROPPED = /error sending request|reached wait limit/;
const RETRY_MS = 45_000;
const GIVE_UP_MS = 40 * 60_000;

/** rcodesign's key file, from the .p8 Apple gives and the two numbers that go with it. */
export function apiKeyJson(settings, p8) {
  const body = p8
    .split(/\r?\n/)
    .filter((line) => !line.startsWith('-----'))
    .join('');
  if (body === '') throw new Error('the notarization key file (MAC_NOTARY_KEY_P8) holds no key');
  return JSON.stringify({
    issuer_id: settings.MAC_NOTARY_ISSUER_ID,
    key_id: settings.MAC_NOTARY_KEY_ID,
    private_key: body,
  });
}

/** The submission to wait on again, or null when waiting cannot help. */
export function resumable(said) {
  const id = [...said.matchAll(/created submission ID: ([0-9a-f-]+)/g)].at(-1)?.[1];
  if (id === undefined) return null;
  // Before its upload finished there is nothing at Apple's end that could ever be accepted.
  const uploaded = /S3 upload completed|poll state after/.test(said.slice(said.lastIndexOf(id)));
  const lastWords = said.trimEnd().split('\n').slice(-3).join('\n');
  return uploaded && DROPPED.test(lastWords) ? id : null;
}

export function wasAccepted(said) {
  return /poll state after \d+s: Accepted/.test(said);
}

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

async function waitAgain(id, run, clock) {
  const deadline = clock.now() + GIVE_UP_MS;
  for (;;) {
    const wait = run(['notary-wait', '--max-wait-seconds', '600', id]);
    if (wait.ok) return wasAccepted(wait.said);
    if (!DROPPED.test(wait.said) || clock.now() >= deadline) return false;
    await clock.pause(RETRY_MS);
  }
}

/** The steps, with the tool and the clock handed in (notary.test.ts). Throws unless accepted. */
export async function submitAndStaple(target, run, staple, clock) {
  const sent = run(['notary-submit', '--max-wait-seconds', '1800', '--staple', target]);
  if (sent.ok) return;
  const id = resumable(sent.said);
  if (id === null) throw new Error('Apple did not notarize it');
  if (!(await waitAgain(id, run, clock))) throw new Error(`Apple did not accept submission ${id}`);
  if (!staple(target).ok) throw new Error('notarized, but the ticket could not be stapled');
}

/** Notarizes `target` in place. The key file exists only while this runs, in a private folder. */
export async function notarize(target, settings, log) {
  const secret = mkdtempSync(join(tmpdir(), 'legion-notary-'));
  try {
    const key = join(secret, 'key.json');
    writeFileSync(key, apiKeyJson(settings, readFileSync(settings.MAC_NOTARY_KEY_P8, 'utf8')), {
      mode: 0o600,
    });
    await submitAndStaple(
      target,
      ([command, ...rest]) => rcodesign([command, '--api-key-file', key, ...rest], log),
      (path) => rcodesign(['staple', path], log),
      { now: () => Date.now(), pause }
    );
  } finally {
    rmSync(secret, { recursive: true, force: true });
  }
}
