/**
 * The exit gate's decision: a marked document asked to print, export, go out
 * for signature, or have pages copied out. Every branch, without a window.
 */

import { describe, expect, it, vi } from 'vitest';
import type { RedactionBox } from '@shared/types';
import type { ExitChoice } from './exit-consent';
import { runExitGate } from './exit-consent';
import { exitCopy, pendingMarksWaiting } from './exit-messages';
import type { ExitKind } from './exit-messages';

function mark(id: string, page: number): RedactionBox {
  return { id, page, rect: { x: 10, y: 20, width: 100, height: 12 } };
}

const THREE_ON_TWO_PAGES = [mark('a', 3), mark('b', 3), mark('c', 7)];

function gate(choice: ExitChoice, marks: readonly RedactionBox[] = THREE_ON_TWO_PAGES) {
  const ask = vi.fn(async () => choice);
  const applyFirst = vi.fn(async () => undefined);
  return { deps: { marks, ask, applyFirst }, ask, applyFirst };
}

describe('the exit gate', () => {
  it('lets an unmarked document leave without asking anything', async () => {
    const { deps, ask } = gate('cancel', []);
    expect(await runExitGate(deps)).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it('counts the marks and the pages they are on', async () => {
    const { deps, ask } = gate('cancel');
    await runExitGate(deps);
    expect(ask).toHaveBeenCalledWith(3, 2);
  });

  it('lets the document leave unredacted only when the attorney says so', async () => {
    const { deps, applyFirst } = gate('leave');
    expect(await runExitGate(deps)).toBe(true);
    expect(applyFirst).not.toHaveBeenCalled();
  });

  it('cancel destroys nothing and lets nothing leave', async () => {
    const { deps, applyFirst } = gate('cancel');
    expect(await runExitGate(deps)).toBe(false);
    expect(applyFirst).not.toHaveBeenCalled();
  });

  /** The redacted copy opens in its own tab; the marked source must not leave after it. */
  it('applying first destroys once and then stops the exit', async () => {
    const { deps, applyFirst } = gate('apply');
    expect(await runExitGate(deps)).toBe(false);
    expect(applyFirst).toHaveBeenCalledTimes(1);
  });
});

describe('what the exit gate says', () => {
  it('states the dangerous state in the banner words', () => {
    expect(pendingMarksWaiting(3)).toBe('3 marks are not redacted yet.');
    expect(pendingMarksWaiting(1)).toBe('1 mark is not redacted yet.');
  });

  it('names the real consequence of every exit, in plain English without em dashes', () => {
    const exits: ExitKind[] = ['print', 'export', 'esign', 'extract', 'split'];
    for (const exit of exits) {
      const copy = exitCopy(exit);
      expect(copy.consequence).toContain('the text under the marks');
      expect(copy.afterApply).toContain('The redacted copy is open in its own tab.');
      expect(`${copy.consequence}${copy.leaveLabel}${copy.afterApply}`).not.toContain('—');
    }
    expect(exitCopy('print').consequence).toBe('Printing now prints the text under the marks.');
  });
});
