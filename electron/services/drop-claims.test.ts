import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLAIMS_PER_MINUTE,
  DropClaims,
  NODE_CLAIM_DEPS,
  SHARE_QUESTIONS_PER_MINUTE,
  hashOrdinaryFile,
  hashThroughOneHandle,
  isDroppablePath,
} from './drop-claims';
import type { DropClaimDeps } from './drop-claims';

const sha = (text: string): string => createHash('sha256').update(text).digest('hex');

let folder: string;
let granted: string[];

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'drops-'));
  granted = [];
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

function claims(overrides: Partial<DropClaimDeps> = {}): DropClaims {
  return new DropClaims({
    ...NODE_CLAIM_DEPS,
    confirmShare: async () => false,
    grant: (path) => granted.push(path),
    ...overrides,
  });
}

async function fileWith(name: string, content: string): Promise<string> {
  const path = join(folder, name);
  await writeFile(path, content);
  return path;
}

describe('a dropped file (R5-H4)', () => {
  it('is granted when the page proves it holds the content', async () => {
    const path = await fileWith('Exhibit 4.pdf', '%PDF-1.7 exhibit');

    expect(await claims().accept([{ path, sha256: sha('%PDF-1.7 exhibit') }])).toEqual([path]);
    expect(granted).toEqual([path]);
  });

  it('is granted for that content: the hash travels with the grant', async () => {
    const grant = vi.fn();
    const path = await fileWith('Exhibit 4.pdf', '%PDF-1.7 exhibit');

    await claims({ grant }).accept([{ path, sha256: sha('%PDF-1.7 exhibit') }]);

    expect(grant).toHaveBeenCalledWith(path, sha('%PDF-1.7 exhibit'));
  });

  it('is left out when the page only names it', async () => {
    const path = await fileWith('Privileged memo.pdf', '%PDF-1.7 privileged');

    expect(await claims().accept([{ path, sha256: sha('a guess') }])).toEqual([]);
    expect(granted).toEqual([]);
  });

  it('gives the same answer for a missing file, a folder and a wrong guess', async () => {
    const wrong = await fileWith('a.pdf', 'content');
    const answers = await claims().accept([
      { path: wrong, sha256: sha('x') },
      { path: join(folder, 'missing.pdf'), sha256: sha('x') },
      { path: folder, sha256: sha('x') },
    ]);

    expect(answers).toEqual([]);
  });

  it('never looks at a file the window would not take as a drop', async () => {
    const contentHash = vi.fn(NODE_CLAIM_DEPS.contentHash);
    const key = await fileWith('id_rsa', 'PRIVATE KEY');
    const shell = await fileWith('profile.sh', 'echo');
    const notes = await fileWith('notes.txt', 'notes');

    await claims({ contentHash }).accept([
      { path: key, sha256: sha('PRIVATE KEY') },
      { path: shell, sha256: sha('echo') },
      { path: notes, sha256: sha('notes') },
      { path: 'relative.pdf', sha256: sha('') },
      { path: '\\\\.\\pipe\\x.pdf', sha256: sha('') },
    ]);

    expect(contentHash).not.toHaveBeenCalled();
    expect(granted).toEqual([]);
  });
});

describe('the guessing budget', () => {
  it('stops answering after a burst of wrong guesses', async () => {
    const path = await fileWith('pin.pdf', '4821');
    const dropClaims = claims({ now: () => 1_000 });
    const guesses = Array.from({ length: CLAIMS_PER_MINUTE }, (_, guess) => ({
      path,
      sha256: sha(String(guess)),
    }));

    await dropClaims.accept(guesses);

    // The right answer, one guess past the limit, is still refused.
    expect(await dropClaims.accept([{ path, sha256: sha('4821') }])).toEqual([]);
  });

  it('counts a refused shape as a guess, though no file is touched for it', async () => {
    const path = await fileWith('pin.pdf', '4821');
    const dropClaims = claims({ now: () => 1_000 });
    const refused = Array.from({ length: CLAIMS_PER_MINUTE }, () => ({
      path: 'relative.pdf',
      sha256: sha(''),
    }));

    await dropClaims.accept(refused);

    expect(await dropClaims.accept([{ path, sha256: sha('4821') }])).toEqual([]);
  });

  it('does not count a claim that proves true', async () => {
    const path = await fileWith('Exhibit.pdf', 'exhibit');
    const dropClaims = claims({ now: () => 1_000 });
    const real = Array.from({ length: CLAIMS_PER_MINUTE * 3 }, () => ({
      path,
      sha256: sha('exhibit'),
    }));

    expect(await dropClaims.accept(real)).toHaveLength(CLAIMS_PER_MINUTE * 3);
  });

  it('comes back a minute after the guesses, not sooner', async () => {
    let now = 0;
    const path = await fileWith('pin.pdf', '4821');
    const dropClaims = claims({ now: () => now });
    await dropClaims.accept(
      Array.from({ length: CLAIMS_PER_MINUTE }, () => ({ path, sha256: sha('wrong') }))
    );

    now = 59_999;
    expect(await dropClaims.accept([{ path, sha256: sha('4821') }])).toEqual([]);
    // That refused claim was itself a guess, made at 59,999.
    now = 60_000;
    expect(await dropClaims.accept([{ path, sha256: sha('4821') }])).toEqual([path]);
  });
});

describe('reading a claimed file', () => {
  it('answers at once for a pipe, even when nothing looked first', async () => {
    const pipe = join(folder, 'Pipe.pdf');
    execFileSync('mkfifo', [pipe]);

    await expect(hashOrdinaryFile(pipe)).resolves.toBeNull();
    // The case of a pipe swapped in after the first look: the open itself must not wait for a writer.
    await expect(hashThroughOneHandle(pipe, 1_000)).resolves.toBeNull();
  }, 5_000);

  it('is null for a folder, a device and a link to either', async () => {
    const directory = join(folder, 'Folder.pdf');
    await mkdir(directory);
    const junction = join(folder, 'Junction.pdf');
    await symlink(directory, junction);
    const device = join(folder, 'Zero.pdf');
    await symlink('/dev/zero', device);

    expect(await hashOrdinaryFile(directory)).toBeNull();
    expect(await hashOrdinaryFile(junction)).toBeNull();
    expect(await hashOrdinaryFile(device)).toBeNull();
    expect(await hashThroughOneHandle(junction, 1_000)).toBeNull();
    expect(await hashThroughOneHandle(device, 1_000)).toBeNull();
  }, 5_000);

  it('is null for a file over the size the app can open', async () => {
    const path = await fileWith('Big.pdf', 'x'.repeat(1_000));

    expect(await hashOrdinaryFile(path, 999)).toBeNull();
    expect(await hashOrdinaryFile(path, 1_000)).toBe(sha('x'.repeat(1_000)));
  });

  it('reads a link to an ordinary file as that file', async () => {
    const real = await fileWith('Real.pdf', 'real');
    const link = join(folder, 'Link.pdf');
    await symlink(real, link);

    expect(await hashOrdinaryFile(link)).toBe(sha('real'));
  });
});

describe('the shape of a claimed path on Windows', () => {
  it.each([
    ['an ordinary file on a drive', 'C:\\Matters\\Ashford\\Exhibit A.pdf', true],
    ['forward slashes', 'C:/Matters/Ashford/Exhibit A.pdf', true],
    ['an upper-case extension', 'C:\\Matters\\EXHIBIT.PDF', true],
    ['a long-path spelling of a drive', '\\\\?\\C:\\Matters\\Exhibit A.pdf', true],
    ['a share', '\\\\fileserver\\matters\\Exhibit A.pdf', true],
    ['a stream on another file', 'C:\\Users\\a\\notes.txt:hidden.pdf', false],
    ['the default stream spelled out', 'C:\\Matters\\Exhibit.pdf::$DATA', false],
    ['a stream on a folder', 'C:\\Matters:stream\\Exhibit.pdf', false],
    ['the null device', 'C:\\Matters\\NUL.pdf', false],
    ['a device name with a space', 'C:\\Matters\\CON .pdf', false],
    ['a serial port', 'C:\\Matters\\com1.pdf', false],
    ['console input', 'C:\\Matters\\CONIN$.pdf', false],
    ['a trailing dot', 'C:\\Matters\\Exhibit.pdf.', false],
    ['a trailing space', 'C:\\Matters\\Exhibit.pdf ', false],
    ['a wildcard', 'C:\\Matters\\*.pdf', false],
    ['a pipe', '\\\\.\\pipe\\x.pdf', false],
    ['a raw volume', '\\\\?\\Volume{1}\\x.pdf', false],
    ['a share through the device namespace', '\\\\?\\UNC\\evil.example\\share\\x.pdf', false],
    ['a drive through the device namespace', '\\\\.\\C:\\Matters\\x.pdf', false],
    ['a path relative to the current drive', '\\Matters\\Exhibit.pdf', false],
    ['a path relative to a drive’s own folder', 'C:Exhibit.pdf', false],
    ['a bare name', 'Exhibit.pdf', false],
    ['a server named with a wildcard', '\\\\?evil\\share\\Brief.pdf', false],
    ['a shortcut', 'C:\\Matters\\Exhibit.pdf.lnk', false],
    ['a Word document', 'C:\\Matters\\Letter.docx', false],
    ['a web page', 'C:\\Users\\a\\Downloads\\page.html', false],
  ])('%s', (_what, path, droppable) => {
    expect(isDroppablePath(path, 'win32')).toBe(droppable);
  });

  it('reads nothing for a path of the wrong shape', async () => {
    const contentHash = vi.fn(async () => sha(''));
    const refused = ['C:\\Users\\a\\notes.txt:hidden.pdf', 'C:\\Matters\\NUL.pdf', 'C:Exhibit.pdf'];

    const accepted = await claims({ contentHash, platform: 'win32' }).accept(
      refused.map((path) => ({ path, sha256: sha('') }))
    );

    expect(accepted).toEqual([]);
    expect(contentHash).not.toHaveBeenCalled();
  });
});

describe('a dropped file on a network share', () => {
  const share = '\\\\evil.example\\share\\Brief.pdf';
  const onWindows = { platform: 'win32' } as const;

  it('is not touched at all unless the attorney says so in a native prompt', async () => {
    const contentHash = vi.fn(async () => sha('x'));
    const confirmShare = vi.fn(async () => false);

    const accepted = await claims({ ...onWindows, contentHash, confirmShare }).accept([
      { path: share, sha256: sha('x') },
    ]);

    expect(accepted).toEqual([]);
    expect(confirmShare).toHaveBeenCalledWith('\\\\evil.example\\share');
    // No stat, no read: nothing that would make Windows log in to that server.
    expect(contentHash).not.toHaveBeenCalled();
  });

  it('asks once per share, and a yes lets the attorney’s own share work', async () => {
    const confirmShare = vi.fn(async () => true);
    const dropClaims = claims({ ...onWindows, contentHash: async () => sha('x'), confirmShare });
    const second = '//evil.example/share/Other.pdf';

    expect(await dropClaims.accept([{ path: share, sha256: sha('x') }])).toEqual([share]);
    expect(await dropClaims.accept([{ path: second, sha256: sha('x') }])).toEqual([second]);
    expect(confirmShare).toHaveBeenCalledTimes(1);
  });

  it.each([
    '\\\\.evil\\share\\Brief.pdf',
    '\\\\evil@SSL\\DavWWWRoot\\Brief.pdf',
    '//10.0.0.9/c$/Brief.pdf',
  ])('asks for a server however its name is spelled: %s', async (path) => {
    const contentHash = vi.fn(async () => sha('x'));
    const confirmShare = vi.fn(async () => false);

    await claims({ ...onWindows, contentHash, confirmShare }).accept([{ path, sha256: sha('x') }]);

    expect(confirmShare).toHaveBeenCalledTimes(1);
    expect(contentHash).not.toHaveBeenCalled();
  });

  it('cannot be used to nag: a page gets three questions a minute, whatever it names', async () => {
    let now = 0;
    const contentHash = vi.fn(async () => sha('x'));
    const confirmShare = vi.fn(async () => false);
    const dropClaims = claims({ ...onWindows, contentHash, confirmShare, now: () => now });
    const servers = Array.from({ length: 40 }, (_, index) => ({
      path: `\\\\evil-${index}.example\\share\\Brief.pdf`,
      sha256: sha('x'),
    }));

    expect(await dropClaims.accept(servers)).toEqual([]);
    expect(confirmShare).toHaveBeenCalledTimes(SHARE_QUESTIONS_PER_MINUTE);
    expect(contentHash).not.toHaveBeenCalled();

    // A share nobody was asked about is not remembered as refused.
    now = 61_000;
    confirmShare.mockResolvedValue(true);
    const last = servers.at(-1);
    expect(await dropClaims.accept(last === undefined ? [] : [last])).toHaveLength(1);
  });
});
