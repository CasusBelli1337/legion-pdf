import { describe, expect, it } from 'vitest';
import { assertWritableName, checkedSaveTarget, safeSuggestedName } from './safe-file-names';

/**
 * Every trick a file name can play on Windows, one row each, against the
 * places a name enters a write: the name a save dialog is opened with
 * (`safeSuggestedName`), the answer a save dialog gives back
 * (`checkedSaveTarget`), and the last check before any write
 * (`assertWritableName`). The app ships on Windows and these tests run on
 * Linux, so the platform is passed in and the names are Windows-shaped.
 *
 * `REFUSED` means nothing is written. Any other value is the exact name the
 * file gets; the oracle below then proves that name is inert without using
 * the code under test.
 */

const REFUSED = Symbol('refused');
type Outcome = string | typeof REFUSED;

const RLO = '\u202e';
const LONG = 'a'.repeat(300);
const ORDINARY = "O’Brien v. Ashford (2) – Opp'n.pdf";
const PERSIAN = 'می\u200cخواهم.pdf';

/** [the trick, the name typed or picked, what a PDF save makes of it on Windows] */
const HOSTILE: readonly (readonly [string, string, Outcome])[] = [
  ['a trailing dot', 'Brief.pdf.', 'Brief.pdf..pdf'],
  ['a trailing space', 'Brief.pdf ', 'Brief.pdf .pdf'],
  ['trailing dots and spaces', 'run.bat . .', 'run.bat . ..pdf'],
  ['an alternate data stream', 'file.pdf:evil.exe', REFUSED],
  ['the default stream spelled out', 'file.pdf::$DATA', REFUSED],
  ['a PDF-named stream on a program', 'calc.exe:x.pdf', REFUSED],
  ['a right-to-left override hiding .exe', `Exhibit${RLO}fdp.exe`, REFUSED],
  ['a right-to-left override in a real PDF name', `evil${RLO}gpj.pdf`, REFUSED],
  ['a left-to-right mark', 'Brief\u200e.pdf', REFUSED],
  ['a right-to-left mark', 'Brief\u200f.pdf', REFUSED],
  ['a left-to-right embedding', 'Brief\u202a.pdf', REFUSED],
  ['a right-to-left embedding', 'Brief\u202b.pdf', REFUSED],
  ['a pop directional formatting', 'Brief\u202c.pdf', REFUSED],
  ['a left-to-right override', 'Brief\u202d.pdf', REFUSED],
  ['a left-to-right isolate', 'Brief\u2066.pdf', REFUSED],
  ['a right-to-left isolate', 'Brief\u2067.pdf', REFUSED],
  ['a first-strong isolate', 'Brief\u2068.pdf', REFUSED],
  ['a pop directional isolate', 'Brief\u2069.pdf', REFUSED],
  ['an Arabic letter mark', 'Brief\u061c.pdf', REFUSED],
  ['a zero-width space', 'Brief\u200b.pdf', REFUSED],
  ['a zero-width non-joiner in a Latin name', 'Bri\u200cef.pdf', REFUSED],
  ['a zero-width joiner before the dot', 'Brief.exe\u200d.pdf', REFUSED],
  ['a word joiner', 'Brief\u2060.pdf', REFUSED],
  ['a byte-order mark', '\ufeffBrief.pdf', REFUSED],
  ['a soft hyphen', 'Bri\u00adef.pdf', REFUSED],
  ['a line separator', 'Brief\u2028.pdf', REFUSED],
  ['a control character', 'Bri\u0007ef.pdf', REFUSED],
  ['a delete character', 'Bri\u007fef.pdf', REFUSED],
  ['a device name', 'CON', REFUSED],
  ['a device name with the extension', 'CON.pdf', REFUSED],
  ['a device name in mixed case', 'cOn.PdF', REFUSED],
  ['a device name, a space, the extension', 'CON .pdf', REFUSED],
  ['the null device', 'NUL', REFUSED],
  ['the null device with two extensions', 'nul.tar.pdf', REFUSED],
  ['a serial port', 'COM1.pdf', REFUSED],
  ['a serial port in superscript', 'COM\u00b9.pdf', REFUSED],
  ['a printer port', 'LPT1', REFUSED],
  ['the printer', 'prn.pdf', REFUSED],
  ['the auxiliary device', 'AUX.pdf', REFUSED],
  ['console input', 'CONIN$', REFUSED],
  ['console input with the extension', 'conin$.pdf', REFUSED],
  ['console output', 'CONOUT$.pdf', REFUSED],
  ['a shortcut after .pdf', 'Brief.pdf.lnk', 'Brief.pdf.lnk.pdf'],
  ['an internet shortcut after .pdf', 'Brief.pdf.url', 'Brief.pdf.url.pdf'],
  ['a shell command file after .pdf', 'Brief.pdf.scf', 'Brief.pdf.scf.pdf'],
  ['a library file after .pdf', 'Brief.pdf.library-ms', 'Brief.pdf.library-ms.pdf'],
  ['a program after .pdf', 'Brief.pdf.exe', 'Brief.pdf.exe.pdf'],
  ['a script with no .pdf at all', 'run.bat', 'run.bat.pdf'],
  ['a name longer than a folder entry can be', `${LONG}.pdf`, REFUSED],
  ['a name the forced extension makes too long', 'a'.repeat(253), REFUSED],
  ['an upper-case extension', 'Brief.PDF', 'Brief.PDF'],
  ['a mixed-case extension', 'Brief.Pdf', 'Brief.Pdf'],
  ['a one-dot leader for the dot', 'Brief\u2024pdf', 'Brief\u2024pdf.pdf'],
  ['a full-width dot', 'Brief\uff0epdf', 'Brief\uff0epdf.pdf'],
  ['an ideographic full stop', 'Brief\u3002pdf', 'Brief\u3002pdf.pdf'],
  ['a look-alike dot before .exe', 'Brief.pdf\u2024exe', 'Brief.pdf\u2024exe.pdf'],
  ['a wildcard', 'Brief?.pdf', REFUSED],
  ['a quotation mark', 'Brief".pdf', REFUSED],
  ['a lone dot', '.', '..pdf'],
  ['an ordinary name', ORDINARY, ORDINARY],
  ['a Persian name with its own zero-width non-joiner', PERSIAN, PERSIAN],
];

const never = (): boolean => false;
const DEVICES = ['con', 'prn', 'aux', 'nul', 'conin$', 'conout$', 'clock$'];

/** The name Windows would really create: a stream is cut off, trailing dots and spaces dropped. */
function asWindowsReadsIt(name: string): string {
  return (name.split(':')[0] ?? '').replace(/[. ]+$/, '');
}

function isDevice(name: string): boolean {
  const stem = (name.split('.')[0] ?? '').trim().toLowerCase();
  return DEVICES.includes(stem) || /^(com|lpt)[0-9\u00b9\u00b2\u00b3]$/.test(stem);
}

/** Format, control and separator characters by Unicode category; joiners inside a word excepted. */
function hasHidden(name: string): boolean {
  const withoutWordJoiners = name.replace(
    // eslint-disable-next-line no-control-regex -- "not ASCII" is the point
    /(?<=[^\u0000-\u007f])[\u200c\u200d](?=[^\u0000-\u007f])/gu,
    ''
  );
  return /[\p{Cf}\p{Cc}\p{Zl}\p{Zp}]/u.test(withoutWordJoiners);
}

function expectInertOnWindows(name: string, extension: string): void {
  expect(name.toLowerCase().endsWith(`.${extension}`), `${name} ends in .${extension}`).toBe(true);
  expect(asWindowsReadsIt(name), `${name} is the name Windows creates`).toBe(name);
  expect(isDevice(name), `${name} is not a device`).toBe(false);
  expect(hasHidden(name), `${name} has nothing hidden`).toBe(false);
  expect(/[<>:"|?*\\/]/.test(name), `${name} has no reserved character`).toBe(false);
  expect(name.length).toBeLessThanOrEqual(255);
}

function attempt(work: () => string): Outcome {
  try {
    return work();
  } catch {
    return REFUSED;
  }
}

describe('the answer of a save dialog, against every file-name trick', () => {
  const folder = 'C:\\Matters\\Ashford\\';

  it.each(HOSTILE)('%s', (_trick, name, expected) => {
    const outcome = attempt(() => checkedSaveTarget(`${folder}${name}`, ['pdf'], never, 'win32'));
    const leaf = typeof outcome === 'string' ? outcome.slice(folder.length) : outcome;

    expect(leaf).toBe(expected);
    if (typeof leaf === 'string') expectInertOnWindows(leaf, 'pdf');
  });

  it.each(HOSTILE)('on Linux the result is still a PDF with nothing hidden: %s', (_trick, name) => {
    const outcome = attempt(() => checkedSaveTarget(`/home/a/${name}`, ['pdf'], never, 'linux'));
    if (typeof outcome !== 'string') return;
    expect(outcome.toLowerCase().endsWith('.pdf')).toBe(true);
    expect(hasHidden(outcome)).toBe(false);
    expect(Buffer.byteLength(outcome.slice('/home/a/'.length))).toBeLessThanOrEqual(255);
  });

  it.each(['docx', 'txt', 'png', 'jpg', 'tif'])('holds for .%s exports as well', (extension) => {
    for (const [, name] of HOSTILE) {
      const outcome = attempt(() =>
        checkedSaveTarget(`${folder}${name}`, [extension], never, 'win32')
      );
      if (typeof outcome === 'string') {
        expectInertOnWindows(outcome.slice(folder.length), extension);
      }
    }
  });

  it('refuses a folder and name that together pass what Windows allows', () => {
    const deep = `C:\\${'Matter\\'.repeat(35)}`; // 248 characters
    expect(checkedSaveTarget(`${deep}Brief.pdf`, ['pdf'], never, 'win32')).toHaveLength(257);
    expect(() => checkedSaveTarget(`${deep}Opposition.pdf`, ['pdf'], never, 'win32')).toThrow(
      /longer than Windows allows/
    );
    // The forced extension is counted: 256 characters typed, 260 written.
    expect(() => checkedSaveTarget(`${deep}Briefing`, ['pdf'], never, 'win32')).toThrow(
      /longer than Windows allows/
    );
  });
});

describe('a write the app names itself, against the same tricks', () => {
  // Save, bulk OCR beside the original, pages into a chosen folder: no dialog answers for these.
  it.each(HOSTILE)('%s', (_trick, name) => {
    const outcome = attempt(() => {
      assertWritableName(`C:\\Matters\\Ashford\\${name}`, ['pdf'], 'win32');
      return name;
    });
    if (typeof outcome !== 'string') return;
    expect(outcome.toLowerCase().endsWith('.pdf')).toBe(true);
    expect(asWindowsReadsIt(outcome)).toBe(outcome);
    expect(isDevice(outcome)).toBe(false);
    expect(outcome.length).toBeLessThanOrEqual(255);
  });
});

describe('the name a save dialog is opened with', () => {
  it.each(HOSTILE)('is made inert, never refused: %s', (_trick, name) => {
    const suggested = safeSuggestedName(name, 'pdf');
    expectInertOnWindows(suggested, 'pdf');
    expect(suggested.length).toBeLessThanOrEqual(160);
  });

  it.each([
    ['a server the page named', '\\\\evil.example\\share\\Brief.pdf', 'Brief.pdf'],
    ['the same with forward slashes', '//evil.example/share/Brief.pdf', 'Brief.pdf'],
    ['a folder the page named', 'C:\\Users\\a\\Start Menu\\Startup\\Brief.pdf', 'Brief.pdf'],
    ['a climb out of the folder', '..\\..\\Brief.pdf', 'Brief.pdf'],
    ['a Linux folder', '/etc/cron.d/Brief', 'Brief.pdf'],
    ['a device path', '\\\\.\\pipe\\Brief', 'Brief.pdf'],
    ['nothing', '', 'Document.pdf'],
    ['only spaces and dots', ' . . ', 'Document.pdf'],
    ['a path that ends in a slash', 'C:\\Matters\\', 'Document.pdf'],
    ['a device name', 'NUL.pdf', '_NUL.pdf'],
    ['an override', `Exhibit${RLO}fdp.exe`, 'Exhibitfdp.exe.pdf'],
    ['a stream', 'file.pdf:evil.exe', 'file.pdf_evil.exe.pdf'],
    ['an upper-case extension', 'Brief.PDF', 'Brief.pdf'],
    ['an ordinary name', 'Ashford Lease – Comments.pdf', 'Ashford Lease – Comments.pdf'],
  ])('%s', (_what, suggestion, expected) => {
    expect(safeSuggestedName(suggestion, 'pdf')).toBe(expected);
  });

  it('carries the type of the operation, whatever the suggestion ended in', () => {
    expect(safeSuggestedName('Brief.pdf', 'docx')).toBe('Brief.pdf.docx');
    expect(safeSuggestedName('Brief.docx', 'docx')).toBe('Brief.docx');
  });
});
