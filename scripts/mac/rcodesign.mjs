// Runs rcodesign, the open-source signer that does on Linux what Apple's codesign, notarytool and
// stapler do on a Mac. Its own words go to the build's log; no key's content is ever on its command
// line, only the paths of the files that hold them.

import { spawnSync } from 'node:child_process';
import { appendFileSync, closeSync, openSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const PATH = `${join(homedir(), '.local/bin')}:${process.env.PATH ?? ''}`;

/** True when it ended well. What this run said is `said`. */
export function rcodesign(args, log) {
  appendFileSync(log, `\n== rcodesign ${args[0]}\n`);
  const from = readFileSync(log).length;
  const file = openSync(log, 'a');
  try {
    const run = spawnSync('rcodesign', args, {
      env: { ...process.env, PATH },
      stdio: ['ignore', file, file],
    });
    if (run.error !== undefined) {
      throw new Error('rcodesign is not installed (it belongs in ~/.local/bin)');
    }
    return { ok: run.status === 0, said: readFileSync(log).subarray(from).toString('utf8') };
  } finally {
    closeSync(file);
  }
}
