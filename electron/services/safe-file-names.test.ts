import { describe, expect, it } from 'vitest';
import {
  assertWritableName,
  checkedSaveTarget,
  isDevicePath,
  isNetworkPath,
  networkShareOf,
} from './safe-file-names';

const PDF = ['pdf'];
const never = (): boolean => false;

describe('what this app will write (R5-C1)', () => {
  it.each([
    'C:\\Users\\a\\Startup\\x.bat',
    'C:\\out\\run.cmd',
    'C:\\out\\page.hta',
    'C:\\out\\tool.exe',
    'C:\\out\\macro.vbs',
    'C:\\out\\a.ps1',
    'C:\\out\\link.lnk',
    'C:\\out\\go.url',
    'C:\\out\\x.JS',
  ])('never a type the OS runs, even with no allow list: %s', (path) => {
    expect(() => assertWritableName(path, null, 'win32')).toThrow(/does not save files ending/);
  });

  it('refuses a launcher on Linux and a script on a Mac too', () => {
    expect(() =>
      assertWritableName('/home/a/.config/autostart/x.desktop', null, 'linux')
    ).toThrow();
    expect(() => assertWritableName('/Users/a/x.command', null, 'darwin')).toThrow();
  });

  it('holds an operation to its own types', () => {
    expect(() => assertWritableName('C:\\out\\notes.txt', PDF, 'win32')).toThrow(
      /Only a \.pdf file can be saved here/
    );
    expect(() => assertWritableName('C:\\out\\Brief.PDF', PDF, 'win32')).not.toThrow();
  });

  it.each([
    ['C:\\out\\report.pdf:run.bat', 'an alternate data stream'],
    ['C:\\out\\report.pdf.', 'a trailing dot Windows would drop'],
    ['C:\\out\\report.pdf ', 'a trailing space Windows would drop'],
    ['C:\\out\\CON.pdf', 'a device name'],
    ['C:\\out\\lpt1.pdf', 'a device name'],
    ['C:\\out\\a\u0000b.pdf', 'a control character'],
    ['\\\\.\\pipe\\x.pdf', 'a device path'],
  ])('refuses %s (%s)', (path) => {
    expect(() => assertWritableName(path, PDF, 'win32')).toThrow();
  });

  it('leaves an ordinary name with punctuation alone', () => {
    expect(() =>
      assertWritableName("C:\\Matters\\O’Brien v. Ashford (2) – Opp'n.pdf", PDF, 'win32')
    ).not.toThrow();
    // A colon is an ordinary character in a Linux file name.
    expect(() => assertWritableName('/home/a/Ashford: Exhibit 2.pdf', PDF, 'linux')).not.toThrow();
  });
});

describe('the answer of a save dialog', () => {
  it('keeps a name that already has the right extension', () => {
    expect(checkedSaveTarget('C:\\out\\Brief.pdf', PDF, never, 'win32')).toBe('C:\\out\\Brief.pdf');
  });

  it('forces the extension on, so "run.bat" becomes a PDF and never a script', () => {
    expect(checkedSaveTarget('C:\\out\\run.bat', PDF, never, 'win32')).toBe('C:\\out\\run.bat.pdf');
    expect(checkedSaveTarget('/home/a/notes', ['docx'], never, 'linux')).toBe('/home/a/notes.docx');
  });

  it('will not replace a file the attorney was never asked about', () => {
    const exists = (path: string): boolean => path === '/home/a/notes.pdf';
    expect(() => checkedSaveTarget('/home/a/notes', PDF, exists, 'linux')).toThrow(
      /already in that folder/
    );
    // The same file picked by its real name was confirmed by the dialog itself.
    expect(checkedSaveTarget('/home/a/notes.pdf', PDF, exists, 'linux')).toBe('/home/a/notes.pdf');
  });
});

describe('network and device paths', () => {
  it('tells a share from a device from a drive', () => {
    expect(isNetworkPath('\\\\fileserver\\matters\\a.pdf')).toBe(true);
    expect(isNetworkPath('//fileserver/matters/a.pdf')).toBe(true);
    expect(isNetworkPath('Z:\\matters\\a.pdf')).toBe(false);
    expect(isNetworkPath('\\\\?\\C:\\long\\a.pdf')).toBe(false);
    expect(isDevicePath('\\\\.\\pipe\\x')).toBe(true);
    expect(isDevicePath('\\\\?\\Volume{1}\\x.pdf')).toBe(true);
    expect(isDevicePath('//./pipe/x')).toBe(true);
    expect(isDevicePath('\\\\?\\C:\\long\\a.pdf')).toBe(false);
    expect(isDevicePath('\\\\fileserver\\matters\\a.pdf')).toBe(false);
  });

  it('names a share the same way however it is spelled', () => {
    expect(networkShareOf('\\\\FileServer\\Matters\\Ashford\\a.pdf')).toBe(
      '\\\\fileserver\\matters'
    );
    expect(networkShareOf('//fileserver/matters/b.pdf')).toBe('\\\\fileserver\\matters');
  });
});
