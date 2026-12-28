import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SaveDialogOptions } from 'electron';
import type { DocStore } from './doc-store';

/**
 * The name a save dialog OPENS with. `file:saveAs` and `export:chooseOutput`
 * take a suggested name from the page; before this it went to the dialog as
 * it came, so a taken-over page could open the dialog on `\\server\share`
 * (Windows logs in to that server just to list the folder) or in any folder
 * it liked. Now the dialog only ever gets a bare, inert name.
 */

const shown: SaveDialogOptions[] = [];
let answer: { canceled: boolean; filePath?: string } = { canceled: true };

vi.mock('electron', () => ({
  dialog: {
    showSaveDialog: vi.fn(async (options: SaveDialogOptions) => {
      shown.push(options);
      return answer;
    }),
  },
}));

const { chooseExportOutput, chooseSaveFile, saveAsWithDialog } = await import('./native-dialogs');
const { pathGrants } = await import('./path-grants');

const saveTo = vi.fn(async (_docId: string, filePath: string) => ({ filePath }));
const store = {
  session: () => ({ fileName: 'Ashford Lease.pdf' }),
  saveTo,
} as unknown as DocStore;

beforeEach(() => {
  shown.length = 0;
  answer = { canceled: true };
  saveTo.mockClear();
  pathGrants.reset();
});

const offered = (): string => shown[0]?.defaultPath ?? '';

describe('the name Save As opens with', () => {
  it.each([
    ['\\\\evil.example\\share\\Brief.pdf', 'Brief.pdf'],
    ['//evil.example/share/Brief.pdf', 'Brief.pdf'],
    ['C:\\Users\\a\\Start Menu\\Programs\\Startup\\Brief.pdf', 'Brief.pdf'],
    ['..\\..\\Brief.pdf', 'Brief.pdf'],
    ['\\\\.\\pipe\\Brief', 'Brief.pdf'],
    ['Exhibit\u202efdp.exe', 'Exhibitfdp.exe.pdf'],
    ['NUL', '_NUL.pdf'],
    ['Combined.pdf', 'Combined.pdf'],
  ])('never carries a folder or a trick from the page: %s', async (fromPage, expected) => {
    await saveAsWithDialog(store, null, 'doc-1', fromPage);
    expect(offered()).toBe(expected);
  });

  it('is the document’s own name when the page suggests none', async () => {
    await saveAsWithDialog(store, null, 'doc-1');
    expect(offered()).toBe('Ashford Lease.pdf');
  });
});

describe('the name an export opens with', () => {
  it('is a bare name of the export’s own type', async () => {
    await chooseExportOutput(null, 'docx', '\\\\evil.example\\share\\Brief.docx');
    expect(offered()).toBe('Brief.docx');

    shown.length = 0;
    await chooseExportOutput(null, 'txt', 'Brief.pdf.lnk');
    expect(offered()).toBe('Brief.pdf.lnk.txt');
  });

  it('opens in the folder this kind of export used last, and only this kind', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'exports-'));
    try {
      answer = { canceled: false, filePath: join(folder, 'Motion.docx') };
      await chooseExportOutput(null, 'docx', 'Motion.docx');
      shown.length = 0;
      answer = { canceled: true };
      await chooseExportOutput(null, 'docx', 'Reply.docx');
      await chooseExportOutput(null, 'txt', 'Reply.txt');
      expect(shown.map((options) => options.defaultPath)).toEqual([
        join(folder, 'Reply.docx'),
        'Reply.txt',
      ]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
    // The folder has gone: the dialog opens where the system would.
    shown.length = 0;
    await chooseExportOutput(null, 'docx', 'Reply.docx');
    expect(offered()).toBe('Reply.docx');
  });
});

describe('a save dialog main opens beside the document', () => {
  it('keeps the folder main chose and cleans the name', async () => {
    await chooseSaveFile(null, {
      title: 'Save the comments summary',
      defaultPath: '/home/a/Matters/Ashford\u202efdp – Comments.docx',
      typeName: 'Word document',
      extension: 'docx',
    });
    expect(offered()).toBe('/home/a/Matters/Ashfordfdp – Comments.docx');
  });
});

describe('the answer of Save As', () => {
  it('is refused, and nothing is granted or written, when the name hides a character', async () => {
    answer = { canceled: false, filePath: '/home/a/Exhibit\u202efdp.pdf' };

    await expect(saveAsWithDialog(store, null, 'doc-1')).rejects.toThrow(/hidden character/);

    expect(saveTo).not.toHaveBeenCalled();
    expect(pathGrants.drainOutbox()).toEqual([]);
  });

  it('is granted and written under the forced extension otherwise', async () => {
    answer = { canceled: false, filePath: '/home/a/legion-pdf-test-no-such-file.bat' };

    await saveAsWithDialog(store, null, 'doc-1');

    expect(saveTo).toHaveBeenCalledWith('doc-1', '/home/a/legion-pdf-test-no-such-file.bat.pdf');
  });
});
