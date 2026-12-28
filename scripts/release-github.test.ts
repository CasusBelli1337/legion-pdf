/**
 * The release script against a pretend build folder and a pretend `gh`: what it
 * sends, and that it stops when the fixed-name copy is not the installer.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { version } from '../package.json';

const SCRIPT = resolve(import.meta.dirname, 'release-github.sh');
const SETUP = `LegionPDF-${version}-Setup.exe`;
const BYTES = Buffer.from('MZ pretend installer');

let folder = '';

function program(name: string, body: string): void {
  writeFileSync(join(folder, 'bin', name), `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(join(folder, 'bin', name), 0o755);
}

/** Records what would be uploaded, and answers with the files' own hashes, as GitHub does. */
const GH = `
case "$1 $2" in
  "release view") exit 0 ;;
  "release create") shift 2; for arg in "$@"; do [ -f "$arg" ] && [ "$arg" != "$NOTES_FILE" ] && echo "$arg"; done > "$SENT" ;;
  "api "*) while read -r f; do echo "sha256:$(/usr/bin/sha256sum "$f" | cut -d' ' -f1) $(basename "$f")"; done < "$SENT" | \${GH_FILTER:-cat} ;;
esac`;

function release(env: Record<string, string> = {}) {
  return spawnSync('bash', [SCRIPT, folder, join(folder, 'notes.md')], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${join(folder, 'bin')}:${process.env['PATH'] ?? ''}`,
      SENT: join(folder, 'sent.txt'),
      NOTES_FILE: join(folder, 'notes.md'),
      ...env,
    },
  });
}

const sent = (): string[] =>
  readFileSync(join(folder, 'sent.txt'), 'utf8')
    .trim()
    .split('\n')
    .map((path) => path.slice(folder.length + 1));

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'release-github-'));
  execFileSync('mkdir', [join(folder, 'bin')]);
  program('gh', GH);
  const sha512 = createHash('sha512').update(BYTES).digest('base64');
  const files: Record<string, string | Buffer> = {
    [SETUP]: BYTES,
    [`${SETUP}.blockmap`]: 'map',
    'latest.yml': `version: ${version}\nfiles:\n  - url: ${SETUP}\n    sha512: ${sha512}\n    size: ${BYTES.length}\n`,
    'commit.txt': 'abc123\n',
    'notes.md': 'Notes\n',
    'SUMMARY.txt':
      'kind       release\nsignatures every program and library checked: 2 files, 2 signed by A Publisher\n',
  };
  for (const [name, content] of Object.entries(files)) writeFileSync(join(folder, name), content);
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe.skipIf(process.platform === 'win32')('scripts/release-github.sh', () => {
  it('sends four files, the installer twice: once under the name that never changes', () => {
    const run = release();
    expect(run.stdout + run.stderr).toContain('every file on the release matches');
    expect(run.status).toBe(0);
    expect(sent()).toEqual([SETUP, `${SETUP}.blockmap`, 'latest.yml', 'LegionPDF-Setup.exe']);
    expect(readFileSync(join(folder, 'LegionPDF-Setup.exe'))).toEqual(BYTES);
    expect(readFileSync(join(folder, 'latest.yml'), 'utf8')).not.toContain('LegionPDF-Setup.exe');
  });

  it('publishes nothing when the copy is not the same bytes', () => {
    program('cp', 'printf "short copy" > "${@: -1}"');
    const run = release();
    expect(run.status).toBe(1);
    expect(run.stdout).toContain('nothing was published');
    expect(() => sent()).toThrow();
  });

  it('says so when the release is missing the fixed-name copy afterwards', () => {
    const run = release({ GH_FILTER: 'grep -v LegionPDF-Setup.exe' });
    expect(run.status).toBe(1);
    expect(run.stdout).toContain('PUBLISHED, BUT WRONG: LegionPDF-Setup.exe');
  });
});
