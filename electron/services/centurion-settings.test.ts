import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CenturionSettings, DEV_KEY_ENVS } from './centurion-settings';
import type { SafeStorageLike } from './keystore';

const ANTHROPIC_KEY = 'sk-ant-test-0123456789abcdef';
const OPENAI_KEY = 'sk-test-openai-0123456789abcdef';

/** Reversible and obviously not plaintext, so a leak into a file would show. */
const safeStorage: SafeStorageLike = {
  isEncryptionAvailable: () => true,
  encryptString: (plain) => Buffer.from([...plain].reverse().join(''), 'utf8'),
  decryptString: (stored) => [...stored.toString('utf8')].reverse().join(''),
};

describe('CenturionSettings', () => {
  let directory: string;
  const settings = (env: Record<string, string> = {}): CenturionSettings =>
    new CenturionSettings({ directory, safeStorage, override: (name) => env[name] });

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'centurion-settings-'));
  });
  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  it('starts with no keys and no model, and nothing to ask with', () => {
    expect(settings().status()).toEqual({
      keys: { anthropic: false, openai: false },
      modelId: null,
    });
    expect(settings().active()).toBeNull();
  });

  it('uses the provider default once a key exists, and never returns the key in the status', () => {
    const store = settings();
    store.setKey('openai', OPENAI_KEY);
    const status = store.status();
    expect(status).toEqual({ keys: { anthropic: false, openai: true }, modelId: 'gpt-6.3-astra' });
    expect(JSON.stringify(status)).not.toContain(OPENAI_KEY);
    expect(store.active()).toMatchObject({ apiKey: OPENAI_KEY, model: { provider: 'openai' } });
  });

  it('keeps each provider key apart and sends an ask with the chosen model own key', () => {
    const store = settings();
    store.setKey('anthropic', ANTHROPIC_KEY);
    store.setKey('openai', OPENAI_KEY);
    expect(store.active()).toMatchObject({
      apiKey: ANTHROPIC_KEY,
      model: { id: 'claude-opus-5-6' },
    });
    store.setModel('gpt-6.2-sol');
    expect(store.status().modelId).toBe('gpt-6.2-sol');
    expect(store.active()).toMatchObject({ apiKey: OPENAI_KEY, model: { id: 'gpt-6.2-sol' } });
  });

  it('remembers the model across a restart', () => {
    settings().setKey('anthropic', ANTHROPIC_KEY);
    settings().setModel('claude-haiku-5-5');
    expect(settings().status().modelId).toBe('claude-haiku-5-5');
  });

  it('falls back to a provider that still has a key when the chosen one loses its key', () => {
    const store = settings();
    store.setKey('anthropic', ANTHROPIC_KEY);
    store.setKey('openai', OPENAI_KEY);
    store.setModel('gpt-6.3-astra');
    store.clearKey('openai');
    expect(store.status()).toEqual({
      keys: { anthropic: true, openai: false },
      modelId: 'claude-opus-5-6',
    });
    expect(store.active()?.apiKey).toBe(ANTHROPIC_KEY);
  });

  it('treats a retired or damaged model choice as no choice', () => {
    const store = settings();
    store.setKey('anthropic', ANTHROPIC_KEY);
    writeFileSync(join(directory, 'centurion-model.json'), '{"modelId":"claude-retired-1"}');
    expect(store.status().modelId).toBe('claude-opus-5-6');
    writeFileSync(join(directory, 'centurion-model.json'), '{not json');
    expect(store.status().modelId).toBe('claude-opus-5-6');
  });

  it('refuses a model that is not on the list', () => {
    expect(() => settings().setModel('gpt-made-up')).toThrow(/not on the list/);
  });

  it('reads each provider dev key from its own variable', () => {
    const store = settings({ LIBRARIUS_DEV: '1', [DEV_KEY_ENVS.openai]: OPENAI_KEY });
    expect(store.status().keys).toEqual({ anthropic: false, openai: true });
  });
});
