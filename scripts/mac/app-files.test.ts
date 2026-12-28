import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fuseWires, programProblems } from './check-app.mjs';
import { looksLikeMachO, readMachO } from './macho.mjs';
import { ARM64, X64, fakeProgram } from './macho.testkit';
import { mergeApps } from './merge-app.mjs';
import { bundleProblems, readLock } from './tesseract-bundle.mjs';
import { makeUniversal } from './universal.mjs';

const both = (facts = {}) =>
  makeUniversal([fakeProgram({ ...facts, cpu: X64 }), fakeProgram({ ...facts, cpu: ARM64 })]);

describe('reading a Mac program', () => {
  it('reads both processors, the libraries, the oldest macOS and the signature', () => {
    const slices = readMachO(
      both({
        loads: ['@rpath/libexample.1.dylib'],
        signature: { runtime: true, team: 'TEAM123456', certified: true, entitlements: ['a.b'] },
      })
    );
    expect(slices.map((slice) => slice.arch)).toEqual(['x86_64', 'arm64']);
    for (const slice of slices) {
      expect(slice).toMatchObject({
        type: 'program',
        loads: ['@rpath/libexample.1.dylib'],
        minimumMacos: '12.0',
        signature: { runtime: true, adhoc: false, team: 'TEAM123456', certified: true },
      });
      expect(slice.signature?.entitlements).toEqual(['a.b']);
    }
  });

  it('does not take a Java class or a text for one', () => {
    expect(looksLikeMachO(Buffer.from([0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 0x34]))).toBe(false);
    expect(() => readMachO(Buffer.from('#!/bin/sh\necho'))).toThrow('not a Mac program');
  });

  it('will not join two programs for the same processor', () => {
    expect(() => makeUniversal([fakeProgram(), fakeProgram()])).toThrow('same processor');
  });
});

function app(files: Record<string, Buffer | string>): string {
  const root = join(mkdtempSync(join(tmpdir(), 'legion-merge-')), 'X.app');
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}
const half = (cpu: number, extra: Record<string, Buffer | string> = {}) => {
  const root = app({
    'Contents/MacOS/X': fakeProgram({ cpu }),
    'Contents/a.txt': 'same',
    ...extra,
  });
  chmodSync(join(root, 'Contents/MacOS/X'), 0o755);
  symlinkSync('a.txt', join(root, 'Contents/link'));
  return root;
};
const out = () => join(mkdtempSync(join(tmpdir(), 'legion-merged-')), 'X.app');

describe('merging the two halves into one app', () => {
  it('joins the programs, keeps links and execute bits, and takes both V8 pictures', () => {
    const target = out();
    const counts = mergeApps(
      half(X64, { 'F/v8_context_snapshot.x86_64.bin': 'x' }),
      half(ARM64, { 'F/v8_context_snapshot.arm64.bin': 'a' }),
      target
    );
    expect(counts).toEqual({ joined: 1, same: 1, link: 1 });
    expect(readMachO(readFileSync(join(target, 'Contents/MacOS/X')))).toHaveLength(2);
    expect(statSync(join(target, 'Contents/MacOS/X')).mode & 0o111).toBe(0o111);
    expect(readlinkSync(join(target, 'Contents/link'))).toBe('a.txt');
    expect(existsSync(join(target, 'F/v8_context_snapshot.arm64.bin'))).toBe(true);
  });

  it('stops on a text that differs, a file only one half has, and two equal halves', () => {
    expect(() =>
      mergeApps(half(X64, { 'b.txt': '1' }), half(ARM64, { 'b.txt': '2' }), out())
    ).toThrow('b.txt is not the same');
    expect(() => mergeApps(half(X64, { 'c.txt': '1' }), half(ARM64), out())).toThrow('c.txt');
    expect(() => mergeApps(half(X64), half(X64), out())).toThrow('same processor');
  });
});

describe('the text-recognition bundle', () => {
  it('names what is missing, what needs a newer macOS, and what runs on one kind of Mac', () => {
    const present = new Set(['libok.dylib']);
    const slices = (facts: object) => readMachO(both(facts));
    expect(
      bundleProblems(
        'x',
        slices({ loads: ['@rpath/libok.dylib', '/usr/lib/libSystem.B.dylib'] }),
        present
      )
    ).toEqual([]);
    expect(bundleProblems('x', slices({ loads: ['@rpath/libgone.dylib'] }), present)[0]).toContain(
      'libgone.dylib, which is not in the bundle'
    );
    expect(bundleProblems('x', slices({ minimum: 14 }), present)[0]).toContain('needs macOS 14.0');
    expect(bundleProblems('x', readMachO(fakeProgram()), present)).toEqual([
      'x does not run on x86_64',
    ]);
  });

  it('pins every download by hash, for both kinds of Mac', () => {
    const { packages, models } = readLock();
    expect(packages.length).toBeGreaterThan(20);
    for (const pkg of packages) {
      for (const arch of ['x86_64', 'arm64']) expect(pkg[arch].sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    for (const model of models.files) expect(model.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('the gate on the finished app', () => {
  const JIT = 'com.apple.security.cs.allow-jit';
  const LOOSE = 'com.apple.security.cs.disable-library-validation';
  const release = { tier: 'developer-id', team: 'TEAM123456' };
  const signed = { runtime: true, team: 'TEAM123456', certified: true };
  const problems = (path: string, signature: object | undefined, expected: object = release) =>
    programProblems({ path, runs: true }, readMachO(both({ signature })), expected);
  const HELPER =
    'Contents/Frameworks/Legion PDF Helper (GPU).app/Contents/MacOS/Legion PDF Helper (GPU)';

  it('passes a helper signed as a release must be', () => {
    expect(problems(HELPER, { ...signed, entitlements: [JIT] })).toEqual([]);
  });

  it.each([
    ['not signed', undefined, 'is not signed'],
    ['signed by nobody', { runtime: true, adhoc: true, entitlements: [JIT] }, 'no Developer ID'],
    ['signed by another team', { ...signed, team: 'OTHER', entitlements: [JIT] }, 'team OTHER'],
    ['without the hardened runtime', { ...signed, runtime: false, entitlements: [JIT] }, 'lacks'],
    // The two that rcodesign's defaults leave wrong: Apple refuses one, the other crashes.
    ['a helper that may not compile', signed, `not [${JIT}]`],
    [
      'a release with the test build’s permission',
      { ...signed, entitlements: [JIT, LOOSE] },
      LOOSE,
    ],
  ])('stops one %s', (_name, signature, said) => {
    expect(problems(HELPER, signature).join('\n')).toContain(said);
  });

  it('gives text recognition no permission in a release, and both in an ad hoc test build', () => {
    const tesseract = 'Contents/Resources/tesseract-mac/bin/tesseract';
    expect(problems(tesseract, signed)).toEqual([]);
    const adhoc = { runtime: true, adhoc: true, entitlements: [JIT, LOOSE] };
    expect(problems(tesseract, adhoc, { tier: 'adhoc' })).toEqual([]);
  });

  it('reads one set of fuses per processor', () => {
    const wire = Buffer.concat([Buffer.from('SENTINEL'), Buffer.from([1, 3, 48, 49, 48])]);
    expect(fuseWires(Buffer.concat([wire, Buffer.alloc(9), wire]), 'SENTINEL')).toEqual([
      [48, 49, 48],
      [48, 49, 48],
    ]);
  });
});
