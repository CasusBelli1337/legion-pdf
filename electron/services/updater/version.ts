/**
 * Is the release on the server newer than the copy running? electron-updater
 * answers this too; the service asks again so that a feed that is wrong (an
 * older release marked latest, a garbled version, a pre-release) can never put
 * the warning triangle in front of an attorney for something that is not an
 * update. Anything that does not read as a version is "not newer": silence.
 *
 * Semantic versioning order: 1.2.3 < 1.2.10; 0.8.0-beta.2 < 0.8.0; build
 * metadata (+...) is ignored.
 */

interface ParsedVersion {
  core: [number, number, number];
  prerelease: string[];
}

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

export function parseVersion(text: string): ParsedVersion | null {
  const match = VERSION.exec(text.trim());
  if (match === null) return null;
  const [, major, minor, patch, pre] = match;
  return {
    core: [Number(major), Number(minor), Number(patch)],
    prerelease: pre === undefined ? [] : pre.split('.'),
  };
}

function compareIdentifier(left: string, right: string): number {
  const leftNumeric = /^\d+$/.test(left);
  const rightNumeric = /^\d+$/.test(right);
  if (leftNumeric && rightNumeric) return Number(left) - Number(right);
  // Numeric identifiers always sort before alphanumeric ones.
  if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1;
  return left < right ? -1 : left > right ? 1 : 0;
}

function comparePrerelease(left: string[], right: string[]): number {
  // A release outranks every pre-release of the same number.
  if (left.length === 0 || right.length === 0) return right.length - left.length;
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    const order = compareIdentifier(left[index] ?? '', right[index] ?? '');
    if (order !== 0) return order;
  }
  return left.length - right.length;
}

/** Negative, zero or positive, like a sort comparator. */
export function compareVersions(left: ParsedVersion, right: ParsedVersion): number {
  for (let index = 0; index < 3; index += 1) {
    const order = (left.core[index] ?? 0) - (right.core[index] ?? 0);
    if (order !== 0) return order;
  }
  return comparePrerelease(left.prerelease, right.prerelease);
}

/** True only when both read as versions and `candidate` is strictly newer. */
export function isNewerVersion(candidate: string, current: string): boolean {
  const next = parseVersion(candidate);
  const running = parseVersion(current);
  if (next === null || running === null) return false;
  return compareVersions(next, running) > 0;
}

/** "v0.8.1" → "0.8.1": the number the attorney is shown. */
export function displayVersion(text: string): string {
  return text.trim().replace(/^v/, '');
}
