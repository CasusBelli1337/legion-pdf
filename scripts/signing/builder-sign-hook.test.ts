import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import sign, {
  roleOf,
  safeProgramName,
  signBundled,
  signingServiceFrom,
} from './builder-sign-hook.mjs';

const PRODUCT = 'Legion PDF';

describe('which programs are signed', () => {
  it.each([
    ['C:\\build\\release\\win-unpacked\\Legion PDF.exe', 'app'],
    ['C:\\build\\release\\LegionPDF-0.8.0-Setup.__uninstaller.exe', 'uninstaller'],
    ['C:\\build\\release\\LegionPDF-0.8.0-Setup.exe', 'installer'],
    ['/build/release/LegionPDF-0.8.0-Setup.exe', 'installer'],
    ['C:\\build\\release\\win-unpacked\\resources\\elevate.exe', 'bundled'],
    ['C:\\build\\release\\win-unpacked\\resources\\tesseract-win\\tesseract.exe', 'bundled'],
    ['C:\\build\\release\\win-unpacked\\resources\\tesseract-win\\libstdc++-6.dll', 'bundled'],
    ['C:\\build\\release\\win-unpacked\\ffmpeg.dll', 'bundled'],
  ])('%s → %s', (path, role) => {
    expect(roleOf(path, PRODUCT)).toBe(role);
  });
});

describe('the names the signing service accepts', () => {
  it.each([
    'Legion PDF.exe',
    'LegionPDF-0.8.0-Setup.__uninstaller.exe',
    'libstdc++-6.dll',
    'libgio-2.0-0.dll',
    'skia.win32-x64-msvc.node',
  ])('accepts %s', (name) => {
    expect(safeProgramName(name)).toBe(name);
  });

  it.each(['../x.exe', 'a/b.exe', 'C:\\x.exe', 'x.txt', 'x.dll.txt', '', 'x.exe\n'])(
    'refuses %j',
    (name) => {
      expect(safeProgramName(name)).toBeNull();
    }
  );
});

describe('the hook', () => {
  const folder = mkdtempSync(join(tmpdir(), 'hook-test-'));
  const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  afterEach(() => write.mockClear());

  function program(name: string): string {
    const path = join(folder, name);
    writeFileSync(path, 'MZ unsigned');
    return path;
  }

  it('without a signing service: leaves the file alone and says "not signed"', async () => {
    const path = program('Legion PDF.exe');
    await sign({ path, name: PRODUCT }, null, { env: {} });
    expect(readFileSync(path, 'utf8')).toBe('MZ unsigned');
    expect(String(write.mock.calls[0]?.[0])).toContain(
      'not signed (this build has no signing service): Windows will say "Unknown publisher" for Legion PDF.exe'
    );
  });

  it('replaces the file with the signed copy the service returns', async () => {
    const path = program('LegionPDF-0.8.0-Setup.exe');
    const request = vi.fn(async () => new Response('MZ signed'));
    const env = { LEGION_SIGN_URL: 'http://127.0.0.1:9/', LEGION_SIGN_TOKEN: 't'.repeat(40) };
    await sign({ path, name: PRODUCT }, null, { env, request });
    expect(readFileSync(path, 'utf8')).toBe('MZ signed');
    const [url, init] = request.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:9/sign');
    expect((init.headers as Record<string, string>)['x-file-name']).toBe(
      'LegionPDF-0.8.0-Setup.exe'
    );
  });

  it('stops the build, naming the file, when the service refuses', async () => {
    const path = program('Legion PDF.exe');
    const request = vi.fn(async () => new Response('signing failed; see log', { status: 500 }));
    const env = { LEGION_SIGN_URL: 'http://127.0.0.1:9', LEGION_SIGN_TOKEN: 't'.repeat(40) };
    await expect(sign({ path, name: PRODUCT }, null, { env, request })).rejects.toThrow(
      'Legion PDF.exe was not signed: signing failed; see log'
    );
    expect(readFileSync(path, 'utf8')).toBe('MZ unsigned');
  });

  it('never asks Windows about our own programs: they are always signed', async () => {
    const path = program('Legion PDF.exe');
    const inspect = vi.fn();
    const request = vi.fn(async () => new Response('MZ signed'));
    const env = { LEGION_SIGN_URL: 'http://127.0.0.1:9', LEGION_SIGN_TOKEN: 't'.repeat(40) };
    await sign({ path, name: PRODUCT }, null, { env, request, inspect });
    expect(inspect).not.toHaveBeenCalled();
    const [, init] = request.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>)['x-legion-cache']).toBe('no');
  });

  it('refuses a file name the signing service would not take', async () => {
    const path = program('notes.txt');
    const env = { LEGION_SIGN_URL: 'http://127.0.0.1:9', LEGION_SIGN_TOKEN: 't'.repeat(40) };
    await expect(sign({ path, name: PRODUCT }, null, { env })).rejects.toThrow(
      'notes.txt: not a file name the build signs'
    );
  });

  it('needs both the address and the token', () => {
    expect(signingServiceFrom({ LEGION_SIGN_URL: 'http://x' })).toBeNull();
    expect(signingServiceFrom({ LEGION_SIGN_TOKEN: 'y' })).toBeNull();
  });
});

describe('a third-party file we bundle', () => {
  const folder = mkdtempSync(join(tmpdir(), 'bundled-test-'));
  const service = { url: 'http://127.0.0.1:9', token: 't'.repeat(40) };
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

  function library(name: string): string {
    const path = join(folder, name);
    writeFileSync(path, 'MZ theirs');
    return path;
  }

  it("keeps a maker's signature Windows accepts, untouched (Microsoft's d3dcompiler)", async () => {
    const path = library('d3dcompiler_47.dll');
    const request = vi.fn();
    const inspect = () => ({ status: 'Valid', signer: 'Microsoft Windows' });
    expect(await signBundled(path, service, { request, inspect })).toBe('kept');
    expect(request).not.toHaveBeenCalled();
    expect(readFileSync(path, 'utf8')).toBe('MZ theirs');
  });

  it.each([
    ['unsigned', 'NotSigned', ''],
    ["signed after its certificate expired (Tesseract's)", 'UnknownError', 'Universität Mannheim'],
    ['tampered with', 'HashMismatch', 'Someone'],
  ])('signs one that is %s, as cacheable', async (_what, status, signer) => {
    const path = library('tesseract.exe');
    const request = vi.fn(async () => new Response('MZ signed by us'));
    expect(await signBundled(path, service, { request, inspect: () => ({ status, signer }) })).toBe(
      'signed'
    );
    expect(readFileSync(path, 'utf8')).toBe('MZ signed by us');
    const [, init] = request.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>)['x-legion-cache']).toBe('third-party');
  });

  it('goes through the hook the same way', async () => {
    const path = library('ffmpeg.dll');
    const request = vi.fn(async () => new Response('MZ signed by us'));
    const inspect = vi.fn(() => ({ status: 'NotSigned', signer: '' }));
    const env = { LEGION_SIGN_URL: service.url, LEGION_SIGN_TOKEN: service.token };
    await sign({ path, name: PRODUCT }, null, { env, request, inspect });
    expect(inspect).toHaveBeenCalledWith(path);
    expect(readFileSync(path, 'utf8')).toBe('MZ signed by us');
  });
});
