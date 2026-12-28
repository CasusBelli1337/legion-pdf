import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { IPC, PUSH_CHANNELS } from '@shared/ipc';
import type { RequestSchemas } from './contract';
import { IPC_SCHEMAS, SEND_SCHEMAS, parseArgs } from './index';
import { MAX_BOOKMARK_DEPTH } from './ops';
import { DOC, TOKEN, VALID_REQUESTS, VALID_SENDS } from './valid-requests.testkit';

const RAW_PATH = 'C:\\Users\\dashford\\AppData\\Roaming\\Startup\\run.bat';
const ALL_VALID: Record<string, unknown[]> = { ...VALID_REQUESTS, ...VALID_SENDS };

function declaredChannels(): string[] {
  const pushes: readonly string[] = PUSH_CHANNELS;
  return Object.values(IPC)
    .flatMap((group) => Object.values<string>(group))
    .filter((channel) => !pushes.includes(channel));
}

function accepts(channel: string, args: unknown[]): boolean {
  try {
    parseArgs(channel, args);
    return true;
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Every plain object reachable in `value`, each paired with a way to rebuild the whole with it replaced. */
function objectSites(
  value: unknown,
  rebuild: (next: unknown) => unknown
): Array<(extra: Record<string, unknown>) => unknown> {
  if (Array.isArray(value)) {
    return value.flatMap((item: unknown, index) =>
      objectSites(item, (next) =>
        rebuild(value.map((old: unknown, at) => (at === index ? next : old)))
      )
    );
  }
  if (!isRecord(value)) return [];
  const here = (extra: Record<string, unknown>): unknown => rebuild({ ...value, ...extra });
  const below = Object.entries(value).flatMap(([key, item]) =>
    objectSites(item, (next) => rebuild({ ...value, [key]: next }))
  );
  return [here, ...below];
}

describe('IPC schemas cover the contract', () => {
  it('has a schema for every invoke and send channel in shared/ipc.ts, and no others', () => {
    const withSchema = [...Object.keys(IPC_SCHEMAS), ...Object.keys(SEND_SCHEMAS)].sort();
    expect(withSchema).toEqual(declaredChannels().sort());
  });

  it('is typed against the contract: a schema of the wrong shape does not compile', () => {
    // @ts-expect-error file:close takes a document id, not a number.
    const drifted: RequestSchemas<'file:close'> = { 'file:close': z.tuple([z.number()]) };
    expect(drifted).toBeDefined();
  });

  it('accepts a realistic request on every channel', () => {
    expect(Object.keys(ALL_VALID).sort()).toEqual(declaredChannels().sort());
    const refused = Object.entries(ALL_VALID).filter(([channel, args]) => !accepts(channel, args));
    expect(refused.map(([channel]) => channel)).toEqual([]);
  });

  it('hands back the arguments unchanged when they pass', () => {
    const args = VALID_REQUESTS['stamp:bates'];
    expect(parseArgs('stamp:bates', args)).toEqual(args);
  });
});

describe('IPC schemas refuse what the contract does not name', () => {
  it('refuses an unknown field on any object, at any depth, on every channel', () => {
    const leaks: string[] = [];
    let sites = 0;
    for (const [channel, args] of Object.entries(ALL_VALID)) {
      for (const withExtra of objectSites(args, (next) => next)) {
        sites += 1;
        if (accepts(channel, withExtra({ smuggled: RAW_PATH }) as unknown[])) leaks.push(channel);
      }
    }
    expect(sites).toBeGreaterThan(60);
    expect(leaks).toEqual([]);
  });

  it('refuses an extra argument and a missing argument on every channel', () => {
    for (const [channel, args] of Object.entries(ALL_VALID)) {
      expect(accepts(channel, [...args, RAW_PATH]), `${channel} + extra`).toBe(false);
    }
    expect(accepts('file:open', [])).toBe(false);
    expect(accepts('stamp:bates', [DOC])).toBe(false);
  });

  it('refuses a channel that has no schema', () => {
    expect(accepts('file:saveTo', [DOC, RAW_PATH])).toBe(false);
    expect(accepts('stamp:signatureAdd', [RAW_PATH, 'x'])).toBe(false);
    expect(accepts('constructor', [])).toBe(false);
  });
});

describe('IPC schemas hold a token wherever a path is named', () => {
  const [, insertFrom] = VALID_REQUESTS['ops:insertFrom'];
  const [, exportRun] = VALID_REQUESTS['export:run'];
  const cases: Array<[string, unknown[]]> = [
    ['file:open', [RAW_PATH]],
    ['file:open', ['\\\\evil.example\\share\\a.pdf']],
    ['file:recentForget', [RAW_PATH]],
    ['ops:merge', [{ sources: [{ filePath: RAW_PATH }], preserveBookmarks: true }]],
    ['ops:insertFrom', [DOC, { ...insertFrom, sourceFilePath: RAW_PATH }]],
    ['ocr:bulk', [[RAW_PATH], { overwrite: false }]],
    ['ocr:bulk', [[TOKEN], { outputDir: RAW_PATH, overwrite: false }]],
    ['export:run', [DOC, { ...exportRun, outputPath: RAW_PATH }]],
    ['export:plan', [DOC, { format: 'docx', outputPath: RAW_PATH }]],
    ['export:plan', [DOC, { format: 'docx', outputPath: TOKEN }]],
    ['app:openPath', [RAW_PATH]],
    ['app:openPath', ['https://example.com']],
    ['app:showInFolder', [RAW_PATH]],
  ];

  it.each(cases)('%s refuses a raw path', (channel, args) => {
    expect(accepts(channel, args)).toBe(false);
  });

  // Red team R6-M1: "include these local files" names files beside a web page.
  it('takes the files to include with a web page by plain name only', () => {
    const including = (...names: unknown[]): boolean =>
      accepts('file:open', [TOKEN, { includeLocalFiles: names }]);
    expect(including('hard.png', 'other-client-scan.png', 'Exhibit A (2).jpg')).toBe(true);
    expect(accepts('file:open', [TOKEN, {}])).toBe(true);
    for (const name of [
      '../outside/photo.png',
      'images/chart.png',
      'images\\chart.png',
      '/etc/passwd',
      'C:secret.txt',
      '..',
      '.',
      '',
      'a\0.png',
      7,
    ]) {
      expect(including(name), String(name)).toBe(false);
    }
    expect(accepts('file:open', [TOKEN, { includeLocalFiles: ['a.png'], folder: '/' }])).toBe(
      false
    );
    expect(accepts('file:open', [TOKEN, { includeLocalFiles: 'a.png' }])).toBe(false);
  });

  it('refuses a token with anything appended to it', () => {
    expect(accepts('file:open', [`${TOKEN}/../../x`])).toBe(false);
    expect(accepts('file:open', [` ${TOKEN}`])).toBe(false);
  });
});

describe('IPC schemas bound sizes and numbers', () => {
  const [, bates] = VALID_REQUESTS['stamp:bates'];
  const [, apply] = VALID_REQUESTS['redact:apply'];
  const [ask] = VALID_REQUESTS['ai:ask'];

  it('refuses an over-long string', () => {
    expect(accepts('stamp:bates', [DOC, { ...bates, prefix: 'A'.repeat(513) }])).toBe(false);
    expect(accepts('file:read', ['a'.repeat(129)])).toBe(false);
    expect(accepts('comments:update', [DOC, { id: '12-0', text: 'x'.repeat(100_001) }])).toBe(
      false
    );
    expect(accepts('ai:setKey', ['anthropic', 'k'.repeat(4097)])).toBe(false);
    expect(accepts('app:openExternal', [`https://example.com/${'a'.repeat(2048)}`])).toBe(false);
    expect(accepts('ops:split', [DOC, { ranges: ['1'.repeat(10_001)] }])).toBe(false);
  });

  it('refuses an over-size array', () => {
    const tooManyPages = Array.from({ length: 100_001 }, () => 1);
    expect(accepts('ops:delete', [DOC, { pages: tooManyPages }])).toBe(false);
    const tooManyFiles = Array.from({ length: 5_001 }, () => TOKEN);
    expect(accepts('ocr:bulk', [tooManyFiles, { overwrite: false }])).toBe(false);
    const tooManySources = Array.from({ length: 2_001 }, () => ({ docId: DOC }));
    expect(accepts('ops:merge', [{ sources: tooManySources, preserveBookmarks: true }])).toBe(
      false
    );
    const tooManyTalk = Array.from({ length: 2_001 }, () => ask.messages[0]);
    expect(accepts('ai:ask', [{ ...ask, messages: tooManyTalk }])).toBe(false);
    const claims = Array.from({ length: 201 }, () => ({ path: '/a.pdf', sha256: 'ab'.repeat(32) }));
    expect(accepts('file:claimDrops', [claims])).toBe(false);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'refuses %s where a number belongs',
    (bad) => {
      expect(accepts('stamp:bates', [DOC, { ...bates, fontSize: bad }])).toBe(false);
      expect(accepts('redact:apply', [DOC, { ...apply, dpi: bad }])).toBe(false);
      expect(accepts('edit:inspect', [DOC, { page: 1, at: { x: bad, y: 0 } }])).toBe(false);
    }
  );

  it('refuses a page that is not a whole number from 1, and a resolution out of range', () => {
    expect(accepts('edit:blocks', [DOC, 0])).toBe(false);
    expect(accepts('edit:blocks', [DOC, 1.5])).toBe(false);
    expect(accepts('redact:apply', [DOC, { ...apply, dpi: 5_000 }])).toBe(false);
    expect(accepts('ops:rotate', [DOC, { pages: [1], degrees: 45 }])).toBe(false);
  });

  it('refuses the wrong type', () => {
    expect(accepts('file:read', [42])).toBe(false);
    expect(accepts('file:read', [{ toString: () => DOC }])).toBe(false);
    expect(accepts('stamp:bates', [DOC, 'not options'])).toBe(false);
    expect(accepts('stamp:bates', [DOC, { ...bates, whiteBackingBox: 'yes' }])).toBe(false);
    expect(accepts('stamp:signatureAddBytes', [[137, 80, 78, 71], 'Signature'])).toBe(false);
    expect(accepts('ocr:run', [DOC, { pages: [1], language: '../eng', dpi: 300 }])).toBe(false);
    expect(accepts('file:claimDrops', [[{ path: '/a.pdf', sha256: 'AB'.repeat(32) }]])).toBe(false);
  });

  it('refuses signature bytes over the cap and a bookmark tree past the depth limit', () => {
    const big = new Uint8Array(50 * 1024 * 1024 + 1);
    expect(accepts('stamp:signatureAddBytes', [big, 'Signature'])).toBe(false);
    let tree = [{ title: 'leaf', page: 1, children: [] as unknown[] }];
    for (let depth = 1; depth < MAX_BOOKMARK_DEPTH; depth += 1) {
      tree = [{ title: `level ${depth}`, page: 1, children: tree }];
    }
    expect(accepts('ops:bookmarksSet', [DOC, tree])).toBe(true);
    expect(accepts('ops:bookmarksSet', [DOC, [{ title: 'top', page: 1, children: tree }]])).toBe(
      false
    );
  });
});

describe('parseArgs', () => {
  it('names the channel and never what was sent', () => {
    const secretText = 'Privileged: settlement authority is $450,000';
    const attempt = (): unknown[] =>
      parseArgs('comments:update', [DOC, { id: '12-0', text: secretText, also: RAW_PATH }]);
    expect(attempt).toThrow(
      'Legion PDF refused a request it did not understand (comments:update).'
    );
    try {
      attempt();
    } catch (error) {
      const said = `${String(error)} ${JSON.stringify(error, Object.getOwnPropertyNames(error))}`;
      expect(said).not.toContain('settlement');
      expect(said).not.toContain('Startup');
      expect((error as Error).cause).toBeUndefined();
    }
  });
});
