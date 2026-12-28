import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { missingEssentials, readWindowsVerdicts, shippedBinaries } from './check-shipped.mjs';

const SHA = 'a'.repeat(64);

describe("reading the build VM's verdicts", () => {
  it('keys each verdict by SHA-256 and skips anything else', () => {
    const tsv = [
      `${SHA}\tValid\tMicrosoft Windows\tC:\\b\\win-unpacked\\d3dcompiler_47.dll`,
      `${'B'.repeat(64)}\tNotSigned\t\tC:\\b\\win-unpacked\\ffmpeg.dll`,
      'Get-AuthenticodeSignature : some noise',
      '',
    ].join('\r\n');
    const verdicts = readWindowsVerdicts(tsv);
    expect(verdicts.size).toBe(2);
    expect(verdicts.get(SHA)).toEqual({ status: 'Valid', signer: 'Microsoft Windows' });
    expect(verdicts.get('b'.repeat(64))).toEqual({ status: 'NotSigned', signer: '' });
  });
});

describe('finding what the installer carries', () => {
  it('lists every program and library, however deep', () => {
    const root = mkdtempSync(join(tmpdir(), 'shipped-test-'));
    mkdirSync(join(root, 'app', 'resources', 'tesseract-win'), { recursive: true });
    mkdirSync(join(root, '$PLUGINSDIR'));
    for (const file of [
      'app/Legion PDF.exe',
      'app/resources.pak',
      'app/resources/tesseract-win/libtesseract-5.dll',
      '$PLUGINSDIR/System.dll',
      '$PLUGINSDIR/app-64.7z',
    ])
      writeFileSync(join(root, file), 'x');
    expect(shippedBinaries(root).map((path) => path.slice(root.length + 1))).toEqual([
      '$PLUGINSDIR/System.dll',
      'app/Legion PDF.exe',
      'app/resources/tesseract-win/libtesseract-5.dll',
    ]);
  });

  it('names the app or uninstaller when either is missing', () => {
    expect(missingEssentials(['/x/app/Legion PDF.exe'], 'Legion PDF')).toEqual([
      'Uninstall Legion PDF.exe',
    ]);
    expect(
      missingEssentials(['/x/app/Legion PDF.exe', '/x/$R0/Uninstall Legion PDF.exe'], 'Legion PDF')
    ).toEqual([]);
  });
});
