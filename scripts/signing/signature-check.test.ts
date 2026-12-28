import { describe, expect, it } from 'vitest';
import { isShippedBinary, judgeShipped, judgeSignature, readVerify } from './signature-check.mjs';

/** The shape osslsigncode 2.8 prints (trimmed from a real proof of a signed build). */
function verifyOutput(options: { subject?: string; timestamp?: boolean; ok?: boolean } = {}) {
  const subject = options.subject ?? '/C=US/ST=ca/L=San Jose/O=Arthur Rothrock/CN=Arthur Rothrock';
  return [
    'Signature Index: 0  (Primary Signature)',
    "Signer's certificate:",
    '\t------------------',
    '\tSigner #0:',
    `\t\tSubject: ${subject}`,
    '\t\tIssuer : /C=US/O=Microsoft Corporation/CN=Microsoft ID Verified CS AOC CA 04',
    'Countersignatures:',
    '\tTimestamp time: Nov 24 20:32:19 2026 GMT',
    options.timestamp === false ? '' : 'Timestamp Server Signature verification: ok',
    'Signature CRL verification: ok',
    options.ok === false ? 'Signature verification: failed' : 'Signature verification: ok',
    'Number of verified signatures: 1',
    options.ok === false ? 'Failed' : 'Succeeded',
  ].join('\n');
}

describe('reading osslsigncode', () => {
  it('finds the signer, the verdict and the timestamp', () => {
    expect(readVerify(verifyOutput(), true)).toEqual({
      verified: true,
      signer: '/C=US/ST=ca/L=San Jose/O=Arthur Rothrock/CN=Arthur Rothrock',
      timestamped: true,
      timestampTime: 'Nov 24 20:32:19 2026 GMT',
    });
  });

  it('never counts a run that exited with an error as verified', () => {
    expect(readVerify(verifyOutput(), false).verified).toBe(false);
  });

  it('reads an unsigned file as unsigned', () => {
    const report = readVerify('No signature found.\nFailed\n', false);
    expect(report).toMatchObject({ verified: false, signer: '', timestamped: false });
  });
});

describe('the signer check', () => {
  const judge = (said: string, ok = true) =>
    judgeSignature('Legion PDF.exe', readVerify(said, ok), 'Arthur Rothrock', 'sign.log');

  it('passes a valid, timestamped signature from the expected signer', () => {
    expect(judge(verifyOutput())).toBeNull();
  });

  it('stops on an unsigned or broken file, naming it', () => {
    expect(judge(verifyOutput({ ok: false }), false)).toBe(
      'Legion PDF.exe is not signed, or its signature does not check out; see sign.log'
    );
  });

  it('stops on a signature from anybody else', () => {
    expect(judge(verifyOutput({ subject: '/C=US/O=Someone Else/CN=Someone Else' }))).toBe(
      "Legion PDF.exe is signed by '/C=US/O=Someone Else/CN=Someone Else', not by Arthur Rothrock; see sign.log"
    );
  });

  it('stops on a signature with no trusted timestamp', () => {
    expect(judge(verifyOutput({ timestamp: false }))).toMatch(/carries no trusted timestamp/);
  });
});

describe('the gate over everything the installer carries', () => {
  const ours = readVerify(verifyOutput(), true);
  const unsigned = readVerify('No signature found.\nFailed\n', false);
  const microsoft = readVerify(
    verifyOutput({ subject: '/C=US/O=Microsoft Corporation/CN=Microsoft Windows', ok: false }),
    false
  );
  const valid = (signer: string) => ({ status: 'Valid', signer });
  const judge = (files: Parameters<typeof judgeShipped>[0]) =>
    judgeShipped(files, 'Arthur Rothrock', 'sign.log');

  it('passes our programs and a Microsoft library Windows accepts, and lists the latter', () => {
    const verdict = judge([
      { path: 'LegionPDF-0.8.0-Setup.exe', own: ours, windows: null },
      { path: 'app/Legion PDF.exe', own: ours, windows: null },
      { path: 'app/resources/tesseract-win/libtesseract-5.dll', own: ours, windows: null },
      { path: 'app/d3dcompiler_47.dll', own: microsoft, windows: valid('Microsoft Windows') },
    ]);
    expect(verdict).toEqual({
      problems: [],
      ours: 3,
      theirs: [{ path: 'app/d3dcompiler_47.dll', signer: 'Microsoft Windows' }],
    });
  });

  it('fails the build on any unsigned program, naming it', () => {
    const verdict = judge([
      { path: 'app/Legion PDF.exe', own: ours, windows: null },
      {
        path: 'app/resources/elevate.exe',
        own: unsigned,
        windows: { status: 'NotSigned', signer: '' },
      },
    ]);
    expect(verdict.problems).toEqual([
      'app/resources/elevate.exe is not signed, or its signature does not check out; see sign.log (Windows says NotSigned)',
    ]);
  });

  it('fails a program signed by anyone else, even one Windows accepts', () => {
    const someone = readVerify(
      verifyOutput({ subject: '/C=US/O=Someone Else/CN=Someone Else' }),
      true
    );
    const verdict = judge([
      { path: 'app/tesseract.exe', own: someone, windows: valid('Someone Else') },
    ]);
    expect(verdict.problems).toEqual([
      "app/tesseract.exe is signed by '/C=US/O=Someone Else/CN=Someone Else', not by Arthur Rothrock; see sign.log (Windows says Valid)",
    ]);
  });

  it('fails an unsigned library, and one whose maker signature Windows rejects', () => {
    const verdict = judge([
      { path: '$PLUGINSDIR/System.dll', own: unsigned, windows: null },
      {
        path: 'app/libtesseract-5.dll',
        own: unsigned,
        windows: { status: 'UnknownError', signer: 'Universität Mannheim' },
      },
    ]);
    expect(verdict.problems).toHaveLength(2);
    expect(verdict.problems[1]).toMatch(/libtesseract-5\.dll .*Windows says UnknownError/);
  });

  it('treats an empty list as a failure, never as "all signed"', () => {
    expect(judge([]).problems).toEqual([
      'no program or library found to check: the extraction failed',
    ]);
  });

  it.each([
    ['Legion PDF.exe', true],
    ['skia.win32-x64-msvc.node', true],
    ['libstdc++-6.dll', true],
    ['resources.pak', false],
    ['app.asar', false],
  ])('%s is a program or library: %s', (name, expected) => {
    expect(isShippedBinary(name)).toBe(expected);
  });
});
