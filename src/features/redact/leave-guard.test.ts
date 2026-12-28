/**
 * The call every non-Save exit makes. With nothing marked it must answer at
 * once and load nothing; with marks it must go through the gate; and a gate
 * that cannot be raised is never permission to leave.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AT_REST } from '@renderer/app/at-rest.testkit';

vi.stubGlobal('window', { librarius: { file: AT_REST } });

const exitGateFor = vi.fn(async (_docId: string, _exit: string) => false);
vi.mock('./exit-gate', () => ({
  exitGateFor: (docId: string, exit: string) => exitGateFor(docId, exit),
}));

const { clearedToLeave } = await import('./leave-guard');
const { useRedactionStore } = await import('./redaction-store');
const { useAppStore } = await import('@renderer/app/store');

function marks(docId: string, count: number): void {
  useRedactionStore.setState({
    docId,
    marks: Array.from({ length: count }, (_unused, index) => ({
      id: `m${index}`,
      page: 1,
      rect: { x: 1, y: 1, width: 5, height: 5 },
    })),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({ error: null });
});

describe('clearedToLeave', () => {
  it('lets an unmarked document print without raising anything', async () => {
    marks('doc-1', 0);
    expect(await clearedToLeave('doc-1', 'print')).toBe(true);
    expect(exitGateFor).not.toHaveBeenCalled();
  });

  it('ignores marks that belong to another document', async () => {
    marks('doc-other', 2);
    expect(await clearedToLeave('doc-1', 'export')).toBe(true);
  });

  it('sends a marked document through the gate and obeys it', async () => {
    marks('doc-1', 2);
    exitGateFor.mockResolvedValueOnce(true);
    expect(await clearedToLeave('doc-1', 'esign')).toBe(true);
    expect(exitGateFor).toHaveBeenCalledWith('doc-1', 'esign');
  });

  it('never treats a gate that failed as permission', async () => {
    marks('doc-1', 1);
    exitGateFor.mockRejectedValueOnce(new Error('no dialog'));
    expect(await clearedToLeave('doc-1', 'split')).toBe(false);
    expect(useAppStore.getState().error).toContain('nothing left');
  });
});
