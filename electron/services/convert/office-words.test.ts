import { describe, expect, it } from 'vitest';
import { officeWords } from './office-words';

describe('what is said when Microsoft Office is not converting a file', () => {
  it('never tells a Mac owner that Office is not installed: it may well be', () => {
    const { missing, advice, builtinReason } = officeWords('mac');
    const all = [...Object.values(missing), ...Object.values(advice), builtinReason];
    for (const text of all) {
      expect(text).not.toContain('not installed');
      expect(text).toContain('Mac');
    }
    for (const text of Object.values(advice)) expect(text).toContain('save it as a PDF');
  });

  it('says on Windows what it always said', () => {
    expect(officeWords('windows').missing.excel).toBe(
      'Microsoft Excel is not installed on this computer.'
    );
    expect(officeWords('windows').advice.word).toContain('not installed on this computer');
  });
});
