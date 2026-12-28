/**
 * Reading a failure against the plain-error table (`plain-errors.ts`): which
 * row it is, which file it is about, and the sentence the attorney reads.
 *
 * Works on a live Node error in the main process (its `code` is still there)
 * and on the bare text the renderer gets after the IPC bridge has flattened it
 * to "Error invoking remote method 'file:open': Error: ENOENT: …".
 */

import {
  PLAIN_ERRORS,
  type ErrorFacts,
  type FileAction,
  type FileContext,
  type FileWords,
  type PlainErrorKind,
  type PlainErrorRule,
} from './plain-errors';

export interface PlainFailure {
  kind: PlainErrorKind;
  sentence: string;
}

const KNOWN_CODES = new Set([...PLAIN_ERRORS.flatMap((rule) => rule.codes), 'UNKNOWN']);
const CODE_IN_TEXT = /\b(?:E[A-Z]{2,}|ERR_[A-Z_]+|UNKNOWN)\b/g;
const IPC_WRAPPER = /Error invoking remote method '[^']+':\s*/g;
const FILE_URL = /'(file:\/\/[^']+)'/;
const QUOTED = /'([^']+)'/g;

function ownCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && KNOWN_CODES.has(code) ? code : null;
}

/** "spawn tesseract ENOENT" is a missing PROGRAM, not the attorney's file. */
const SPAWN = /\bspawn\b/;

function codeOf(error: unknown, text: string): string | null {
  if (SPAWN.test(text)) return null;
  const own = ownCode(error);
  if (own !== null) return own;
  for (const match of text.matchAll(CODE_IN_TEXT)) {
    if (KNOWN_CODES.has(match[0])) return match[0];
  }
  return null;
}

/** "Name: message", with Electron's IPC wrapper taken off. */
function textOf(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return text.replace(IPC_WRAPPER, '');
}

function pathOfFileUrl(url: string): string {
  let path = url.replace(/^file:\/\//, '');
  try {
    path = decodeURIComponent(path);
  } catch {
    // A malformed escape still leaves a usable name.
  }
  return /^\/[a-z]:/i.test(path) ? path.slice(1) : path;
}

/** Node names the file in quotes; Chromium names it as a file: URL. The LAST quote is the target. */
function pathInText(text: string): string | null {
  const url = FILE_URL.exec(text)?.[1];
  if (url !== undefined) return pathOfFileUrl(url);
  return [...text.matchAll(QUOTED)].map((match) => match[1] ?? '').at(-1) ?? null;
}

export function factsOf(error: unknown, context: FileContext = {}): ErrorFacts {
  const text = textOf(error);
  const code = codeOf(error, text);
  // Only a coded system error carries its path in quotes; other quotes are words.
  const path = context.filePath ?? (code === null ? null : pathInText(text));
  return { code, text, path, parsing: context.parsing === true };
}

/** Split on both separators: a Windows path is just a string on this side. */
export function fileNameOf(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function wordsFor(path: string | null | undefined): FileWords {
  const name = path === null || path === undefined ? '' : fileNameOf(path);
  if (name === '') return { subject: 'That file', object: 'that file' };
  return { subject: `“${name}”`, object: `“${name}”` };
}

function matches(rule: PlainErrorRule, facts: ErrorFacts): boolean {
  if (facts.code !== null && rule.codes.includes(facts.code)) return true;
  if (rule.patterns.some((pattern) => pattern.test(facts.text))) return true;
  return rule.when?.(facts) ?? false;
}

function ruleFor(kind: PlainErrorKind): PlainErrorRule {
  const rule = PLAIN_ERRORS.find((entry) => entry.kind === kind);
  if (rule === undefined) throw new RangeError(`No plain-error row for "${kind}".`);
  return rule;
}

/** The sentence one row says about one file. */
export function plainSentence(kind: PlainErrorKind, context: FileContext = {}): string {
  const rule = ruleFor(kind);
  const sentence = SENTENCE_OF[context.action ?? 'open'](rule);
  return sentence(wordsFor(context.filePath));
}

type Sentence = PlainErrorRule['open'];

const SENTENCE_OF: Record<FileAction, (rule: PlainErrorRule) => Sentence> = {
  open: (rule) => rule.open,
  save: (rule) => rule.save ?? rule.open,
  export: (rule) => (file) =>
    (rule.save ?? rule.open)(file).replace(/\b([Uu])se Save As\b/g, '$1se Change…'),
};

const NAME_SLOT = '\u0000';
const ANY_FILE_WORDS = '(?:“[^”]*”|[Tt]hat file)';

function patternOf(sentence: (file: FileWords) => string): RegExp {
  const parts = sentence({ subject: NAME_SLOT, object: NAME_SLOT }).split(NAME_SLOT);
  const escaped = parts.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${escaped.join(ANY_FILE_WORDS)}`);
}

/** Every sentence the table can say, whatever file it names. */
const TABLE_SENTENCES: readonly RegExp[] = PLAIN_ERRORS.flatMap((rule) =>
  Object.values(SENTENCE_OF).map((sentenceOf) => patternOf(sentenceOf(rule)))
);

/**
 * True when the text starts with one of the table's own sentences – a failure
 * the main process already worded at its file door, which then crossed the IPC
 * bridge as bare text. Such a sentence names its file itself, so nothing goes
 * in front of it.
 */
export function isPlainSentence(text: string): boolean {
  return TABLE_SENTENCES.some((pattern) => pattern.test(text.trim()));
}

/** The row this failure is, in the attorney's words; null when it is not a file failure. */
export function plainFailure(error: unknown, context: FileContext = {}): PlainFailure | null {
  const facts = factsOf(error, context);
  const rule = PLAIN_ERRORS.find((entry) => matches(entry, facts));
  if (rule === undefined) return null;
  return {
    kind: rule.kind,
    sentence: plainSentence(rule.kind, { ...context, filePath: facts.path }),
  };
}
