import { describe, expect, it } from 'vitest';
import { withheldNotice } from './ask-payload';

// Red team round 4 (M): while marks are pending the panel says their text is not sent.
describe('the Centurion panel while redaction marks are pending', () => {
  it('says how many marked areas are left out of what it reads', () => {
    expect(withheldNotice(2)).toBe(
      '2 marked areas are not redacted yet; their text is left out of what Centurion reads.'
    );
    expect(withheldNotice(1)).toBe(
      '1 marked area is not redacted yet; its text is left out of what Centurion reads.'
    );
    expect(withheldNotice(0)).toBeNull();
  });
});
