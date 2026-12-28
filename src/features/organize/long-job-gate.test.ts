/**
 * #seam:long-job-gate drift guard. Each whole-document job in LONG_JOBS is set
 * going by one bridge call; a renderer file that makes that call must also pass
 * `clearedForLongJob` naming that job. A new start point without the gate, or a
 * gate taken out of an old one, fails here instead of reaching an attorney with
 * a 5,000-page production and no warning.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { longJobWarning } from '@shared/size-limits';
import { CENTURION_LONG_JOBS } from '../centurion/tool-long-job';
import { LONG_JOBS } from './long-job';

type JobKey = keyof typeof LONG_JOBS;

const SRC = resolve(import.meta.dirname, '../..');

/** The bridge call that sets each listed job going. */
const STARTS: Record<JobKey, RegExp> = {
  export: /librarius\.export\s*\.run\(/,
  hiddenInfo: /librarius\.ops\.scrubMetadata\(/,
  ocr: /librarius\.ocr\s*\.run\(/,
  bates: /librarius\.stamp\.bates\(/,
  redaction: /librarius\.redact\.apply\(/,
  pageNumbers: /librarius\.stamp\.pageNumbers\(/,
  watermark: /librarius\.stamp\.watermark\(/,
  flatten: /librarius\.ops\.flatten\(/,
};

/** A start gated one call away: the call it makes, and the file where that call gates it. */
const GATED_THROUGH: Partial<Record<JobKey, { call: RegExp; file: string }>> = {
  export: { call: /\bclearedToStart\(/, file: 'features/export/start-gate.ts' },
};

function shippedFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return shippedFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$|testkit/.test(name) ? [path] : [];
  });
}

const SOURCES = new Map(
  shippedFiles(SRC).map((path) => [
    relative(SRC, path).split('\\').join('/'),
    readFileSync(path, 'utf8'),
  ])
);

/** The file asks the gate, naming this job by its row or by its words. */
function asksTheGate(text: string, job: JobKey): boolean {
  const named = text.includes(`LONG_JOBS.${job}`) || text.includes(`'${LONG_JOBS[job]}'`);
  return /\bclearedForLongJob\(/.test(text) && named;
}

function gated(text: string, job: JobKey): boolean {
  if (asksTheGate(text, job)) return true;
  const through = GATED_THROUGH[job];
  if (through === undefined || !through.call.test(text)) return false;
  return asksTheGate(SOURCES.get(through.file) ?? '', job);
}

function startsOf(job: JobKey): string[] {
  return [...SOURCES].filter(([, text]) => STARTS[job].test(text)).map(([file]) => file);
}

describe('the long-job gate (#seam:long-job-gate)', () => {
  it.each(Object.keys(LONG_JOBS) as JobKey[])('stands before every start of %s', (job) => {
    const starts = startsOf(job);
    // A start pattern that no longer matches anything would guard nothing.
    expect(starts.length).toBeGreaterThan(0);
    const ungated = starts.filter((file) => !gated(SOURCES.get(file) ?? '', job));
    expect(ungated).toEqual([]);
  });

  it('would catch a start without it', () => {
    const bare = 'await window.librarius.stamp.bates(docId, options);';
    expect(STARTS.bates.test(bare)).toBe(true);
    expect(asksTheGate(bare, 'bates')).toBe(false);
    const asked = `if (!(await clearedForLongJob(id, n, LONG_JOBS.bates))) return;\n${bare}`;
    expect(asksTheGate(asked, 'bates')).toBe(true);
    // The gate asked for ANOTHER job does not count.
    expect(asksTheGate(asked.replace('LONG_JOBS.bates', 'LONG_JOBS.watermark'), 'bates')).toBe(
      false
    );
  });

  it('opens each heads-up with words that read as a sentence', () => {
    expect(longJobWarning(2_400, LONG_JOBS.ocr)).toBe(
      'Recognizing text will go through 2,400 pages, so it may take a while.'
    );
    expect(longJobWarning(2_000, LONG_JOBS.bates)).toBe(
      'Bates numbering will go through 2,000 pages, so it may take a while.'
    );
    expect(longJobWarning(4_812, LONG_JOBS.redaction)).toBe(
      'Applying the redactions will go through 4,812 pages, so it may take a while.'
    );
    expect(longJobWarning(1_999, LONG_JOBS.flatten)).toBeNull();
  });
});

/**
 * The engine call behind each listed job, for start points that are not a
 * bridge call from a panel: Centurion's executor runs the engine in main.
 */
const ENGINE_CALLS: Partial<Record<JobKey, RegExp>> = {
  bates: /\bapplyBates\(/,
  watermark: /\bapplyWatermark\(/,
  pageNumbers: /\bapplyPageNumbers\(/,
  flatten: /\bflattenAnnotations\(/,
  hiddenInfo: /\bscrubMetadata\(/,
  redaction: /\bapplyRedactions\(/,
};

const EXECUTOR = resolve(SRC, '../electron/services/centurion-executor.ts');

describe('the long-job gate where no panel starts the job (#seam:long-job-gate)', () => {
  it("lists every whole-document job Centurion's executor can run", () => {
    const executor = readFileSync(EXECUTOR, 'utf8');
    const run = (Object.keys(ENGINE_CALLS) as JobKey[])
      .filter((job) => ENGINE_CALLS[job]?.test(executor) === true)
      .map((job) => LONG_JOBS[job]);
    expect(run.length).toBeGreaterThan(0);
    expect(new Set(Object.values(CENTURION_LONG_JOBS))).toEqual(new Set(run));
  });

  it("asks before Centurion's approval leaves the renderer, never after", () => {
    const actions = SOURCES.get('features/centurion/centurion-actions.ts') ?? '';
    const decide = actions.slice(actions.indexOf('export async function decideTool('));
    const asks = decide.indexOf('clearedToApprove(');
    expect(asks).toBeGreaterThan(-1);
    expect(decide.indexOf("answer(card, 'approved')")).toBeGreaterThan(asks);
    const gate = SOURCES.get('features/centurion/tool-long-job.ts') ?? '';
    expect(/\bclearedForLongJob\(/.test(gate)).toBe(true);
  });

  it('counts the pages before a bulk OCR run, which has no page open to ask above', () => {
    const starts = [...SOURCES].filter(([, text]) => /librarius\.ocr\s*\.bulk\(/.test(text));
    expect(starts.length).toBeGreaterThan(0);
    for (const [file, text] of starts) {
      expect(text, file).toMatch(/librarius\.ocr\s*\.bulkPages\(/);
      expect(text, file).toMatch(/longJobWarning\(\w+, LONG_JOBS\.ocr\)/);
    }
  });
});
