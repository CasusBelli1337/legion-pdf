/**
 * How the wording guards read the app (`ui-wording.test.ts`): every shipped
 * source file in the four zones, its string literals and the prose between
 * JSX tags, with comments and bare code tokens ('cancelled', a status value
 * the code compares) left out.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const ROOT = resolve(import.meta.dirname, '..');
const ZONES = ['src', 'shared', 'electron', 'core'];

const STRING = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/gs;
const CODE_TOKEN = /^[a-z][\w-]*$/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : sourceFiles(path);
    const shipped = /\.tsx?$/.test(name) && !/\.test\.tsx?$|testkit/.test(name);
    return shipped ? [path] : [];
  });
}

/** Every shipped source file the attorney's words can live in. */
export function shippedFiles(): string[] {
  return ZONES.flatMap((zone) => sourceFiles(join(ROOT, zone)));
}

/** The source with its comments blanked, strings kept as they are. */
export function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|('|"|`)(?:\\.|(?!\1)[^\\])*\1/g, (match) =>
    match.startsWith('/') ? ' ' : match
  );
}

/** What a reader could see: string literals, and the prose between JSX tags. */
export function shownText(path: string): string[] {
  const code = withoutComments(readFileSync(path, 'utf8'));
  const strings = (code.match(STRING) ?? [])
    .map((literal) => literal.slice(1, -1).replace(/\$\{[^}]*\}/g, ' '))
    // A module path names a file, not a word on the screen.
    .filter((text) => !/^(\.{1,2}\/|@)/.test(text));
  const prose = path.endsWith('.tsx')
    ? [...code.matchAll(/>([^<>{}=();:]+)</g)].map((match) => match[1] ?? '')
    : [];
  return [...strings, ...prose].filter((text) => !CODE_TOKEN.test(text.trim()));
}

/** Words a person reads: letters and a space – not a class list, a path or a code token. */
export function isProse(text: string): boolean {
  const trimmed = text.trim();
  return /[A-Za-z]{2,}/.test(trimmed) && /\s/.test(trimmed);
}
