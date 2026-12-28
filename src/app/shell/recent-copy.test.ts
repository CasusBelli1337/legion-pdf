import { describe, expect, it } from 'vitest';
import { describeOpenedAt, folderNameOf, folderOf, missingFileNotice } from './recent-copy';

describe('when a recent document was opened', () => {
  const now = new Date(2026, 11, 14, 16, 40);

  it('gives the time for today, in the way an attorney says it', () => {
    expect(describeOpenedAt(new Date(2026, 11, 14, 9, 14).toISOString(), now)).toBe(
      'Today 9:14 AM'
    );
    expect(describeOpenedAt(new Date(2026, 11, 14, 0, 5).toISOString(), now)).toBe(
      'Today 12:05 AM'
    );
    expect(describeOpenedAt(new Date(2026, 11, 14, 12, 30).toISOString(), now)).toBe(
      'Today 12:30 PM'
    );
  });

  it('says Yesterday, then the date, and the year only when it is not this one', () => {
    expect(describeOpenedAt(new Date(2026, 11, 13, 23, 59).toISOString(), now)).toBe('Yesterday');
    expect(describeOpenedAt(new Date(2026, 11, 11, 8, 0).toISOString(), now)).toBe('Dec 11');
    expect(describeOpenedAt(new Date(2025, 11, 31, 8, 0).toISOString(), now)).toBe('Dec 31, 2025');
  });

  it('counts calendar days, not 24-hour spans', () => {
    const justAfterMidnight = new Date(2026, 11, 15, 0, 10);
    expect(describeOpenedAt(new Date(2026, 11, 14, 23, 50).toISOString(), justAfterMidnight)).toBe(
      'Yesterday'
    );
  });

  it('says nothing rather than something wrong for a date it cannot read', () => {
    expect(describeOpenedAt('not a date', now)).toBe('');
  });
});

describe('the folder shown on hover', () => {
  it('is the path without the file name, for Windows and POSIX paths', () => {
    expect(folderOf('C:\\Users\\pat\\Ashford\\Opp to MSJ.pdf')).toBe('C:\\Users\\pat\\Ashford');
    expect(folderOf('/home/pat/Ashford/Opp to MSJ.pdf')).toBe('/home/pat/Ashford');
  });

  it('gives back a bare name unchanged', () => {
    expect(folderOf('Opp to MSJ.pdf')).toBe('Opp to MSJ.pdf');
  });

  it('names the folder on its own, and nothing for a path without one', () => {
    expect(folderNameOf('C:\\Users\\pat\\Ashford\\Opp to MSJ.pdf')).toBe('Ashford');
    expect(folderNameOf('/home/pat/Ashford/Opp to MSJ.pdf')).toBe('Ashford');
    expect(folderNameOf('Opp to MSJ.pdf')).toBe('');
  });
});

describe('the missing-file notice', () => {
  it('names the file and says it left the list', () => {
    expect(missingFileNotice('Exhibit A.pdf')).toBe(
      '“Exhibit A.pdf” could not be found. It may have been moved, renamed or deleted, or its ' +
        'drive may be disconnected. Find it and open it again. It has been taken off this list.'
    );
  });
});
