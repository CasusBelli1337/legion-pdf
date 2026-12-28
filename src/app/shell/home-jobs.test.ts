import { describe, expect, it, vi } from 'vitest';
vi.mock('../tool-actions', () => ({ openStamps: vi.fn() }));
vi.mock('../document-actions', () => ({
  combineFiles: vi.fn(),
  createPdfFromFiles: vi.fn(),
  openDialog: vi.fn(),
}));

import { HOME_JOBS, HOME_STARTS, startJob, type JobDeps } from './home-jobs';

function deps(openedByPicker: boolean, startsOpen = false): JobDeps & { picks: number } {
  let open = startsOpen;
  const state = {
    picks: 0,
    hasDocument: () => open,
    chooseFile: async () => {
      state.picks += 1;
      open = openedByPicker;
    },
  };
  return state;
}

describe('the home screen', () => {
  it('offers the three ways in and the four common jobs from the proposal', () => {
    expect(HOME_STARTS.map((start) => start.title)).toEqual([
      'Open a PDF',
      'Combine files',
      'Create a PDF',
    ]);
    expect(HOME_JOBS.map((job) => job.title)).toEqual([
      'Bates numbering',
      'Redact',
      'Exhibit stamps',
      'Recognize text (OCR)',
    ]);
  });
});

describe('starting a job', () => {
  it('asks for a file when none is open, then opens the tool', async () => {
    const openTool = vi.fn();
    const live = deps(true);
    expect(await startJob({ openTool }, live)).toBe(true);
    expect(live.picks).toBe(1);
    expect(openTool).toHaveBeenCalledOnce();
  });

  it('opens no tool when the picker is cancelled', async () => {
    const openTool = vi.fn();
    expect(await startJob({ openTool }, deps(false))).toBe(false);
    expect(openTool).not.toHaveBeenCalled();
  });

  it('goes straight to the tool when a document is already open', async () => {
    const openTool = vi.fn();
    const live = deps(true, true);
    expect(await startJob({ openTool }, live)).toBe(true);
    expect(live.picks).toBe(0);
    expect(openTool).toHaveBeenCalledOnce();
  });
});
