import { describe, expect, it } from 'vitest';
import handlers from '../../../electron/ipc/stamp.ts?raw';
import {
  BATES_TAG,
  MAX_PREFIXES,
  MAX_RUNS_PER_PREFIX,
  continueOffer,
  describeDay,
  describeOverlap,
  describeRunEnd,
  forgetPrefix,
  furthestRun,
  offersToContinue,
  overlappingRuns,
  parseBatesHistory,
  parseBatesTag,
  prefixSummaries,
  recordRun,
  repeatsAhead,
  runFromForm,
  withdrawRun,
  type BatesRun,
} from './bates-history';
import { DEFAULT_BATES_FORM, type BatesForm } from './bates-preview';

const NOW = new Date(2026, 11, 14, 15, 0);
const DEC_11 = new Date(2026, 11, 11, 10, 30).toISOString();

function run(overrides: Partial<BatesRun> = {}): BatesRun {
  return {
    prefix: 'MER',
    suffix: '',
    first: 1,
    last: 4512,
    padWidth: 6,
    at: DEC_11,
    fileName: 'Mercer production vol 1.pdf',
    ...overrides,
  };
}

function form(overrides: Partial<BatesForm> = {}): BatesForm {
  return { ...DEFAULT_BATES_FORM, prefix: 'MER', ...overrides };
}

describe('where the last production ended', () => {
  it('reads the way the attorney would say it', () => {
    expect(describeRunEnd(run(), NOW)).toBe('MER ended at MER004512 on Dec 11 – 4,512 pages');
  });

  it('names a run with no prefix instead of printing a blank', () => {
    expect(describeRunEnd(run({ prefix: '', first: 1, last: 1 }), NOW)).toBe(
      'Numbers with no prefix ended at 000001 on Dec 11 – 1 page'
    );
  });

  it('says today, a date this year, or a date with its year', () => {
    expect(describeDay(new Date(2026, 11, 14, 9).toISOString(), NOW)).toBe('today');
    expect(describeDay(DEC_11, NOW)).toBe('on Dec 11');
    expect(describeDay(new Date(2025, 2, 3).toISOString(), NOW)).toBe('on Mar 3, 2025');
  });

  it('follows the highest number used, not the most recent run', () => {
    // Volume 1 was re-stamped after volume 2 went out: the series still ends at 9000.
    const runs = [run({ first: 1, last: 100 }), run({ first: 4513, last: 9000 }), run()];
    expect(furthestRun(runs, 'MER')?.last).toBe(9000);
  });
});

describe('the continue offer', () => {
  it('offers the next number in the last run’s digit width', () => {
    const offer = continueOffer([run()], form({ startNumber: 1, padWidth: 8 }));
    expect(offer).toMatchObject({ startNumber: 4513, padWidth: 6, label: 'MER004513' });
    expect(offer?.isCurrent).toBe(false);
  });

  it('keeps prefixes with spaces and dashes exactly as typed', () => {
    const spaced = run({ prefix: 'ASHFORD - DEF ', last: 77, padWidth: 4 });
    const offer = continueOffer([spaced], form({ prefix: 'ASHFORD - DEF ' }));
    expect(offer?.label).toBe('ASHFORD - DEF 0078');
    expect(continueOffer([spaced], form({ prefix: 'ASHFORD - DEF' }))).toBeNull();
  });

  it('puts the suffix the form has now on the offered number', () => {
    const offer = continueOffer([run({ suffix: '-CONF' })], form({ suffix: '-AEO' }));
    expect(offer?.label).toBe('MER004513-AEO');
  });

  it('has nothing to offer for a prefix never used', () => {
    expect(continueOffer([run()], form({ prefix: 'ASH' }))).toBeNull();
    expect(continueOffer([], form())).toBeNull();
  });

  it('stands down when the form already continues the run', () => {
    expect(continueOffer([run()], form({ startNumber: 4513, padWidth: 6 }))?.isCurrent).toBe(true);
  });
});

describe('when to offer to continue', () => {
  it.each([
    ['on another document', undefined, false, true],
    ['on the document just stamped', run(), false, false],
    ['on that document once the form changes', run(), true, true],
    ['on a document stamped with an earlier run', run({ first: 1, last: 40 }), false, true],
  ])('%s', (_where, stampedHere, formChanged, offered) => {
    expect(offersToContinue(run(), stampedHere, formChanged)).toBe(offered);
  });
});

describe('overlap with numbers already used', () => {
  const used = [run({ first: 100, last: 350 })];

  it('finds a range that shares even one number at either end', () => {
    expect(overlappingRuns(used, 'MER', 350, 400)).toHaveLength(1);
    expect(overlappingRuns(used, 'MER', 1, 100)).toHaveLength(1);
    expect(overlappingRuns(used, 'MER', 200, 210)).toHaveLength(1);
    expect(overlappingRuns(used, 'MER', 1, 1000)).toHaveLength(1);
  });

  it('lets a range that only touches the edge through', () => {
    expect(overlappingRuns(used, 'MER', 351, 400)).toEqual([]);
    expect(overlappingRuns(used, 'MER', 1, 99)).toEqual([]);
  });

  it('only compares numbers under the same prefix', () => {
    expect(overlappingRuns(used, 'ASH', 100, 350)).toEqual([]);
  });

  it('treats the same number with a different suffix as the same number', () => {
    expect(
      overlappingRuns([run({ first: 5, last: 5, suffix: '-CONF' })], 'MER', 5, 5)
    ).toHaveLength(1);
  });

  it('says plainly which numbers were used, when, and in which file', () => {
    expect(describeOverlap(used[0] as BatesRun, NOW)).toBe(
      'MER000100 through MER000350 was already used on Dec 11 (Mercer production vol 1.pdf).'
    );
    expect(describeOverlap(run({ first: 7, last: 7, fileName: '' }), NOW)).toBe(
      'MER000007 was already used on Dec 11.'
    );
  });

  it('has no overlap to report for an empty selection', () => {
    expect(overlappingRuns(used, 'MER', 100, 99)).toEqual([]);
  });
});

describe('the warning about repeating numbers', () => {
  const stamped = form({ prefix: 'MER', startNumber: 1 });
  const history = [run({ first: 1, last: 500 })];

  it('is silent about the run that was just stamped', () => {
    expect(repeatsAhead(history, stamped, 500, true)).toEqual([]);
  });

  it('is back when the next press would repeat numbers', () => {
    expect(repeatsAhead(history, stamped, 500, false)).toEqual(history);
    expect(repeatsAhead(history, form({ prefix: 'MER', startNumber: 400 }), 2, false)).toEqual(
      history
    );
  });

  it('is silent when the numbers carry on after the last run', () => {
    expect(repeatsAhead(history, form({ prefix: 'MER', startNumber: 501 }), 500, false)).toEqual(
      []
    );
  });
});

describe('recording a run', () => {
  it('records the numbers actually applied, from the start the form had', () => {
    const made = runFromForm(
      form({ startNumber: 4513, suffix: '-C' }),
      40,
      'C:\\cases\\vol2.pdf',
      NOW
    );
    expect(made).toEqual({
      prefix: 'MER',
      suffix: '-C',
      first: 4513,
      last: 4552,
      padWidth: 6,
      at: NOW.toISOString(),
      fileName: 'vol2.pdf',
    });
  });

  it('keeps the newest runs per prefix and the most recently used prefixes', () => {
    let runs: BatesRun[] = [];
    for (let index = 0; index < MAX_RUNS_PER_PREFIX + 5; index += 1) {
      runs = recordRun(runs, run({ first: index * 10, last: index * 10 + 9 }));
    }
    expect(runs).toHaveLength(MAX_RUNS_PER_PREFIX);
    expect(runs[0]?.first).toBe((MAX_RUNS_PER_PREFIX + 4) * 10);

    for (let index = 0; index < MAX_PREFIXES + 3; index += 1) {
      runs = recordRun(runs, run({ prefix: `P${index}` }));
    }
    expect(prefixSummaries(runs)).toHaveLength(MAX_PREFIXES);
    expect(runs.some((kept) => kept.prefix === 'MER')).toBe(false);
  });

  it('forgets one prefix and leaves the others alone', () => {
    const runs = [run(), run({ prefix: 'ASH' }), run({ first: 9, last: 9 })];
    expect(forgetPrefix(runs, 'MER').map((kept) => kept.prefix)).toEqual(['ASH']);
  });

  it('takes back only the newest run with the same numbers', () => {
    const twice = [run({ at: NOW.toISOString() }), run({ prefix: 'ASH' }), run()];
    const { runs, removed } = withdrawRun(twice, run());
    expect(removed?.at).toBe(NOW.toISOString());
    expect(runs).toHaveLength(2);
    expect(withdrawRun(twice, run({ last: 1 })).removed).toBeNull();
  });
});

describe('reading the stored history', () => {
  it('keeps every valid run', () => {
    expect(parseBatesHistory(JSON.parse(JSON.stringify([run()])))).toEqual([run()]);
  });

  it('drops anything corrupt or out of range rather than failing', () => {
    const stored = [
      run(),
      { ...run(), last: 0 },
      { ...run(), first: -1 },
      { ...run(), padWidth: 40 },
      { ...run(), at: 'yesterday-ish' },
      { ...run(), prefix: 'P'.repeat(80) },
      'MER000001',
      null,
    ];
    expect(parseBatesHistory(stored)).toEqual([run()]);
    expect(parseBatesHistory({ runs: [] })).toEqual([]);
    expect(parseBatesHistory(undefined)).toEqual([]);
  });

  it('never keeps a folder path, only the file name', () => {
    const [kept] = parseBatesHistory([{ ...run(), fileName: '/home/someone/matters/vol3.pdf' }]);
    expect(kept?.fileName).toBe('vol3.pdf');
  });
});

describe('the undo tag', () => {
  it('names the run the main process stamped', () => {
    const tag = `${BATES_TAG}{"prefix":"MER - ","suffix":"-CONF","first":100,"last":350}`;
    expect(parseBatesTag(tag)).toEqual({
      prefix: 'MER - ',
      suffix: '-CONF',
      first: 100,
      last: 350,
    });
  });

  it('ignores every other tag and anything malformed', () => {
    expect(parseBatesTag('exhibit:EXHIBIT A')).toBeNull();
    expect(parseBatesTag(undefined)).toBeNull();
    expect(parseBatesTag(`${BATES_TAG}not json`)).toBeNull();
    expect(parseBatesTag(`${BATES_TAG}{"prefix":"MER","suffix":"","first":9,"last":2}`)).toBeNull();
  });

  // #seam:label-undo-tag drift-guard: the main process writes the tag, this side reads it.
  it('is spelled and built the same way on the main-process side', () => {
    expect(handlers).toContain(`BATES_TAG = '${BATES_TAG}'`);
    expect(handlers).toMatch(/suffix: options\.suffix \?\? ''.*first.*last: first \+ applied - 1/);
    expect(handlers).toMatch(/IPC\.stamp\.bates,[\s\S]{0,600}batesTag\(options/);
  });
});
