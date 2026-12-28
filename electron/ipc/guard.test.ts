import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IPC } from '@shared/ipc';
import { IPC_POLICY } from '@shared/ipc-policy';
import type { InvokeReply } from '@shared/path-grants';
import { NOT_GRANTED_MESSAGE, mapPathArgs } from '@shared/path-grants';

/**
 * The gates every request passes before a handler runs. `ipcMain` does not
 * exist here, so it is stubbed just far enough to capture what `handle` and
 * `listen` register; everything else is the real guard, schemas and ledger.
 */

type Wrapped = (event: unknown, ...args: unknown[]) => Promise<InvokeReply<unknown>>;
const registered = new Map<string, Wrapped>();

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: Wrapped) => registered.set(channel, handler),
    on: (channel: string, handler: Wrapped) => registered.set(channel, handler),
  },
}));

const { handle, listen, trustSender } = await import('./guard');
const { pathGrants } = await import('../services/path-grants');

const DOC = '6f1d2c3a-0000-4000-8000-000000000001';
const UNC = '\\\\evil.example\\share\\Brief.pdf';

function call(channel: string, ...args: unknown[]): Promise<InvokeReply<unknown>> {
  const wrapped = registered.get(channel);
  if (wrapped === undefined) throw new Error(`${channel} was never registered`);
  return wrapped({}, ...args);
}

function tokenFor(use: string, path: string): string {
  const grant = pathGrants.drainOutbox().find((item) => item.use === use && item.path === path);
  if (grant === undefined) throw new Error(`no ${use} grant for ${path}`);
  return grant.token;
}

beforeEach(() => {
  registered.clear();
  pathGrants.reset();
  trustSender(() => true);
});

afterEach(() => {
  pathGrants.reset();
  trustSender(() => false);
});

describe('who may ask', () => {
  it('refuses a request from anything but the app’s own window', async () => {
    const handler = vi.fn(() => []);
    handle(IPC.file.recent, handler);
    trustSender(() => false);

    await expect(call(IPC.file.recent)).rejects.toThrow(/another page/);
    expect(handler).not.toHaveBeenCalled();
  });

  it('drops a fire-and-forget message from another page without a word', () => {
    const listener = vi.fn();
    listen(IPC.app.closeWindow, listener);
    trustSender(() => false);

    void call(IPC.app.closeWindow);

    expect(listener).not.toHaveBeenCalled();
  });
});

describe('what may be asked', () => {
  it('refuses arguments that do not fit the channel, without quoting them', async () => {
    const handler = vi.fn();
    handle(IPC.file.close, handler);

    await expect(call(IPC.file.close, { docId: 'privileged text' })).rejects.toThrow(
      'Legion PDF refused a request it did not understand (file:close).'
    );
    await expect(call(IPC.file.close, DOC, 'one too many')).rejects.toThrow(/did not understand/);
    expect(handler).not.toHaveBeenCalled();
  });
});

describe('paths (R5-C1, R5-H4)', () => {
  it.each(['/etc/passwd', 'C:\\Users\\a\\secret.pdf', UNC, '//evil.example/share/x.pdf'])(
    'never lets the page name a file by its path: %s',
    async (path) => {
      const handler = vi.fn();
      handle(IPC.file.open, handler);

      await expect(call(IPC.file.open, path)).rejects.toThrow();
      expect(handler).not.toHaveBeenCalled();
    }
  );

  it('refuses a token nobody issued, and a token issued for another use', async () => {
    const handler = vi.fn();
    handle(IPC.file.open, handler);
    pathGrants.grantFolder('/out/pages');
    const folderToken = tokenFor('output', '/out/pages');

    await expect(call(IPC.file.open, `pt_${'B'.repeat(32)}`)).rejects.toThrow(NOT_GRANTED_MESSAGE);
    await expect(call(IPC.file.open, folderToken)).rejects.toThrow(NOT_GRANTED_MESSAGE);
    expect(handler).not.toHaveBeenCalled();
  });

  it('hands the handler the real path behind a good token', async () => {
    const handler = vi.fn(() => ({ id: DOC }) as never);
    handle(IPC.file.open, handler);
    pathGrants.grantSource('/matters/Ashford/Brief.pdf');

    await call(IPC.file.open, tokenFor('source', '/matters/Ashford/Brief.pdf'));

    expect(handler).toHaveBeenCalledWith(expect.anything(), '/matters/Ashford/Brief.pdf');
  });

  it('checks every path position the policy declares, on every channel', async () => {
    const withPaths = Object.entries(IPC_POLICY).filter(([, policy]) => policy.paths.length > 0);
    expect(withPaths.length).toBeGreaterThanOrEqual(8);

    for (const [channel, policy] of withPaths) {
      const handler = vi.fn();
      handle(channel as never, handler);
      const unissued = `pt_${'C'.repeat(32)}`;
      // Well-formed, but every token is one main never issued: the ledger refuses.
      let forged = SHAPES[channel] ?? [];
      for (const { at } of policy.paths) forged = mapPathArgs(forged, at, () => unissued);
      await expect(call(channel, ...forged), channel).rejects.toThrow(NOT_GRANTED_MESSAGE);

      // A network path typed at any one position: refused before the handler.
      for (const { at } of policy.paths) {
        const typed = mapPathArgs(forged, at, () => UNC);
        await expect(call(channel, ...typed), `${channel} at ${at}`).rejects.toThrow();
      }
      expect(handler, channel).not.toHaveBeenCalled();
    }
  });

  it('turns a failure from inside the PDF engine into the house sentence', async () => {
    const fault = new TypeError('Contents.push is not a function');
    fault.stack =
      'TypeError: Contents.push is not a function\n' +
      '    at PDFPage.normalize (/app/node_modules/pdf-lib/cjs/api/PDFPage.js:10:5)';
    handle(IPC.ops.bookmarksGet, () => {
      throw fault;
    });

    await expect(call(IPC.ops.bookmarksGet, DOC)).rejects.toThrow(
      /damaged in a way Legion PDF cannot repair/
    );
  });

  it('uses a save-dialog grant up once the write succeeded, and keeps it after a failure', async () => {
    pathGrants.grantSaveFile('/out/Brief.docx');
    const token = tokenFor('output', '/out/Brief.docx');
    const request = [DOC, { format: 'docx', outputPath: token }];
    const run = vi
      .fn()
      .mockRejectedValueOnce(new Error('disk full'))
      .mockResolvedValue({
        format: 'docx',
        files: ['/out/Brief.docx'],
        pagesExported: 1,
        notes: [],
      });
    handle(IPC.export.run, run);

    await expect(call(IPC.export.run, ...request)).rejects.toThrow('disk full');
    await expect(call(IPC.export.run, ...request)).resolves.toBeDefined();
    await expect(call(IPC.export.run, ...request)).rejects.toThrow(NOT_GRANTED_MESSAGE);
    expect(run).toHaveBeenCalledTimes(2);
  });
});

describe('the reply', () => {
  it('carries the grants made while the handler ran, each exactly once', async () => {
    handle(IPC.file.openDialog, () => {
      pathGrants.grantSource('/matters/a.pdf');
      return ['/matters/a.pdf'];
    });

    const first = await call(IPC.file.openDialog);
    const second = await call(IPC.file.openDialog);

    expect(first.value).toEqual(['/matters/a.pdf']);
    expect(first.grants).toEqual([
      { use: 'source', path: '/matters/a.pdf', token: expect.stringMatching(/^pt_/) },
    ]);
    expect(second.grants).toEqual([]);
  });
});

describe('registration', () => {
  it('will not register a channel that has no policy row', () => {
    expect(() => handle('file:saveTo' as never, vi.fn())).toThrow(/no row in shared\/ipc-policy/);
    expect(() => listen('app:evil' as never, vi.fn())).toThrow(/no row in shared\/ipc-policy/);
  });
});

/** A well-formed request for each channel that takes a path, with a placeholder at each position. */
const P = 'placeholder';
const SHAPES: Record<string, unknown[]> = {
  'file:open': [P],
  'file:recentForget': [P],
  'ops:merge': [{ sources: [{ filePath: P }], preserveBookmarks: true }],
  'ops:insertFrom': [DOC, { atPage: 1, sourceFilePath: P }],
  'ocr:bulk': [[P], { outputDir: P, overwrite: false }],
  'ocr:bulkPages': [[P]],
  'export:run': [DOC, { format: 'docx', outputPath: P }],
  'app:openPath': [P],
  'app:showInFolder': [P],
};
