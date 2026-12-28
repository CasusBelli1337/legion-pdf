import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The hidden window that lays out a saved web page. `electron` is not
 * available here, so it is stubbed just far enough to see which session the
 * window gets, and to play the part of Chromium: while a page "loads", the
 * requests it would make go through the session's real request filter, and
 * what the filter answered is recorded.
 */

interface Details {
  url: string;
  resourceType: string;
  webContentsId?: number;
}
type Listener = (details: Details, callback: (answer: { cancel: boolean }) => void) => void;
type Request = Omit<Details, 'webContentsId'>;

const chromium = vi.hoisted(() => ({
  listeners: [] as Listener[],
  windows: [] as { webPreferences: Record<string, unknown> }[],
  nextId: 1,
  /** What the page asks for while it loads, by window id; set per test. */
  onLoad: (_id: number, _page: string): Request[] | Promise<Request[]> => [],
  /** What the filter answered: url → cancelled. */
  answers: new Map<string, boolean>(),
}));

const fakeSession = {
  webRequest: { onBeforeRequest: (listener: Listener) => chromium.listeners.push(listener) },
};
const fromPartition = vi.fn((_partition: string, _options?: { cache: boolean }) => fakeSession);

function ask(details: Details): Promise<boolean> {
  const listener = chromium.listeners.at(-1);
  if (listener === undefined) throw new Error('no request filter was installed');
  return new Promise((resolve) => listener(details, (answer) => resolve(answer.cancel)));
}

vi.mock('electron', () => ({
  session: { fromPartition },
  BrowserWindow: class {
    webContents = {
      id: chromium.nextId++,
      printToPDF: () => Promise.resolve(Buffer.from('%PDF-1.7')),
    };
    constructor(options: { webPreferences: Record<string, unknown> }) {
      chromium.windows.push(options);
    }
    async loadFile(page: string): Promise<void> {
      const id = this.webContents.id;
      const main = { url: pathToFileURL(page).href, resourceType: 'mainFrame' };
      for (const request of [main, ...(await chromium.onLoad(id, page))]) {
        chromium.answers.set(request.url, await ask({ ...request, webContentsId: id }));
      }
      if (chromium.answers.get(main.url) === true) throw new Error('ERR_BLOCKED_BY_CLIENT');
    }
    destroy(): void {}
  },
}));

const { printHtmlFile, printImage } = await import('./chromium-print');

let workspace = '';
const fileAt = (...parts: string[]): string => pathToFileURL(join(workspace, ...parts)).href;

beforeAll(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'legion-pdf-chromium-print-'));
  await mkdir(join(workspace, 'matter', 'statement_files'), { recursive: true });
  await mkdir(join(workspace, 'other'));
  await writeFile(join(workspace, 'matter', 'statement.html'), '<p>Perrin Vale</p>');
  await writeFile(join(workspace, 'matter', 'statement_files', 'logo.png'), 'png');
  await writeFile(join(workspace, 'matter', 'other-client-scan.png'), 'png');
  await writeFile(join(workspace, 'matter', 'hard.png'), 'png');
  await writeFile(join(workspace, 'other', 'statement.html'), '<p>Ashford</p>');
  await writeFile(join(workspace, 'other', 'secret.txt'), 'ZQX-ASHFORD-SECRET');
  await writeFile(join(workspace, 'other', 'photo.png'), 'png');
});

afterAll(async () => {
  if (workspace !== '') await rm(workspace, { recursive: true, force: true });
});

beforeEach(() => {
  chromium.answers.clear();
  chromium.onLoad = () => [];
});

describe('the hidden conversion window', () => {
  it('runs in its own in-memory session with a request filter, scripts and plugins off', async () => {
    await printHtmlFile(join(workspace, 'matter', 'statement.html'), 'statement.html');
    const partition = fromPartition.mock.calls.at(-1)?.[0] ?? '';
    expect(partition).not.toMatch(/^persist:/);
    expect(partition.length).toBeGreaterThan(0);
    const preferences = chromium.windows.at(-1)?.webPreferences;
    expect(preferences?.session).toBe(fakeSession);
    expect(preferences?.javascript).toBe(false);
    expect(preferences?.plugins).toBe(false);
  });

  it('loads the page and its companion folder, refuses frames and everything else, and names what it loaded', async () => {
    chromium.onLoad = () => [
      { url: fileAt('matter', 'statement_files', 'logo.png'), resourceType: 'image' },
      { url: fileAt('other', 'photo.png'), resourceType: 'image' },
      { url: 'file:///etc/passwd', resourceType: 'stylesheet' },
      { url: `${fileAt('matter')}/../other/photo.png`, resourceType: 'image' },
      { url: fileAt('other', 'secret.txt'), resourceType: 'subFrame' },
      { url: fileAt('matter', 'statement_files', 'logo.png'), resourceType: 'object' },
      { url: 'https://tracker.example.com/pixel.gif?doc=7', resourceType: 'image' },
    ];

    const printed = await printHtmlFile(join(workspace, 'matter', 'statement.html'), 'statement');

    expect(new TextDecoder().decode(printed.bytes)).toBe('%PDF-1.7');
    expect(chromium.answers.get(fileAt('matter', 'statement.html'))).toBe(false);
    expect(chromium.answers.get(fileAt('matter', 'statement_files', 'logo.png'))).toBe(true);
    expect(chromium.answers.get(fileAt('other', 'photo.png'))).toBe(true);
    expect(chromium.answers.get('file:///etc/passwd')).toBe(true);
    expect(chromium.answers.get(fileAt('other', 'secret.txt'))).toBe(true);
    expect(printed.notes).toEqual([
      '2 linked items elsewhere on this computer were not loaded.',
      '2 framed pages or embedded objects were not loaded.',
      '1 linked item from the internet was not loaded.',
      '1 local file was loaded into this PDF: statement_files/logo.png.',
    ]);
    expect(printed.localFiles).toEqual({ used: ['statement_files/logo.png'], offered: [] });
  });

  // Red team R6-M1: the page sits in Downloads, beside another client's scan.
  it('leaves out the files that only sit beside the page, and names them', async () => {
    chromium.onLoad = () => [
      { url: fileAt('matter', 'statement_files', 'logo.png'), resourceType: 'image' },
      { url: fileAt('matter', 'other-client-scan.png'), resourceType: 'image' },
      { url: fileAt('matter', 'hard.png'), resourceType: 'image' },
    ];

    const printed = await printHtmlFile(join(workspace, 'matter', 'statement.html'), 'statement');

    expect(chromium.answers.get(fileAt('matter', 'other-client-scan.png'))).toBe(true);
    expect(chromium.answers.get(fileAt('matter', 'hard.png'))).toBe(true);
    expect(chromium.answers.get(fileAt('matter', 'statement_files', 'logo.png'))).toBe(false);
    expect(printed.localFiles).toEqual({
      used: ['statement_files/logo.png'],
      offered: ['hard.png', 'other-client-scan.png'],
    });
    expect(printed.notes).toEqual([
      '2 files beside the page were asked for and not loaded: hard.png, other-client-scan.png.',
      '1 local file was loaded into this PDF: statement_files/logo.png.',
    ]);
  });

  it('loads the files the attorney included by name, those only, and lists them as used', async () => {
    chromium.onLoad = () => [
      { url: fileAt('matter', 'other-client-scan.png'), resourceType: 'image' },
      { url: fileAt('matter', 'hard.png'), resourceType: 'image' },
      { url: fileAt('other', 'photo.png'), resourceType: 'image' },
      { url: fileAt('matter', 'hard.png'), resourceType: 'subFrame' },
    ];

    const printed = await printHtmlFile(join(workspace, 'matter', 'statement.html'), 'statement', [
      'hard.png',
      'photo.png',
      '../other/photo.png',
    ]);

    expect(chromium.answers.get(fileAt('matter', 'other-client-scan.png'))).toBe(true);
    expect(chromium.answers.get(fileAt('other', 'photo.png'))).toBe(true);
    expect(printed.localFiles).toEqual({ used: ['hard.png'], offered: ['other-client-scan.png'] });
    expect(printed.notes).toEqual([
      '1 file beside the page was asked for and not loaded: other-client-scan.png.',
      '1 linked item elsewhere on this computer was not loaded.',
      '1 framed page or embedded object was not loaded.',
      '1 local file was loaded into this PDF: hard.png.',
    ]);
  });

  it('loads a picture from the companion folder and puts its name on the receipt', async () => {
    chromium.onLoad = () => [
      { url: fileAt('matter', 'statement_files', 'logo.png'), resourceType: 'image' },
    ];

    const printed = await printHtmlFile(join(workspace, 'matter', 'statement.html'), 'statement');

    expect(chromium.answers.get(fileAt('matter', 'statement_files', 'logo.png'))).toBe(false);
    expect(printed.notes).toEqual([
      '1 local file was loaded into this PDF: statement_files/logo.png.',
    ]);
  });

  // One session serves every hidden window. Both pages ask for other/photo.png
  // while both windows are open: to the page in `other` it is a file beside the
  // page (named, not loaded); to the page in `matter` it is somewhere else.
  it('holds two pages printing at once each to its own folder', async () => {
    let otherStarted = (): void => undefined;
    const otherLoading = new Promise<void>((resolve) => {
      otherStarted = resolve;
    });
    chromium.onLoad = async (_id, page) => {
      if (page.startsWith(join(workspace, 'other'))) otherStarted();
      else await otherLoading;
      return [{ url: fileAt('other', 'photo.png'), resourceType: 'image' }];
    };

    const [matter, other] = await Promise.all([
      printHtmlFile(join(workspace, 'matter', 'statement.html'), 'matter'),
      printHtmlFile(join(workspace, 'other', 'statement.html'), 'other'),
    ]);

    expect(matter.notes).toEqual(['1 linked item elsewhere on this computer was not loaded.']);
    expect(other.localFiles).toEqual({ used: [], offered: ['photo.png'] });
  });

  it('refuses a request from a window that is not printing anything', async () => {
    await printHtmlFile(join(workspace, 'matter', 'statement.html'), 'statement');

    expect(await ask({ url: fileAt('matter', 'statement.html'), resourceType: 'image' })).toBe(
      true
    );
    expect(
      await ask({
        url: fileAt('matter', 'statement.html'),
        resourceType: 'image',
        webContentsId: 999,
      })
    ).toBe(true);
  });

  it('prints a picture from data written into its own page', async () => {
    chromium.onLoad = () => [{ url: 'data:image/gif;base64,R0lGODlh', resourceType: 'image' }];

    const printed = await printImage(new Uint8Array([71, 73, 70]), 'image/gif', 'scan.gif');

    expect(chromium.answers.get('data:image/gif;base64,R0lGODlh')).toBe(false);
    expect(printed.notes).toEqual([]);
  });
});
