import { describe, expect, it } from 'vitest';
import { assertShowable, shellActionFor } from './shell-targets';
import type { TargetFacts } from './shell-targets';

/**
 * What the shell is asked to do with a granted path, decided from the path's
 * shape and from what `lstat` says is there now. Windows shapes are tested
 * with the platform passed in; the facts are plain objects, so a junction or a
 * shortcut can be modelled without a Windows disk.
 */

const FILE: TargetFacts = { file: true, folder: false, link: false };
const FOLDER: TargetFacts = { file: false, folder: true, link: false };
/** A symbolic link to a file. */
const LINK: TargetFacts = { file: true, folder: false, link: true };
/** A junction, or a link to a folder: `lstat` reports a link, `stat` a folder. */
const JUNCTION: TargetFacts = { file: false, folder: true, link: true };
/** A link that leads nowhere. */
const DANGLING: TargetFacts = { file: false, folder: false, link: true };
const PIPE: TargetFacts = { file: false, folder: false, link: false };

describe('opening a granted path', () => {
  it.each([
    ['a PDF the app saved', 'C:\\Matters\\Ashford\\Brief.pdf', FILE, 'open'],
    ['a picture it exported', 'C:\\Matters\\Ashford\\Page 1.PNG', FILE, 'open'],
    [
      'a Word export on a share the attorney chose',
      '\\\\fileserver\\matters\\Brief.docx',
      FILE,
      'open',
    ],
    ['a folder the attorney chose', 'C:\\Matters\\Ashford', FOLDER, 'show'],
    ['a folder on a share', '\\\\fileserver\\matters\\Out', FOLDER, 'show'],
    ['a folder named like a PDF', 'C:\\Matters\\Exhibits.pdf', FOLDER, 'show'],
    ['a folder named like a shortcut', 'C:\\Matters\\Out.lnk', FOLDER, 'show'],
    ['a drive', 'D:\\', FOLDER, 'show'],
    ['a chosen folder that is a junction', 'C:\\Users\\a\\My Documents', JUNCTION, 'show'],
  ] as const)('%s', (_what, target, found, action) => {
    expect(shellActionFor(target, found, 'win32')).toBe(action);
  });

  it.each([
    ['a file that is gone', 'C:\\Matters\\Brief.pdf', null],
    ['a link where the PDF was', 'C:\\Matters\\Brief.pdf', LINK],
    ['a link that leads nowhere', 'C:\\Matters\\Brief.pdf', DANGLING],
    ['a pipe where the PDF was', 'C:\\Matters\\Brief.pdf', PIPE],
    ['a shortcut', 'C:\\Matters\\Brief.pdf.lnk', FILE],
    ['an internet shortcut', 'C:\\Matters\\Brief.pdf.url', FILE],
    ['a program', 'C:\\Matters\\Brief.pdf.exe', FILE],
    ['a script', 'C:\\Matters\\run.bat', FILE],
    ['a file with no type', 'C:\\Matters\\Brief', FILE],
    ['a stream on a program', 'C:\\Matters\\calc.exe:Brief.pdf', FILE],
    ['the default stream spelled out', 'C:\\Matters\\Brief.pdf::$DATA', FILE],
    ['a trailing dot Windows would drop', 'C:\\Matters\\run.bat.pdf.', FILE],
    ['a trailing space Windows would drop', 'C:\\Matters\\Brief.pdf ', FILE],
    ['a device name', 'C:\\Matters\\NUL.pdf', FILE],
    ['a device name with a space', 'C:\\Matters\\CON .pdf', FILE],
    ['console input', 'C:\\Matters\\CONIN$.pdf', FILE],
    ['a pipe by its device path', '\\\\.\\pipe\\Brief.pdf', FILE],
    ['a share through the device namespace', '\\\\?\\UNC\\evil.example\\s\\Brief.pdf', FILE],
    ['a folder that is a device path', '\\\\?\\GLOBALROOT\\Device', FOLDER],
  ] as const)('refuses %s', (_what, target, found) => {
    expect(() => shellActionFor(target, found, 'win32')).toThrow();
  });

  it('reads a name the way its own platform does', () => {
    // A colon is an ordinary character in a Linux file name.
    expect(shellActionFor('/home/a/Ashford: Exhibit 2.pdf', FILE, 'linux')).toBe('open');
    expect(() => shellActionFor('/home/a/run.desktop', FILE, 'linux')).toThrow();
    expect(() => shellActionFor('/home/a/Brief.pdf', LINK, 'linux')).toThrow();
  });
});

describe('showing a granted path in its folder', () => {
  it.each([
    ['a saved PDF', 'C:\\Matters\\Brief.pdf', FILE],
    ['a chosen folder', 'C:\\Matters\\Out', FOLDER],
    ['a file on a share the attorney chose', '\\\\fileserver\\matters\\Brief.pdf', FILE],
    // Selecting a link runs nothing; it is only never opened.
    ['a link', 'C:\\Matters\\Brief.pdf', LINK],
  ] as const)('shows %s', (_what, target, found) => {
    expect(() => assertShowable(target, found, 'win32')).not.toThrow();
  });

  it.each([
    ['a file that is gone', 'C:\\Matters\\Brief.pdf', null],
    ['a stream', 'C:\\Matters\\Brief.pdf:evil.exe', FILE],
    ['a device name', 'C:\\Matters\\LPT1.pdf', FILE],
    ['a trailing dot', 'C:\\Matters\\Brief.pdf.', FILE],
    ['a device path', '\\\\.\\pipe\\x', FILE],
  ] as const)('refuses %s', (_what, target, found) => {
    expect(() => assertShowable(target, found, 'win32')).toThrow();
  });

  it('says plainly when the file has gone', () => {
    expect(() => assertShowable('/home/a/Brief.pdf', null, 'linux')).toThrow(
      /no longer where it was saved/
    );
  });
});
