import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BrowserWindow } from 'electron';
import { IPC } from '@shared/ipc';
import type { IpcContext } from './context';

/**
 * F-5, at the handler rather than at the classifier: cancelling the print dialog
 * must come back to the renderer as a plain resolve, because `printActive`'s only
 * error styling is its catch block. A real fault still has to reject, or a
 * printer that is not there would fail silently.
 *
 * `ipcMain` does not exist in this environment, so it is stubbed just far enough
 * to capture the handler the module registers and call it. What is captured is
 * the GUARDED handler (`./guard.ts`): it wants a trusted sender, arguments that
 * fit the schema, a token wherever a path goes, and answers in an envelope.
 */

type Handler = (...args: unknown[]) => Promise<unknown>;
const handlers = new Map<string, Handler>();

vi.mock('electron', () => ({
  app: { getVersion: () => '0.1.0' },
  shell: { openPath: vi.fn(), openExternal: vi.fn(), showItemInFolder: vi.fn() },
  ipcMain: {
    handle: (channel: string, handler: Handler) => handlers.set(channel, handler),
    on: (channel: string, handler: Handler) => handlers.set(channel, handler),
  },
}));

const { registerAppHandlers } = await import('./app');
const { shell } = await import('electron');
const { trustSender } = await import('./guard');
const { tokenAfter, tokenFor, valueOf } = await import('./guard.testkit');
const { pathGrants } = await import('../services/path-grants');

trustSender(() => true);
beforeEach(() => pathGrants.reset());

const DOC_ID = 'doc-1';

/** These tests print a window, not a document: what a document's comments ask is in leave.test.ts. */
const NO_DOCUMENTS = { has: () => false };

type PrintCallback = (success: boolean, failureReason: string) => void;

/** A window whose print dialog ends the way the test says it ends. */
function windowThatPrints(success: boolean, failureReason: string): BrowserWindow {
  const webContents = {
    print: (_options: unknown, callback: PrintCallback) => callback(success, failureReason),
  };
  return { webContents } as unknown as BrowserWindow;
}

function printHandlerFor(window: BrowserWindow | null): Handler {
  handlers.clear();
  registerAppHandlers({ getWindow: () => window, store: NO_DOCUMENTS } as unknown as IpcContext);
  const handler = handlers.get(IPC.app.print);
  if (handler === undefined) throw new Error('app:print was never registered');
  return handler;
}

describe('the print handler', () => {
  // The exact string Electron 43 sends when the attorney backs out. Before the
  // fix this became "COULD NOT PRINT: PRINT JOB CANCELED" in red.
  it('resolves quietly when the attorney cancels the dialog', async () => {
    const handler = printHandlerFor(windowThatPrints(false, 'Print job canceled'));

    await expect(valueOf(handler(null, DOC_ID))).resolves.toBeUndefined();
  });

  it('resolves quietly on the older spelling and on an empty reason', async () => {
    const older = printHandlerFor(windowThatPrints(false, 'cancelled'))(null, DOC_ID);
    await expect(valueOf(older)).resolves.toBeUndefined();
    const empty = printHandlerFor(windowThatPrints(false, ''))(null, DOC_ID);
    await expect(valueOf(empty)).resolves.toBeUndefined();
  });

  it('resolves when the job actually printed', async () => {
    const handler = printHandlerFor(windowThatPrints(true, ''));

    await expect(valueOf(handler(null, DOC_ID))).resolves.toBeUndefined();
  });

  // The whole point of narrowing the cancel case: real faults keep their error.
  it('still rejects a genuine failure, so the footer still says so', async () => {
    const handler = printHandlerFor(windowThatPrints(false, 'Invalid printer settings'));

    await expect(handler(null, DOC_ID)).rejects.toThrow('Invalid printer settings');
  });

  it('does nothing at all when there is no window to print from', async () => {
    const handler = printHandlerFor(null);

    await expect(valueOf(handler(null, DOC_ID))).resolves.toBeUndefined();
  });
});

describe('the open handler', () => {
  let folder = '';

  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'legion-pdf-open-'));
  });
  afterAll(async () => {
    await rm(folder, { recursive: true, force: true });
  });
  beforeEach(() => {
    vi.mocked(shell.openPath).mockClear().mockResolvedValue('');
    vi.mocked(shell.openExternal).mockClear();
    vi.mocked(shell.showItemInFolder).mockClear();
  });

  function handlerFor(channel: string): Handler {
    handlers.clear();
    registerAppHandlers({ getWindow: () => null, store: NO_DOCUMENTS } as unknown as IpcContext);
    const handler = handlers.get(channel);
    if (handler === undefined) throw new Error(`${channel} was never registered`);
    return handler;
  }

  async function seed(name: string): Promise<string> {
    const path = join(folder, name);
    await writeFile(path, 'x');
    return path;
  }

  // The renderer can name any path; the operating system would run a program.
  it('refuses a path the renderer typed and never hands it to the system', async () => {
    const typed = await seed('run-me.sh');
    await expect(handlerFor(IPC.app.openPath)(null, typed)).rejects.toThrow();
    await expect(handlerFor(IPC.app.showInFolder)(null, typed)).rejects.toThrow();
    expect(shell.openPath).not.toHaveBeenCalled();
    expect(shell.showItemInFolder).not.toHaveBeenCalled();
  });

  it('refuses a token that was issued for reading, not for opening', async () => {
    const source = await seed('Brief.pdf');
    const token = tokenFor('source', source, 'source');
    await expect(handlerFor(IPC.app.openPath)(null, token)).rejects.toThrow('was not chosen');
    expect(shell.openPath).not.toHaveBeenCalled();
  });

  it('opens a document the app saved', async () => {
    const report = await seed('Comment summary.pdf');
    const token = tokenFor('written', report, 'open');
    await expect(valueOf(handlerFor(IPC.app.openPath)(null, token))).resolves.toBeUndefined();
    expect(shell.openPath).toHaveBeenCalledWith(report);
  });

  // R5-C1: the write-then-run chain ended here. A file the OS would run gets no
  // open grant at all, so there is no token to send.
  it('never makes an open grant for a type the system would run', async () => {
    for (const name of ['run.bat', 'run.hta', 'run.desktop', 'run.exe', 'run.ps1', 'run.lnk']) {
      expect(tokenAfter('written', join(folder, name), 'open')).toBeNull();
      expect(tokenAfter('shipped', join(folder, `shipped-${name}`), 'open')).toBeNull();
    }
  });

  it('shows a folder in the file manager and never opens it', async () => {
    const token = tokenFor('folder', folder, 'open');
    await expect(valueOf(handlerFor(IPC.app.openPath)(null, token))).resolves.toBeUndefined();
    expect(shell.showItemInFolder).toHaveBeenCalledWith(folder);
    expect(shell.openPath).not.toHaveBeenCalled();
  });

  it('reveals a saved file selected in its folder', async () => {
    const exported = await seed('Depo.tif');
    const token = tokenFor('written', exported, 'open');
    await expect(valueOf(handlerFor(IPC.app.showInFolder)(null, token))).resolves.toBeUndefined();
    expect(shell.showItemInFolder).toHaveBeenCalledWith(exported);
    expect(shell.openPath).not.toHaveBeenCalled();
  });

  // Round 6, "not reached": the path was granted, but what is there NOW decides.
  it('does not show a file that is no longer there', async () => {
    const saved = await seed('Moved away.pdf');
    const token = tokenFor('written', saved, 'open');
    await rm(saved);
    await expect(handlerFor(IPC.app.showInFolder)(null, token)).rejects.toThrow(
      /no longer where it was saved/
    );
    await expect(handlerFor(IPC.app.openPath)(null, token)).rejects.toThrow(
      /no longer where it was saved/
    );
    expect(shell.showItemInFolder).not.toHaveBeenCalled();
    expect(shell.openPath).not.toHaveBeenCalled();
  });

  it('does not open a link put where a saved document was', async () => {
    const saved = await seed('Swapped.pdf');
    const program = await seed('program.sh');
    const token = tokenFor('written', saved, 'open');
    await rm(saved);
    await symlink(program, saved);
    await expect(handlerFor(IPC.app.openPath)(null, token)).rejects.toThrow(
      /only opens documents and pictures/
    );
    expect(shell.openPath).not.toHaveBeenCalled();
  });

  it('shows, and never opens, a folder put where a saved document was', async () => {
    const saved = await seed('Now a folder.pdf');
    const token = tokenFor('written', saved, 'open');
    await rm(saved);
    await mkdir(saved);
    await expect(valueOf(handlerFor(IPC.app.openPath)(null, token))).resolves.toBeUndefined();
    expect(shell.showItemInFolder).toHaveBeenCalledWith(saved);
    expect(shell.openPath).not.toHaveBeenCalled();
  });

  it('shows a chosen folder that is really a link to a folder (a junction)', async () => {
    const junction = join(folder, 'Junction');
    await symlink(folder, junction);
    const token = tokenFor('folder', junction, 'open');
    await expect(valueOf(handlerFor(IPC.app.openPath)(null, token))).resolves.toBeUndefined();
    expect(shell.showItemInFolder).toHaveBeenCalledWith(junction);
    expect(shell.openPath).not.toHaveBeenCalled();
  });

  it('hands an https link to the browser', async () => {
    const link = 'https://legion.law/pdf';
    await expect(valueOf(handlerFor(IPC.app.openExternal)(null, link))).resolves.toBeUndefined();
    expect(shell.openExternal).toHaveBeenCalledTimes(1);
    expect(vi.mocked(shell.openExternal).mock.calls[0]?.[0]).toMatch(/^https:\/\/legion\.law\/pdf/);
  });

  it('lets no other kind of address out', async () => {
    const refused = [
      'http://legion.law/',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'ms-msdt:/id',
      'mailto:someone@example.com',
      'https://courts.ca.gov@elsewhere.example/',
      '/home/someone/run-me.sh',
      'C:\\Windows\\System32\\calc.exe',
    ];
    for (const target of refused) {
      await expect(handlerFor(IPC.app.openExternal)(null, target)).rejects.toThrow();
    }
    expect(shell.openExternal).not.toHaveBeenCalled();
  });
});

// R3 (red team): window.close() from the page skipped the window's 'close'
// event and the unsaved-work question with it. The renderer sends it here.
describe('a close the page asks for', () => {
  it('closes the window the guarded way, never destroying it', () => {
    handlers.clear();
    const window = { close: vi.fn(), destroy: vi.fn() };
    registerAppHandlers({ getWindow: () => window, store: NO_DOCUMENTS } as unknown as IpcContext);
    const handler = handlers.get(IPC.app.closeWindow);
    if (handler === undefined) throw new Error('app:closeWindow was never registered');
    void handler(null);
    expect(window.close).toHaveBeenCalledTimes(1);
    expect(window.destroy).not.toHaveBeenCalled();
  });
});
