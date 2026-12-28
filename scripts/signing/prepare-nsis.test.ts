import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { signTargets } from './prepare-nsis.mjs';

describe('the NSIS pieces a signed build signs', () => {
  const listing: Record<string, string[]> = {
    [join('n', 'Plugins', 'x86-unicode')]: ['System.dll', 'nsExec.dll', 'readme.txt'],
    [join('r', 'plugins', 'x86-unicode')]: ['nsis7z.dll', 'UAC.dll', '.DS_Store'],
  };
  const list = (dir: string) => listing[dir] ?? [];
  const exists = (dir: string) => dir in listing;

  it('takes every Unicode plugin library from both bundles, and elevate.exe', () => {
    expect(signTargets('n', 'r', list as never, exists as never)).toEqual([
      join('n', 'Plugins', 'x86-unicode', 'System.dll'),
      join('n', 'Plugins', 'x86-unicode', 'nsExec.dll'),
      join('r', 'plugins', 'x86-unicode', 'nsis7z.dll'),
      join('r', 'plugins', 'x86-unicode', 'UAC.dll'),
      join('n', 'elevate.exe'),
    ]);
  });
});
