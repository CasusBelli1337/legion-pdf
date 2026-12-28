import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibrariusBridge } from '@shared/bridge';
import type { InvokeReply, WireGrant } from '@shared/path-grants';
import { NOT_GRANTED_MESSAGE } from '@shared/path-grants';

/**
 * The wire the preload produces (R5-C1, R5-H4): a path never leaves the page.
 * Electron is stubbed so the real preload module runs and what it hands to
 * `ipcRenderer.invoke` can be read back.
 */

type Listener = (event: unknown, payload: unknown) => void;

const sent: { channel: string; args: unknown[] }[] = [];
const replies = new Map<string, InvokeReply<unknown>>();
const listeners = new Map<string, Listener>();
let bridge!: LibrariusBridge;

vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (_name: string, exposed: LibrariusBridge) => {
      bridge = exposed;
    },
  },
  ipcRenderer: {
    invoke: async (channel: string, ...args: unknown[]) => {
      sent.push({ channel, args });
      return replies.get(channel) ?? { value: undefined, grants: [] };
    },
    on: (channel: string, listener: Listener) => listeners.set(channel, listener),
    off: vi.fn(),
    send: vi.fn(),
  },
  webUtils: { getPathForFile: (file: File) => `/drops/${file.name}` },
}));

await import('./preload');

const token = (letter: string): string => `pt_${letter.repeat(32)}`;
const grant = (use: WireGrant['use'], path: string, letter: string): WireGrant => ({
  use,
  path,
  token: token(letter),
});

beforeEach(() => {
  sent.length = 0;
  replies.clear();
});

describe('paths on the wire', () => {
  it('refuses a path main never announced, before anything is sent', async () => {
    await expect(bridge.file.open('/etc/passwd')).rejects.toThrow(NOT_GRANTED_MESSAGE);
    await expect(bridge.file.open('\\\\evil.example\\share\\x.pdf')).rejects.toThrow(
      NOT_GRANTED_MESSAGE
    );
    await expect(bridge.app.openPath('/home/a/Startup/x.bat')).rejects.toThrow(NOT_GRANTED_MESSAGE);
    expect(sent).toEqual([]);
  });

  it('sends the token for a path the open dialog returned, never the path', async () => {
    const path = '/matters/Ashford/Brief.pdf';
    replies.set('file:openDialog', { value: [path], grants: [grant('source', path, 'a')] });

    expect(await bridge.file.openDialog()).toEqual([path]);
    await bridge.file.open(path);

    expect(sent.at(-1)).toEqual({ channel: 'file:open', args: [token('a')] });
    expect(JSON.stringify(sent)).not.toContain(path);
  });

  it('keeps the uses apart: a file it may read is not a file it may open or write', async () => {
    const path = '/matters/Ashford/Brief.pdf';
    replies.set('file:openDialog', { value: [path], grants: [grant('source', path, 'a')] });
    await bridge.file.openDialog();

    await expect(bridge.app.openPath(path)).rejects.toThrow(NOT_GRANTED_MESSAGE);
    await expect(bridge.export.run('doc-1', { format: 'txt', outputPath: path })).rejects.toThrow(
      NOT_GRANTED_MESSAGE
    );
  });

  it('swaps every path inside a request: combine sources, bulk OCR inputs and folder', async () => {
    const a = '/in/a.pdf';
    const b = '/in/b.pdf';
    const out = '/out';
    replies.set('file:openDialog', {
      value: [a, b],
      grants: [grant('source', a, 'a'), grant('source', b, 'b')],
    });
    replies.set('file:chooseFolder', { value: out, grants: [grant('output', out, 'c')] });
    await bridge.file.openDialog();
    await bridge.file.chooseFolder();

    await bridge.ops.merge({
      sources: [{ filePath: a }, { docId: 'doc-1' }, { filePath: b }],
      preserveBookmarks: true,
    });
    await bridge.ocr.bulk([a, b], { outputDir: out, overwrite: false });

    expect(sent.at(-2)?.args).toEqual([
      {
        sources: [{ filePath: token('a') }, { docId: 'doc-1' }, { filePath: token('b') }],
        preserveBookmarks: true,
      },
    ]);
    expect(sent.at(-1)?.args).toEqual([
      [token('a'), token('b')],
      { outputDir: token('c'), overwrite: false },
    ]);
  });

  it('learns the grants that arrive with files the OS handed the app', async () => {
    const path = '/matters/Opened by double-click.pdf';
    const seen = vi.fn();
    bridge.app.onOpenFiles(seen);

    listeners.get('app:openFiles')?.(
      {},
      { pushed: { paths: [path], intent: 'open' }, grants: [grant('source', path, 'd')] }
    );
    await bridge.file.open(path);

    expect(seen).toHaveBeenCalledWith({ paths: [path], intent: 'open' });
    expect(sent.at(-1)?.args).toEqual([token('d')]);
  });
});

describe('a dropped file', () => {
  it('is claimed with the hash of its content, which is the proof main checks', async () => {
    const content = '%PDF-1.7 dropped';
    replies.set('file:claimDrops', { value: ['/drops/Exhibit.pdf'], grants: [] });

    await bridge.file.claimDrops([new File([content], 'Exhibit.pdf')]);

    expect(sent.at(-1)).toEqual({
      channel: 'file:claimDrops',
      args: [
        [
          {
            path: '/drops/Exhibit.pdf',
            sha256: createHash('sha256').update(content).digest('hex'),
          },
        ],
      ],
    });
  });
});
