import { describe, expect, it } from 'vitest';
import { windowsFolder, windowsPowerShellPath } from './os-facts';

describe('where Windows is', () => {
  it('uses what Windows states when it is a plain drive folder', () => {
    expect(windowsFolder('C:\\Windows')).toBe('C:\\Windows');
    expect(windowsFolder('D:\\WINNT')).toBe('D:\\WINNT');
  });

  it.each([
    undefined,
    '',
    '.',
    'Windows',
    '..\\evil',
    'C:\\Windows\\..\\evil',
    '\\\\evil\\share',
    'C:/Windows',
  ])('falls back to the standard folder for %s', (stated) => {
    expect(windowsFolder(stated)).toBe('C:\\Windows');
  });

  it('names PowerShell by its full path, so a file called powershell.exe beside a document is never run', () => {
    expect(windowsPowerShellPath('C:\\Windows')).toBe(
      'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
    );
  });
});
