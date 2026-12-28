import { describe, expect, it } from 'vitest';
import type { BatesOptions } from '@shared/types';
import { makeTestPdf, type TestPageSpec } from '../ops/test-fixtures';
import { applyBates } from './bates';
import { checkBatesSequence } from './bates-sequence.testkit';

/** A production as it really arrives: letter, landscape, legal, A4, and scans turned every way. */
function mixedProduction(count: number): TestPageSpec[] {
  const shapes: Omit<TestPageSpec, 'label'>[] = [
    { width: 612, height: 792 },
    { width: 792, height: 612 },
    { width: 612, height: 792, rotation: 90 },
    { width: 612, height: 1008 },
    { width: 612, height: 792, rotation: 270 },
    { width: 595, height: 842 },
    { width: 792, height: 612, rotation: 180 },
  ];
  return Array.from({ length: count }, (_unused, index) => ({
    label: `DOC-${index + 1}`,
    ...(shapes[index % shapes.length] ?? {}),
  }));
}

function options(overrides: Partial<BatesOptions>): BatesOptions {
  return {
    prefix: 'MER',
    startNumber: 1,
    padWidth: 6,
    pages: [],
    position: 'bottom-right',
    fontSize: 10,
    margin: 36,
    whiteBackingBox: false,
    ...overrides,
  };
}

const every = (count: number) => Array.from({ length: count }, (_unused, index) => index + 1);

describe('a Bates run read back with pdfjs', () => {
  it('numbers a 42-page mixed production in order with no gap or repeat', async () => {
    const bytes = await makeTestPdf({ pages: mixedProduction(42) });
    const result = await applyBates(bytes, options({ pages: every(42), startNumber: 4513 }));

    const report = await checkBatesSequence(result.bytes, 42, {
      prefix: 'MER',
      padWidth: 6,
      first: 4513,
    });
    expect(report.problems).toEqual([]);
    expect(report.found).toEqual(every(42).map((page) => 4512 + page));
  });

  it('reads back a prefix with spaces and dashes, and a suffix', async () => {
    const bytes = await makeTestPdf({ pages: mixedProduction(8) });
    const spec = { prefix: 'ASH - DEF ', suffix: '-CONF', padWidth: 5 };
    const result = await applyBates(bytes, options({ ...spec, pages: every(8), startNumber: 990 }));

    expect(result.detail.batesApplied[0]).toBe('ASH - DEF 00990-CONF');
    const report = await checkBatesSequence(result.bytes, 8, { ...spec, first: 990 });
    expect(report.problems).toEqual([]);
  });

  it('leaves pages outside the range without a number', async () => {
    const bytes = await makeTestPdf({ pages: mixedProduction(6) });
    const result = await applyBates(bytes, options({ pages: [2, 3, 5] }));
    const report = await checkBatesSequence(result.bytes, 6, {
      prefix: 'MER',
      padWidth: 6,
      first: 1,
      pages: [2, 3, 5],
    });
    expect(report.problems).toEqual([]);
    expect(report.found).toEqual([null, 1, 2, null, 3, null]);
  });
});

describe('the sequence check itself', () => {
  it('catches a page numbered twice and a repeated number', async () => {
    const bytes = await makeTestPdf({ pages: mixedProduction(4) });
    const once = await applyBates(bytes, options({ pages: every(4) }));
    const twice = await applyBates(once.bytes, options({ pages: [4], startNumber: 2 }));

    const report = await checkBatesSequence(twice.bytes, 4, {
      prefix: 'MER',
      padWidth: 6,
      first: 1,
    });
    expect(report.problems).toEqual(['page 4 carries 2 Bates numbers']);
  });

  it('catches a gap', async () => {
    const bytes = await makeTestPdf({ pages: mixedProduction(3) });
    const first = await applyBates(bytes, options({ pages: [1, 2] }));
    const gapped = await applyBates(first.bytes, options({ pages: [3], startNumber: 5 }));

    const report = await checkBatesSequence(gapped.bytes, 3, {
      prefix: 'MER',
      padWidth: 6,
      first: 1,
    });
    expect(report.problems).toEqual(['page 3 carries 5, expected 3']);
  });

  it('catches the same number on two pages', async () => {
    const bytes = await makeTestPdf({ pages: mixedProduction(2) });
    const first = await applyBates(bytes, options({ pages: [1] }));
    const repeated = await applyBates(first.bytes, options({ pages: [2] }));

    const report = await checkBatesSequence(repeated.bytes, 2, {
      prefix: 'MER',
      padWidth: 6,
      first: 1,
    });
    expect(report.problems).toContain('1 appears on more than one page');
  });
});
