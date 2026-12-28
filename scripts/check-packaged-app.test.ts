import { mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type * as FusesApi from '@electron/fuses';
import type * as FusesConstants from '@electron/fuses/dist/constants';
import { FUSES_OFF, judgeFuses, kindOf } from './check-packaged-app.mjs';

const require = createRequire(import.meta.url);
const fuses = require('@electron/fuses') as typeof FusesApi;
const { FuseState, SENTINEL } = require('@electron/fuses/dist/constants') as typeof FusesConstants;

/** A stand-in program: Electron's fuse wire (version 1, eight fuses) behind its sentinel. */
function fakeProgram(states: number[]): string {
  const path = join(mkdtempSync(join(tmpdir(), 'fuses-')), 'Legion PDF.exe');
  const wire = Buffer.from([1, states.length, ...states]);
  writeFileSync(path, Buffer.concat([Buffer.from('MZ program'), Buffer.from(SENTINEL), wire]));
  return path;
}

describe('the packaged app, read back from the installer', () => {
  it('is a test build only when build-win-vm.ps1 marked it so', () => {
    expect(kindOf({ version: '0.9.1', legionPdfBuild: 'test' })).toBe('test');
    expect(kindOf({ version: '0.9.0' })).toBe('release');
    expect(kindOf({ version: '0.9.0', legionPdfBuild: 'TEST' })).toBe('release');
  });

  it('passes a program whose three fuses electron-builder switched off', async () => {
    const program = fakeProgram(Array.from({ length: 8 }, () => FuseState.INHERIT));
    await fuses.flipFuses(program, {
      version: fuses.FuseVersion.V1,
      [fuses.FuseV1Options.RunAsNode]: false,
      [fuses.FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [fuses.FuseV1Options.EnableNodeCliInspectArguments]: false,
    });
    const wire = await fuses.getCurrentFuseWire(program);
    const verdict = judgeFuses(wire, fuses.FuseV1Options, FuseState);
    expect(verdict.wrong).toEqual([]);
    expect(verdict.line).toBe(FUSES_OFF.map((name) => `${name}=off`).join(', '));
  });

  it('fails a stock program, where Electron leaves them on', async () => {
    const program = fakeProgram(Array.from({ length: 8 }, () => FuseState.ENABLE));
    const wire = await fuses.getCurrentFuseWire(program);
    const verdict = judgeFuses(wire, fuses.FuseV1Options, FuseState);
    expect(verdict.wrong).toHaveLength(3);
    expect(verdict.line).toContain('EnableNodeCliInspectArguments=ON');
  });
});
