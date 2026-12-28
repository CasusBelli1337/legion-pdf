import { describe, expect, it } from 'vitest';
import type { EsignServiceStatus } from '@shared/types';
import { sendBlocker } from './send-blocker';

const NO_ACCOUNT: EsignServiceStatus = { configured: false, baseUrl: 'https://sign.example' };
const ACCOUNT: EsignServiceStatus = { configured: true, baseUrl: 'https://sign.example' };
const SIGNER = { id: 's1', docId: 'd1', name: 'Dana Whitlock', email: 'dana@example.com' };
const FIELD = {
  id: 'f1',
  docId: 'd1',
  kind: 'signature' as const,
  signerId: 's1',
  page: 1,
  rect: { x: 72, y: 72, width: 180, height: 36 },
  required: true,
};

describe('why Send for signature is off', () => {
  it('is off, with the reason, until an account is connected', () => {
    expect(sendBlocker(NO_ACCOUNT, [SIGNER], [FIELD])).toMatch(/needs a Legion Sign account/);
    expect(sendBlocker(ACCOUNT, [SIGNER], [FIELD])).toBeNull();
    // While the status is in flight the button follows the request alone; main refuses a keyless send.
    expect(sendBlocker(null, [SIGNER], [FIELD])).toBeNull();
    expect(sendBlocker(ACCOUNT, [], [])).toBe('Add a signer first, under Signers.');
  });
});
