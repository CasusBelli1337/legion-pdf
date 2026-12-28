/**
 * Where each Bates production ended, per prefix — so the next production starts
 * where the last one stopped instead of where the attorney remembers it stopped.
 * Acrobat makes him look it up; a production that repeats a number is a
 * re-production.
 *
 * Plain data and arithmetic only, so the overlap maths and the offer are tested
 * without a panel. The store that persists this is ./bates-history-store.
 *
 * What a run holds is deliberately small: the prefix and suffix, the numbers,
 * the digit width, a date, and the file's NAME (never its path, never its pages).
 */

import { formatBates, type BatesForm, type BatesFormat } from './bates-preview';
import { describePageCount } from './page-range';

export interface BatesRun {
  prefix: string;
  suffix: string;
  first: number;
  last: number;
  padWidth: number;
  /** When it was applied, ISO 8601. */
  at: string;
  /** The file's base name, for the attorney's own reference. Empty when unknown. */
  fileName: string;
}

/** What identifies a run in an undo tag: the numbers it used under one prefix. */
export type BatesRunKey = Pick<BatesRun, 'prefix' | 'suffix' | 'first' | 'last'>;

/** Enough for overlap checks across years of volumes, small enough to stay "short". */
export const MAX_RUNS_PER_PREFIX = 20;
export const MAX_PREFIXES = 25;
const MAX_AFFIX = 32;
const MAX_NUMBER = 1e12;
const MAX_PAD = 12;
const MAX_FILE_NAME = 255;

/**
 * #seam:label-undo-tag — the op tag `electron/ipc/stamp.ts` stores with a Bates
 * run's bytes: this prefix, then the run's key as JSON. Undo hands it back, and
 * the store takes that run back out of the history.
 */
export const BATES_TAG = 'bates:';

function isWhole(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max;
}

function isAffix(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_AFFIX;
}

function baseName(value: unknown): string {
  if (typeof value !== 'string') return '';
  const name = value.split(/[\\/]/).pop() ?? '';
  return name.slice(0, MAX_FILE_NAME);
}

function parseKey(raw: unknown): BatesRunKey | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const item = raw as Record<string, unknown>;
  const { prefix, suffix, first, last } = item;
  if (!isAffix(prefix) || !isAffix(suffix)) return null;
  if (!isWhole(first, MAX_NUMBER) || !isWhole(last, MAX_NUMBER) || last < first) return null;
  return { prefix, suffix, first, last };
}

function parseRun(raw: unknown): BatesRun | null {
  const key = parseKey(raw);
  if (key === null) return null;
  const item = raw as Record<string, unknown>;
  const at = typeof item.at === 'string' ? item.at : '';
  if (!isWhole(item.padWidth, MAX_PAD) || Number.isNaN(Date.parse(at))) return null;
  return { ...key, padWidth: item.padWidth, at, fileName: baseName(item.fileName) };
}

/** Keeps the newest runs: at most so many per prefix, and so many prefixes. */
export function capRuns(runs: readonly BatesRun[]): BatesRun[] {
  const perPrefix = new Map<string, number>();
  return runs.filter((run) => {
    const seen = perPrefix.get(run.prefix);
    if (seen === undefined && perPrefix.size >= MAX_PREFIXES) return false;
    if ((seen ?? 0) >= MAX_RUNS_PER_PREFIX) return false;
    perPrefix.set(run.prefix, (seen ?? 0) + 1);
    return true;
  });
}

/** Whatever was stored, as a valid newest-first list. Corrupt entries are dropped. */
export function parseBatesHistory(raw: unknown): BatesRun[] {
  if (!Array.isArray(raw)) return [];
  const runs = raw.map(parseRun).filter((run): run is BatesRun => run !== null);
  return capRuns(runs);
}

/** The run a successful stamp just made: `applied` pages, numbered from the form's start. */
export function runFromForm(
  form: Pick<BatesForm, 'prefix' | 'suffix' | 'startNumber' | 'padWidth'>,
  applied: number,
  fileName: string,
  at: Date
): BatesRun {
  return {
    prefix: form.prefix,
    suffix: form.suffix,
    first: form.startNumber,
    last: form.startNumber + applied - 1,
    padWidth: form.padWidth,
    at: at.toISOString(),
    fileName: baseName(fileName),
  };
}

export function recordRun(runs: readonly BatesRun[], run: BatesRun): BatesRun[] {
  return capRuns([run, ...runs]);
}

export function sameRun(run: BatesRunKey, key: BatesRunKey): boolean {
  return (
    run.prefix === key.prefix &&
    run.suffix === key.suffix &&
    run.first === key.first &&
    run.last === key.last
  );
}

/** Takes the newest run with this key back out; `removed` is null when none matched. */
export function withdrawRun(
  runs: readonly BatesRun[],
  key: BatesRunKey
): { runs: BatesRun[]; removed: BatesRun | null } {
  const index = runs.findIndex((run) => sameRun(run, key));
  if (index < 0) return { runs: [...runs], removed: null };
  return { runs: runs.filter((_run, at) => at !== index), removed: runs[index] ?? null };
}

export function forgetPrefix(runs: readonly BatesRun[], prefix: string): BatesRun[] {
  return runs.filter((run) => run.prefix !== prefix);
}

/**
 * The run an undo tag names, or null when the tag is not a Bates run. The main
 * process writes `bates:` + JSON of { prefix, suffix, first, last }.
 */
export function parseBatesTag(tag: string | undefined): BatesRunKey | null {
  if (tag?.startsWith(BATES_TAG) !== true) return null;
  try {
    return parseKey(JSON.parse(tag.slice(BATES_TAG.length)));
  } catch {
    return null;
  }
}

/** Where the series under this prefix reached: the run with the highest last number. */
export function furthestRun(runs: readonly BatesRun[], prefix: string): BatesRun | null {
  let best: BatesRun | null = null;
  for (const run of runs) {
    if (run.prefix === prefix && (best === null || run.last > best.last)) best = run;
  }
  return best;
}

/** Every prefix in the history, most recently used first, each at its furthest run. */
export function prefixSummaries(runs: readonly BatesRun[]): BatesRun[] {
  const prefixes = [...new Set(runs.map((run) => run.prefix))];
  return prefixes
    .map((prefix) => furthestRun(runs, prefix))
    .filter((run): run is BatesRun => run !== null);
}

export interface ContinueOffer {
  /** The run being continued. */
  run: BatesRun;
  startNumber: number;
  padWidth: number;
  /** The first number the continued run would stamp, with the form's own suffix. */
  label: string;
  /** True when the form already says exactly this — nothing to offer. */
  isCurrent: boolean;
}

/**
 * "Continue from MER004513". It is an OFFER: the panel shows it and the attorney
 * takes it with a click. The digit width comes from the last run, so volume 2
 * reads like volume 1; the suffix stays whatever the form says now.
 */
export function continueOffer(
  runs: readonly BatesRun[],
  form: Pick<BatesForm, 'prefix' | 'suffix' | 'startNumber' | 'padWidth'>
): ContinueOffer | null {
  const run = furthestRun(runs, form.prefix);
  if (run === null) return null;
  const startNumber = run.last + 1;
  return {
    run,
    startNumber,
    padWidth: run.padWidth,
    label: formatBates({ ...form, padWidth: run.padWidth }, startNumber),
    isCurrent: form.startNumber === startNumber && form.padWidth === run.padWidth,
  };
}

/** Runs under this prefix that share any number with first..last, newest first. */
export function overlappingRuns(
  runs: readonly BatesRun[],
  prefix: string,
  first: number,
  last: number
): BatesRun[] {
  if (last < first) return [];
  return runs.filter((run) => run.prefix === prefix && run.first <= last && run.last >= first);
}

/**
 * The earlier runs the next press of Apply would repeat. Nothing right after a
 * stamp: the numbers on the page are the ones just applied, not a repeat about
 * to happen, and a warning beside the "Stamped" receipt reads as an error. It
 * is back once the form changes, the stamp is undone or the receipt is cleared.
 */
export function repeatsAhead(
  runs: readonly BatesRun[],
  form: Pick<BatesForm, 'prefix' | 'startNumber'>,
  pages: number,
  justStamped: boolean
): BatesRun[] {
  if (justStamped) return [];
  return overlappingRuns(runs, form.prefix, form.startNumber, form.startNumber + pages - 1);
}

/**
 * Whether to offer "Continue from …" at all. Not on the document that carries
 * the last of those numbers: pressed there it would stamp the same pages a
 * second time. The next document gets the offer, and so does this one once the
 * attorney changes the form (volume 2 is the second half of the same file).
 */
export function offersToContinue(
  run: BatesRunKey,
  stampedHere: BatesRunKey | undefined,
  formChanged: boolean
): boolean {
  return formChanged || stampedHere === undefined || !sameRun(run, stampedHere);
}

const MONTH_DAY: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };

/** "today", "on Dec 11", or "on Dec 11, 2025" — never a time of day. */
export function describeDay(at: string, now: Date): string {
  const when = new Date(at);
  if (when.toDateString() === now.toDateString()) return 'today';
  const sameYear = when.getFullYear() === now.getFullYear();
  const options = sameYear ? MONTH_DAY : { ...MONTH_DAY, year: 'numeric' as const };
  return `on ${when.toLocaleDateString('en-US', options)}`;
}

function runFormat(run: BatesRun): BatesFormat {
  return { prefix: run.prefix, padWidth: run.padWidth, suffix: run.suffix };
}

function prefixName(prefix: string): string {
  return prefix.trim().length === 0 ? 'Numbers with no prefix' : prefix;
}

/** "MER ended at MER004512 on Dec 11 – 4,512 pages". */
export function describeRunEnd(run: BatesRun, now: Date): string {
  const end = formatBates(runFormat(run), run.last);
  const pages = describePageCount(run.last - run.first + 1);
  return `${prefixName(run.prefix)} ended at ${end} ${describeDay(run.at, now)} – ${pages}`;
}

/**
 * "MER000100 through MER000350 was already used on Dec 11 (Mercer vol 1.pdf)."
 * "through" rather than a dash: prefixes and suffixes carry dashes of their own,
 * and "ASH-00990-C–ASH-00994-C" cannot be read at a glance.
 */
export function describeOverlap(run: BatesRun, now: Date): string {
  const format = runFormat(run);
  const range =
    run.first === run.last
      ? formatBates(format, run.first)
      : `${formatBates(format, run.first)} through ${formatBates(format, run.last)}`;
  const file = run.fileName.length > 0 ? ` (${run.fileName})` : '';
  return `${range} was already used ${describeDay(run.at, now)}${file}.`;
}
