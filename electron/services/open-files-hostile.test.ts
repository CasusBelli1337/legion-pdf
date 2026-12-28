/**
 * A command line somebody else wrote: a crafted file name, a link that starts
 * the app, a second launch. Whatever it says, only documents come out of it,
 * and a file name is never read as a switch.
 */

import { posix, win32 } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isLaunchablePath, launchIntentFromArgv } from './open-files';

const EXE = 'C:\\Users\\counsel\\AppData\\Local\\Programs\\Legion PDF\\Legion PDF.exe';
const CWD = 'C:\\Users\\counsel\\Downloads';

const SWITCH_NAMED_FILES = [
  '--inspect=0.0.0.0:9229.pdf',
  '--inspect-brk.pdf',
  '--remote-debugging-port=9222.pdf',
  '--no-sandbox.pdf',
  '--user-data-dir=C:\\Users\\Public\\x.pdf',
  '--gpu-launcher=calc.exe.pdf',
  '-x.pdf',
];

describe('a file whose name looks like a switch', () => {
  it.each(SWITCH_NAMED_FILES)('%s is dropped when nothing marks where files begin', (name) => {
    expect(launchIntentFromArgv([EXE, name], CWD, win32).paths).toEqual([]);
  });

  it.each(SWITCH_NAMED_FILES)('%s after "--" is a document in the working folder', (name) => {
    expect(launchIntentFromArgv([EXE, '--', name], CWD, win32)).toEqual({
      intent: 'open',
      paths: [win32.resolve(CWD, name)],
    });
  });

  it('reads --combine only before "--": after it, it is a file name like any other', () => {
    const asVerb = launchIntentFromArgv([EXE, '--combine', '--', 'C:\\a\\part-a.pdf'], CWD, win32);
    expect(asVerb).toEqual({ intent: 'combine', paths: ['C:\\a\\part-a.pdf'] });

    const asName = launchIntentFromArgv([EXE, '--', '--combine', 'C:\\a\\part-a.pdf'], CWD, win32);
    expect(asName).toEqual({ intent: 'open', paths: ['C:\\a\\part-a.pdf'] });
  });

  it('keeps the switches Chromium adds ahead of "--" on a second launch out of the list', () => {
    const argv = [
      EXE,
      '--allow-file-access-from-files',
      '--original-process-start-time=13380000000000000',
      '--',
      'C:\\Matters\\Ashford\\deposition.pdf',
    ];
    expect(launchIntentFromArgv(argv, CWD, win32).paths).toEqual([
      'C:\\Matters\\Ashford\\deposition.pdf',
    ]);
  });
});

describe('arguments that are not documents on a disk', () => {
  it.each([
    'https://example.com/served.pdf',
    'http://example.com/served.pdf',
    'file:///C:/Matters/served.pdf',
    'file://attacker.example/share/served.pdf',
    'ms-msdt:/id PCWDiagnostic /x.pdf',
    'javascript:alert(1)//.pdf',
    'legionpdf://open/x.pdf',
    '\\\\.\\pipe\\x.pdf',
    '\\\\.\\PhysicalDrive0\\x.pdf',
    '\\\\?\\GLOBALROOT\\Device\\x.pdf',
    '\\\\?\\UNC\\attacker.example\\share\\x.pdf',
    '\\\\?\\Volume{4c1b02c1-d990-11dc-99ae-806e6f6e6963}\\x.pdf',
    '//./pipe/x.pdf',
    '//?/GLOBALROOT/x.pdf',
    'C:\\Matters\\CON.pdf',
    'C:\\Matters\\nul.txt',
    'COM1.pdf',
    'C:\\Matters\\CON .pdf',
    'C:\\Matters\\CONIN$.pdf',
    'C:\\Matters\\COM\u00b9.pdf',
    'C:\\Users\\counsel\\notes.txt:hidden.pdf',
    'C:\\Matters\\brief.pdf::$DATA',
    '\\\\fileserver\\Matters\\notes.txt:hidden.pdf',
    '\\\\?\\C:\\Matters\\notes.txt:hidden.pdf',
    'C:\\Matters\\brief.pdf\u0000.exe',
    'C:\\Matters\\brief.pdf\u0000',
  ])('%s is refused, before and after "--"', (argument) => {
    expect(isLaunchablePath(argument)).toBe(false);
    expect(launchIntentFromArgv([EXE, argument], CWD, win32).paths).toEqual([]);
    expect(launchIntentFromArgv([EXE, '--', argument], CWD, win32).paths).toEqual([]);
    expect(
      launchIntentFromArgv(['/opt/legion-pdf', '--', argument], '/home/a', posix).paths
    ).toEqual([]);
  });

  it.each([
    'C:\\Matters\\Ashford\\deposition.pdf',
    'Z:\\Clients\\Ashford v. Northgate\\Opposition (final).docx',
    '\\\\fileserver\\Matters\\Ashford\\Exhibit 4.pdf',
    '\\\\10.0.0.12\\scans\\2026-12-14 scan.tif',
    '\\\\?\\C:\\Matters\\a very long folder\\deposition.pdf',
    'C:\\Matters\\console.pdf',
    'C:\\Matters\\O’Brien & Sons – “final”.pdf',
  ])('%s, picked by the attorney, still opens', (argument) => {
    expect(launchIntentFromArgv([EXE, '--', argument], CWD, win32).paths).toEqual([argument]);
    expect(launchIntentFromArgv([EXE, argument], CWD, win32).paths).toEqual([argument]);
  });

  it('a colon in a Linux file name is an ordinary character', () => {
    const path = '/home/a/Ashford: Exhibit 2.pdf';
    expect(launchIntentFromArgv(['/opt/legion-pdf', '--', path], '/', posix).paths).toEqual([path]);
  });

  it('a mapped network folder on Linux or a Mac opens too', () => {
    const path = '/mnt/matters/Ashford/Exhibit 4.pdf';
    expect(launchIntentFromArgv(['/opt/legion-pdf', '--', path], '/', posix).paths).toEqual([path]);
  });
});
