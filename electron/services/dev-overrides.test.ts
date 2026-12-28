import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { devOverride, devOverrideFrom } from './dev-overrides';

describe('devOverrideFrom', () => {
  const env = { LEGION_PDF_DEV_UPDATE_FEED: ' http://127.0.0.1:47123 ', EMPTY: '  ' };

  it('answers undefined for every name in an installed build', () => {
    for (const name of Object.keys(env)) {
      expect(devOverrideFrom(name, { isPackaged: true, env })).toBeUndefined();
    }
  });

  it('answers the trimmed value in a development run, and undefined for blank or unset', () => {
    const facts = { isPackaged: false, env };
    expect(devOverrideFrom('LEGION_PDF_DEV_UPDATE_FEED', facts)).toBe('http://127.0.0.1:47123');
    expect(devOverrideFrom('EMPTY', facts)).toBeUndefined();
    expect(devOverrideFrom('NOT_SET', facts)).toBeUndefined();
  });
});

describe('devOverride', () => {
  it('counts a process with no Electron app as installed: overrides are off', () => {
    process.env['LEGION_PDF_TEST_OVERRIDE'] = 'x';
    try {
      expect(devOverride('LEGION_PDF_TEST_OVERRIDE')).toBeUndefined();
    } finally {
      delete process.env['LEGION_PDF_TEST_OVERRIDE'];
    }
  });
});

/**
 * Drift guard for `#seam:dev-overrides`: no file under electron/ reads an
 * environment variable by name except through `devOverride`.
 */
describe('#seam:dev-overrides drift guard', () => {
  const ELECTRON_ROOT = join(import.meta.dirname, '..');
  const ENV = ['process', 'env'].join('.');

  /** Files still to be moved onto `devOverride`; each entry names who owns the move. */
  const PENDING: readonly string[] = [];

  /** Where Windows says it is: a fact needed to start its programs by full path, not a switch. */
  const OS_FACTS = 'services/os-facts.ts';

  /** Handing the whole environment to a child process is inheritance, not an override. */
  const INHERITANCE = `...${ENV}`;

  function sourceFiles(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return sourceFiles(path);
      return /\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) ? [path] : [];
    });
  }

  /** Lines that read the environment, with comments and inheritance spreads taken out. */
  function envReads(path: string): string[] {
    return readFileSync(path, 'utf8')
      .split('\n')
      .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
      .map((line) => line.replaceAll(INHERITANCE, ''))
      .filter((line) => line.includes(ENV));
  }

  it('finds source files to check', () => {
    expect(sourceFiles(ELECTRON_ROOT).length).toBeGreaterThan(50);
  });

  it('only dev-overrides.ts (and the listed pending files) reads the environment', () => {
    const offenders = sourceFiles(ELECTRON_ROOT)
      .map((path) => relative(ELECTRON_ROOT, path).replaceAll('\\', '/'))
      .filter((file) => file !== 'services/dev-overrides.ts' && file !== OS_FACTS)
      .filter((file) => !PENDING.includes(file))
      .filter((file) => envReads(join(ELECTRON_ROOT, file)).length > 0);
    expect(offenders).toEqual([]);
  });

  it('every pending file still reads the environment (drop it from the list once moved)', () => {
    const moved = PENDING.filter((file) => envReads(join(ELECTRON_ROOT, file)).length === 0);
    expect(moved).toEqual([]);
  });
});
