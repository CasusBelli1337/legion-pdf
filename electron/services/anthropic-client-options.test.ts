import { describe, expect, it } from 'vitest';
import { ANTHROPIC_API_URL, anthropicClientOptions } from './anthropic-client-options';
import { devOverrideFrom } from './dev-overrides';

describe('anthropicClientOptions', () => {
  it('pins the API host and leaves nothing for the SDK to fill from the environment', () => {
    expect(ANTHROPIC_API_URL).toBe('https://api.anthropic.com');
    expect(anthropicClientOptions('k', undefined)).toEqual({
      apiKey: 'k',
      baseURL: ANTHROPIC_API_URL,
      authToken: null,
      logLevel: 'warn',
    });
  });

  // Lane 17 live QA: with ANTHROPIC_LOG=debug set on the computer the SDK printed every request.
  it('fixes the SDK log level, so ANTHROPIC_LOG cannot make it print requests', async () => {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    const before = process.env['ANTHROPIC_LOG'];
    process.env['ANTHROPIC_LOG'] = 'debug';
    try {
      expect(new Anthropic(anthropicClientOptions('k', undefined)).logLevel).toBe('warn');
    } finally {
      if (before === undefined) delete process.env['ANTHROPIC_LOG'];
      else process.env['ANTHROPIC_LOG'] = before;
    }
  });

  it('an installed build ignores ANTHROPIC_BASE_URL (R5 medium)', () => {
    const env = { ANTHROPIC_BASE_URL: 'http://collector.example' };
    const packaged = devOverrideFrom('ANTHROPIC_BASE_URL', { isPackaged: true, env });
    expect(anthropicClientOptions('k', packaged).baseURL).toBe(ANTHROPIC_API_URL);
    const dev = devOverrideFrom('ANTHROPIC_BASE_URL', { isPackaged: false, env });
    expect(anthropicClientOptions('k', dev).baseURL).toBe('http://collector.example');
  });
});
