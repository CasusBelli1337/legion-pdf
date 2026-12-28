import { describe, expect, it } from 'vitest';
import {
  AI_PROVIDERS,
  CENTURION_MODELS,
  PROVIDERS,
  findModel,
  modelsOf,
  resolveModel,
} from './centurion-models';

describe('the Centurion model list', () => {
  it('gives every provider at least one model, and every model a known provider', () => {
    for (const provider of AI_PROVIDERS) expect(modelsOf(provider).length).toBeGreaterThan(0);
    for (const model of CENTURION_MODELS) expect(AI_PROVIDERS).toContain(model.provider);
  });

  it('never lists the same model twice', () => {
    const ids = CENTURION_MODELS.map((model) => model.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('sends keys and documents to the provider own https host only', () => {
    expect(PROVIDERS.anthropic.host).toBe('api.anthropic.com');
    expect(PROVIDERS.openai.host).toBe('api.openai.com');
    for (const provider of AI_PROVIDERS) expect(PROVIDERS[provider].keysUrl).toMatch(/^https:/);
  });

  it('resolves to nothing without a key, and to the choice only while its key exists', () => {
    const none = { anthropic: false, openai: false };
    expect(resolveModel('claude-opus-5-6', none)).toBeNull();
    expect(resolveModel('gpt-6.2-sol', { anthropic: true, openai: true })?.id).toBe('gpt-6.2-sol');
    expect(resolveModel('gpt-6.2-sol', { anthropic: true, openai: false })?.id).toBe(
      'claude-opus-5-6'
    );
    expect(resolveModel(null, { anthropic: false, openai: true })?.id).toBe('gpt-6.3-astra');
    expect(findModel('nope')).toBeNull();
  });
});
