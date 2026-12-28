import { describe, expect, it } from 'vitest';
import { displayVersion, isNewerVersion, parseVersion } from './version';

/**
 * The warning triangle appears only for a strictly newer release. A wrong
 * answer here is either a nag for something that is not an update, or a
 * colleague left on an old build, so the edge cases are pinned.
 */
describe('isNewerVersion', () => {
  it.each([
    ['0.8.1', '0.8.0'],
    ['0.8.0', '0.7.9'],
    ['1.0.0', '0.99.99'],
    ['0.7.10', '0.7.9'],
    ['v0.8.0', '0.7.0'],
    ['0.8.0', 'v0.7.0'],
    ['0.8.0', '0.8.0-beta.3'],
    ['0.8.0-beta.10', '0.8.0-beta.9'],
    ['0.8.0-rc.1', '0.8.0-beta.9'],
    ['0.8.0-beta.1', '0.8.0-beta'],
  ])('%s is newer than %s', (candidate, current) => {
    expect(isNewerVersion(candidate, current)).toBe(true);
  });

  it.each([
    ['0.7.0', '0.7.0'],
    ['v0.7.0', '0.7.0'],
    ['0.7.0+build.5', '0.7.0'],
    ['0.6.9', '0.7.0'],
    ['0.7.0', '0.7.10'],
    ['0.8.0-beta.1', '0.8.0'],
    ['0.8.0-alpha', '0.8.0-alpha.1'],
  ])('%s is NOT newer than %s', (candidate, current) => {
    expect(isNewerVersion(candidate, current)).toBe(false);
  });

  it.each(['', 'latest', '0.8', '0.8.x', '1.2.3.4', 'v', '08.0.0 extra'])(
    'reads "%s" as no version at all, so it is never an update',
    (garbage) => {
      expect(isNewerVersion(garbage, '0.7.0')).toBe(false);
      expect(isNewerVersion('9.9.9', garbage)).toBe(false);
    }
  );

  it('compares numbers as numbers, not as text', () => {
    expect(isNewerVersion('0.10.0', '0.9.0')).toBe(true);
    expect(isNewerVersion('0.9.0', '0.10.0')).toBe(false);
  });
});

describe('parseVersion and displayVersion', () => {
  it('keeps the pre-release identifiers in order', () => {
    expect(parseVersion('1.2.3-beta.4')).toEqual({ core: [1, 2, 3], prerelease: ['beta', '4'] });
  });

  it('shows the version without the tag prefix', () => {
    expect(displayVersion('v0.8.1')).toBe('0.8.1');
    expect(displayVersion(' 0.8.1 ')).toBe('0.8.1');
  });
});
