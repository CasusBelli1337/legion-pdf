import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiSettings } from '@shared/centurion-models';
import { modelGroups, providerName, shortModelName } from './model-options';
import {
  chooseModel,
  openRemedy,
  refreshSettings,
  removeKey,
  saveKey,
} from './centurion-setup-actions';
import { useCenturionStore } from './centurion-store';

const NONE: AiSettings = { keys: { anthropic: false, openai: false }, modelId: null };
const CLAUDE: AiSettings = { keys: { anthropic: true, openai: false }, modelId: 'claude-opus-5-6' };
const BOTH: AiSettings = { keys: { anthropic: true, openai: true }, modelId: 'gpt-6-luna' };

const ai = {
  settings: vi.fn<() => Promise<AiSettings>>(),
  setKey: vi.fn<(provider: string, key: string) => Promise<AiSettings>>(),
  clearKey: vi.fn<(provider: string) => Promise<AiSettings>>(),
  setModel: vi.fn<(modelId: string) => Promise<AiSettings>>(),
};

const state = () => useCenturionStore.getState();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('window', { librarius: { ai } });
  useCenturionStore.setState({ settings: null, section: null, keysFor: null });
});

describe('the settings the store holds', () => {
  it('takes what main answers, whole', async () => {
    ai.settings.mockResolvedValue(CLAUDE);
    await refreshSettings();
    expect(state().settings).toEqual(CLAUDE);
  });

  it('reads as nothing set up when main does not answer', async () => {
    ai.settings.mockRejectedValue(new Error('no answer'));
    await refreshSettings();
    expect(state().settings).toEqual(NONE);
  });

  it('saves a key for the provider asked, and never keeps the key', async () => {
    ai.setKey.mockResolvedValue(BOTH);
    expect(await saveKey('openai', 'sk-fictional')).toBeNull();
    expect(ai.setKey).toHaveBeenCalledWith('openai', 'sk-fictional');
    expect(state().settings).toEqual(BOTH);
    expect(JSON.stringify(state())).not.toContain('sk-fictional');
  });

  it('keeps the settings it had and says why when a change is refused', async () => {
    state().setSettings(CLAUDE);
    ai.setModel.mockRejectedValue(new Error('That model is not on the list.'));
    expect(await chooseModel('nope')).toBe('That model is not on the list.');
    expect(state().settings).toEqual(CLAUDE);
  });

  it('shuts the open section when the last key goes', async () => {
    state().setSettings(CLAUDE);
    state().openKeys('anthropic');
    ai.clearKey.mockResolvedValue(NONE);
    await removeKey('anthropic');
    expect(state()).toMatchObject({ settings: NONE, section: null, keysFor: null });
  });
});

describe('the section under the header', () => {
  it('is one at a time, and shuts when asked for again', () => {
    state().toggleSection('context');
    state().toggleSection('model');
    expect(state().section).toBe('model');
    state().toggleSection('model');
    expect(state().section).toBeNull();
  });

  it('opens the refused key of the provider that was asked', async () => {
    state().setSettings(BOTH);
    ai.settings.mockResolvedValue(BOTH);
    await openRemedy({ code: 'BAD_KEY', message: 'x' });
    expect(state()).toMatchObject({ section: 'keys', keysFor: 'openai' });
  });

  it('falls back to the first-run form when no key is left', async () => {
    state().setSettings(CLAUDE);
    ai.settings.mockResolvedValue(NONE);
    await openRemedy({ code: 'NO_KEY', message: 'x' });
    expect(state()).toMatchObject({ settings: NONE, section: null });
  });

  it('opens the model picker when the account cannot use the model', async () => {
    state().setSettings(CLAUDE);
    await openRemedy({ code: 'MODEL_UNAVAILABLE', message: 'x' });
    expect(state().section).toBe('model');
  });
});

describe('the model picker', () => {
  it('lists every provider, and only one with a key can be picked from', () => {
    const groups = modelGroups(CLAUDE);
    expect(groups.map((group) => [group.name, group.hasKey])).toEqual([
      ['Anthropic', true],
      ['OpenAI', false],
    ]);
    for (const group of groups) {
      expect(group.models.length).toBeGreaterThan(0);
      for (const model of group.models) expect(model.provider).toBe(group.provider);
    }
    expect(modelGroups(BOTH).every((group) => group.hasKey)).toBe(true);
  });

  it('names the model and the company in use', () => {
    expect(shortModelName('claude-opus-5-6')).toBe('Opus 5.6');
    expect(shortModelName('gpt-6-luna')).toBe('GPT-6 Luna');
    expect(shortModelName(null)).toBe('Choose a model');
    expect(providerName(BOTH)).toBe('OpenAI');
  });
});
