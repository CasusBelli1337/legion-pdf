import { describe, expect, it, vi } from 'vitest';
import type { EsignReceipt, EsignRequestOptions } from '@shared/types';
import {
  EMAIL_RUNS_PER_MINUTE,
  EsignRequests,
  NOT_SENT_MESSAGE,
  TOO_FAST_MESSAGE,
  connectPrompt,
} from './esign-requests';
import type { YesNoPrompt } from './native-dialogs';

const SERVICE = 'https://sign.example.test';

function options(overrides: Partial<EsignRequestOptions> = {}): EsignRequestOptions {
  return {
    title: 'Engagement letter',
    message: 'Please sign by Friday.',
    requesterName: 'Dana Whitfield',
    requesterEmail: 'dana@whitfield.example',
    signers: [{ id: 's1', name: 'Daniel R. Ashford', email: 'daniel@ashford.example' }],
    fields: [],
    delivery: 'outreach',
    ...overrides,
  };
}

function receipt(url = `${SERVICE}/s/abc`): EsignReceipt {
  return {
    envelopeId: 'env-1',
    title: 'Engagement letter',
    signers: [{ id: 's1', name: 'Daniel R. Ashford', email: 'daniel@ashford.example', url }],
    expiresAt: '2027-01-01T00:00:00.000Z',
    emailed: false,
  };
}

function requests(answer: boolean): { held: EsignRequests; prompts: YesNoPrompt[] } {
  const prompts: YesNoPrompt[] = [];
  const confirm = vi.fn(async (prompt: YesNoPrompt) => {
    prompts.push(prompt);
    return answer;
  });
  return { held: new EsignRequests({ confirm, now: () => 5_000 }), prompts };
}

describe('sending a request (R5-H2)', () => {
  it('asks the attorney first, naming the server, the mailbox and every recipient', async () => {
    const { held, prompts } = requests(true);

    await held.approveCreate(options(), SERVICE, 'dana@whitfield.example');

    expect(prompts).toHaveLength(1);
    expect(prompts[0]?.detail).toContain('uploaded to sign.example.test');
    expect(prompts[0]?.detail).toContain('emailed from dana@whitfield.example');
    expect(prompts[0]?.detail).toContain('Daniel R. Ashford <daniel@ashford.example>');
  });

  it('uploads nothing when the attorney says no', async () => {
    const { held } = requests(false);

    await expect(held.approveCreate(options(), SERVICE, null)).rejects.toThrow(NOT_SENT_MESSAGE);
  });

  it('does not let a name add lines of its own to the prompt', async () => {
    const { held, prompts } = requests(true);
    const signers = [{ id: 's1', name: 'A\n\nNobody else is emailed.', email: 'x@evil.example' }];

    await held.approveCreate(options({ signers }), SERVICE, null);

    expect(prompts[0]?.detail).toContain('    A Nobody else is emailed. <x@evil.example>');
  });

  it.each([
    'http://sign.example.test/s/abc',
    'https://sign.example.test.evil.example/s/abc',
    'https://evil.example/s/abc',
    'javascript:alert(1)',
    'not a link',
  ])('keeps no receipt whose link is not https on the service: %s', (url) => {
    const { held } = requests(true);

    expect(() => held.hold(options(), receipt(url), SERVICE)).toThrow(/not on sign\.example\.test/);
  });
});

describe('emailing the links (R5-H2)', () => {
  it('builds the emails from the receipt main kept, not from anything the page says', async () => {
    const { held, prompts } = requests(true);
    held.hold(options(), receipt(), SERVICE);

    const email = await held.emailRequestFor('env-1', 'dana@whitfield.example');

    expect(email).toEqual({
      title: 'Engagement letter',
      message: 'Please sign by Friday.',
      requesterName: 'Dana Whitfield',
      recipients: receipt().signers,
    });
    // The prompt answered when the request was created covered this run.
    expect(prompts).toEqual([]);
  });

  it('refuses a request main never created', async () => {
    const { held } = requests(true);

    await expect(held.emailRequestFor('env-forged', 'dana@whitfield.example')).rejects.toThrow(
      /not made in this session/
    );
  });

  it('asks again before a second run, and before emailing a links-only request', async () => {
    const { held, prompts } = requests(true);
    held.hold(options(), receipt(), SERVICE);
    await held.emailRequestFor('env-1', 'dana@whitfield.example');

    await held.emailRequestFor('env-1', 'dana@whitfield.example');

    expect(prompts).toHaveLength(1);
    expect(prompts[0]?.detail).toContain('Daniel R. Ashford <daniel@ashford.example>');

    const linksOnly = requests(false);
    linksOnly.held.hold(options({ delivery: 'links' }), receipt(), SERVICE);
    await expect(linksOnly.held.emailRequestFor('env-1', 'dana@whitfield.example')).rejects.toThrow(
      NOT_SENT_MESSAGE
    );
  });

  it('stops a flood of sends', async () => {
    const { held } = requests(true);
    held.hold(options(), receipt(), SERVICE);
    for (let run = 0; run < EMAIL_RUNS_PER_MINUTE; run += 1) {
      await held.emailRequestFor('env-1', 'dana@whitfield.example');
    }

    await expect(held.emailRequestFor('env-1', 'dana@whitfield.example')).rejects.toThrow(
      TOO_FAST_MESSAGE
    );
  });
});

describe('changing where e-sign points (R5-H3)', () => {
  it('shows the attorney the address and what will go there', () => {
    const prompt = connectPrompt('mail', 'https://relay.example.test/outreach');

    expect(prompt.message).toBe('Connect to https://relay.example.test/outreach?');
    expect(prompt.detail).toContain('only if you typed this address yourself');
  });
});
