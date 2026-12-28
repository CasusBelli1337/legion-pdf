import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { noticesPathFor } from './about-files';

describe('the notices file About links to', () => {
  it('is beside the installed program in a packaged build', () => {
    const found = noticesPathFor({
      packaged: true,
      platform: 'win32',
      execPath: '/opt/Legion PDF/Legion PDF.exe',
      appPath: '/opt/Legion PDF/resources/app.asar',
      exists: () => true,
    });
    expect(found).toBe(join('/opt/Legion PDF', 'THIRD-PARTY-NOTICES.txt'));
  });

  it('is in the Resources folder of a Mac app, not beside the program', () => {
    const found = noticesPathFor({
      packaged: true,
      platform: 'darwin',
      execPath: '/Applications/Legion PDF.app/Contents/MacOS/Legion PDF',
      appPath: '',
      exists: () => true,
    });
    expect(found).toBe('/Applications/Legion PDF.app/Contents/Resources/THIRD-PARTY-NOTICES.txt');
  });

  it("is the repo's own copy in a development run – which the repo really has", () => {
    const repo = join(import.meta.dirname, '../..');
    const found = noticesPathFor({
      packaged: false,
      platform: 'win32',
      execPath: '',
      appPath: repo,
      exists: existsSync,
    });
    expect(found).toBe(join(repo, 'THIRD-PARTY-NOTICES.txt'));
  });

  it('is null when the file is missing, so About says so instead of linking nowhere', () => {
    const lookup = {
      packaged: true,
      platform: 'win32',
      execPath: '/x/app.exe',
      appPath: '',
      exists: () => false,
    } as const;
    expect(noticesPathFor(lookup)).toBeNull();
  });
});
