import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { countOf } from './plural';

describe('countOf', () => {
  it('agrees with its count', () => {
    expect(countOf(1, 'document')).toBe('1 document');
    expect(countOf(0, 'document')).toBe('0 documents');
    expect(countOf(2, 'entry', 'entries')).toBe('2 entries');
    expect(countOf(4000, 'page')).toBe('4,000 pages');
  });
});

const ROOT = join(import.meta.dirname, '..');
const ZONES = ['src', 'electron', 'core', 'shared'];
const NOUNS =
  'pages|files|documents|comments|fields|bookmarks|signatures|terms|results|entries|rows|links|signers|exhibits|stamps|matches|hits|parts|words';
/**
 * A count dropped straight in front of a plural noun: `${n} pages`,
 * `{n} documents`. Not a JSX prop (`signers={…}`), not an ALL_CAPS limit, not
 * a file type (`${extension} files`).
 */
const BARE_COUNT = new RegExp(`\\{(?![A-Z_]+\\}|extension\\})[^{}]+\\} (?:${NOUNS})\\b(?!=)`);
/** A comparison on the count nearby means the one-case is handled by hand. */
const GUARD = /[=!]==? ?1\b|[<>]=? ?[12]\b|count === 1|\.length === 1/;

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Lines that print a count before a plural noun with no one-case in sight. */
function unguardedCounts(): string[] {
  const found: string[] = [];
  for (const file of ZONES.flatMap((zone) => sourceFiles(join(ROOT, zone)))) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, index) => {
      if (!BARE_COUNT.test(line) || line.trim().startsWith('*') || line.trim().startsWith('//')) {
        return;
      }
      const nearby = lines.slice(Math.max(0, index - 4), index + 1).join('\n');
      if (!GUARD.test(nearby)) found.push(`${relative(ROOT, file)}:${index + 1}: ${line.trim()}`);
    });
  }
  return found;
}

/**
 * Lines whose count can never be 1 where it is printed, each checked by eye
 * (file, then a piece of the line). A new entry needs the same reason.
 */
const NEVER_ONE: ReadonlyArray<readonly [string, string]> = [
  // A combine needs two files.
  ['src/features/combine/combine-messages.ts', 'Combined ${files} files'],
  ['src/features/combine/combine-actions.ts', 'Combining ${entries.length} files'],
  ['src/features/organize/organize-actions.ts', 'Combined ${sources.length} files'],
  ['src/features/organize/combine-view.tsx', 'Combine {count} files'],
  // A blank page was just added, so the document has at least two.
  ['src/features/organize/organize-actions.ts', 'now has ${result.pagesOut} pages'],
  // Reached only when some but not all pages have text: at least two pages.
  ['src/features/properties/document-facts.ts', 'On ${withText} of ${total} pages'],
  // A partial run with at least one placed: at least two signatures.
  ['src/features/signature/save-flattening.ts', '${result.placed} of ${total} signatures'],
  // The one-document case returns earlier with its own wording.
  ['electron/services/close-guard.ts', '${fileNames.length} documents have'],
];

describe('count-plural drift guard', () => {
  it('finds no "1 documents" in any user-facing string', () => {
    const offenders = unguardedCounts().filter(
      (line) =>
        !NEVER_ONE.some(([file, piece]) => line.startsWith(`${file}:`) && line.includes(piece))
    );
    expect(offenders).toEqual([]);
  });
});
