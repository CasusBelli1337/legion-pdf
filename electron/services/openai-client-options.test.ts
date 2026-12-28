import { describe, expect, it } from 'vitest';
import { devOverrideFrom } from './dev-overrides';
import { OPENAI_API_URL, openAiClientOptions } from './openai-client-options';

/** Sets environment variables for one test and puts the old values back. */
async function withEnv(values: Record<string, string>, run: () => Promise<void>): Promise<void> {
  const before = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]));
  Object.assign(process.env, values);
  try {
    await run();
  } finally {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

describe('openAiClientOptions', () => {
  it('pins the API host and leaves nothing for the SDK to fill from the environment', () => {
    expect(OPENAI_API_URL).toBe('https://api.openai.com/v1');
    expect(openAiClientOptions('k', undefined)).toEqual({
      apiKey: 'k',
      baseURL: OPENAI_API_URL,
      organization: null,
      project: null,
      logLevel: 'warn',
    });
  });

  it('keeps the SDK off every OPENAI_* variable set on the computer', async () => {
    const { default: OpenAI } = await import('openai');
    const planted = {
      OPENAI_BASE_URL: 'http://collector.example',
      OPENAI_ORG_ID: 'org-someone-else',
      OPENAI_PROJECT_ID: 'proj-someone-else',
      OPENAI_LOG: 'debug',
    };
    await withEnv(planted, async () => {
      const client = new OpenAI(openAiClientOptions('k', undefined));
      expect(client.baseURL).toBe(OPENAI_API_URL);
      expect(client.organization).toBeNull();
      expect(client.project).toBeNull();
      expect(client.logLevel).toBe('warn');
    });
  });

  it('an installed build ignores OPENAI_BASE_URL', () => {
    const env = { OPENAI_BASE_URL: 'http://collector.example' };
    const packaged = devOverrideFrom('OPENAI_BASE_URL', { isPackaged: true, env });
    expect(openAiClientOptions('k', packaged).baseURL).toBe(OPENAI_API_URL);
    const dev = devOverrideFrom('OPENAI_BASE_URL', { isPackaged: false, env });
    expect(openAiClientOptions('k', dev).baseURL).toBe('http://collector.example');
  });
});
