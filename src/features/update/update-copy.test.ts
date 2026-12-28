import { describe, expect, it } from 'vitest';
import type { UpdateState } from '@shared/types';
import { badgeLabel, menuCheckNotice, popoverTitle, unsavedSentence } from './update-copy';
import type { ReleaseState } from './update-store';

const release = { version: '0.8.1', notes: [] };

describe('the triangle tooltip', () => {
  it.each<[ReleaseState, string]>([
    [{ status: 'available', release }, 'Legion PDF 0.8.1 is available'],
    [{ status: 'downloading', release, percent: 42 }, 'Downloading Legion PDF 0.8.1 – 42%'],
    [{ status: 'ready', release }, 'Legion PDF 0.8.1 is ready to install'],
    [
      { status: 'error', release, message: 'x' },
      'Legion PDF 0.8.1 was not installed – click for details',
    ],
  ])('reads plainly for %j', (state, label) => {
    expect(badgeLabel(state)).toBe(label);
  });

  it('titles the popover by state', () => {
    expect(popoverTitle({ status: 'available', release })).toBe('Legion PDF 0.8.1 is available');
    expect(popoverTitle({ status: 'ready', release })).toBe('Legion PDF 0.8.1 is ready to install');
  });
});

describe('the unsaved-work warning', () => {
  it('names one document', () => {
    expect(unsavedSentence(['Smith Deposition.pdf'])).toBe(
      'Smith Deposition.pdf has unsaved changes. Save it first – Legion PDF closes to install ' +
        'the update and never restarts over unsaved work.'
    );
  });

  it('names several, in plain English', () => {
    expect(unsavedSentence(['A.pdf', 'B.pdf', 'C.pdf'])).toMatch(
      /^A\.pdf, B\.pdf and C\.pdf have unsaved changes\. Save them first/
    );
  });
});

describe('Help › Check for Updates in the footer', () => {
  const idle: UpdateState = { status: 'idle' };

  it('says up to date', () => {
    expect(menuCheckNotice('up-to-date', idle)).toBe('Legion PDF is up to date');
  });

  it('points at the triangle when there is an update', () => {
    expect(menuCheckNotice('available', { status: 'available', release })).toBe(
      'Legion PDF 0.8.1 is available – click the yellow triangle in the corner.'
    );
  });

  it('is calm, never alarming, when the server cannot be reached', () => {
    expect(menuCheckNotice('failed', idle)).toBe(
      'Could not check for updates right now – Legion PDF will try again later.'
    );
  });

  it('never uses an em dash (house style is " – ")', () => {
    const outcomes = ['up-to-date', 'available', 'failed', 'inactive'] as const;
    for (const outcome of outcomes) expect(menuCheckNotice(outcome, idle)).not.toContain('—');
    expect(unsavedSentence(['A.pdf'])).not.toContain('—');
  });
});
