import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { requireOutputFolder } from './output-folder';

let folder = '';
beforeEach(() => (folder = mkdtempSync(join(tmpdir(), 'export-folder-'))));
afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe('the folder an export is about to write into', () => {
  it('passes when it is there, for a file and for a folder of pages', async () => {
    await requireOutputFolder({ format: 'docx', outputPath: join(folder, 'Motion.docx') });
    await requireOutputFolder({ format: 'png', outputPath: folder });
  });

  it.each([
    ['docx', ['gone', 'Motion.docx']],
    ['txt', ['gone', 'deeper', 'Motion.txt']],
    ['png', ['gone']],
  ] as const)('refuses a %s export in one sentence when it has gone', async (format, path) => {
    await expect(
      requireOutputFolder({ format, outputPath: join(folder, ...path) })
    ).rejects.toThrow(
      /could not be found\. It may have been moved or deleted.* Use Change… to choose another folder\./
    );
  });

  it('refuses a file standing where the folder should be', async () => {
    writeFileSync(join(folder, 'notes'), 'x');
    const outputPath = join(folder, 'notes', 'Motion.docx');
    await expect(requireOutputFolder({ format: 'docx', outputPath })).rejects.toThrow(
      /could not be found/
    );
  });
});
