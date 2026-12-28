// #seam:centurion-models
/**
 * Who Centurion can talk to, and with which model. Config over code: a new
 * model is a new row here and nothing else; a new provider is a row in
 * PROVIDERS plus its client in `electron/services/centurion/`.
 *
 * The attorney brings their own key and picks the model. Nothing here is a
 * secret: the renderer reads this file to draw the picker, and learns only
 * WHETHER a provider has a key, never the key.
 */

export type AiProvider = 'anthropic' | 'openai';

export const AI_PROVIDERS: readonly AiProvider[] = ['anthropic', 'openai'];

export interface ProviderInfo {
  /** The company's name, as the attorney knows it. */
  name: string;
  /** What its keys look like, as the key box's placeholder. */
  keyHint: string;
  /** Where a key is made. Opened in the attorney's browser, never fetched. */
  keysUrl: string;
  /** The only host a document or a key is ever sent to for this provider. */
  host: string;
}

export const PROVIDERS: Readonly<Record<AiProvider, ProviderInfo>> = {
  anthropic: {
    name: 'Anthropic',
    keyHint: 'sk-ant-…',
    keysUrl: 'https://platform.claude.com/settings/keys',
    host: 'api.anthropic.com',
  },
  openai: {
    name: 'OpenAI',
    keyHint: 'sk-…',
    keysUrl: 'https://platform.openai.com/api-keys',
    host: 'api.openai.com',
  },
};

export interface CenturionModel {
  /** The provider's own model id, sent as-is. */
  id: string;
  provider: AiProvider;
  /** The name in the picker. */
  label: string;
  /** One plain line under the name: when to pick it. */
  note: string;
}

/** In picker order. The first model of a provider is that provider's default. */
export const CENTURION_MODELS: readonly CenturionModel[] = [
  {
    id: 'claude-opus-5-6',
    provider: 'anthropic',
    label: 'Claude Opus 5.6',
    note: 'Recommended. Careful with long documents.',
  },
  {
    id: 'claude-opus-5-5',
    provider: 'anthropic',
    label: 'Claude Opus 5.5',
    note: 'For accounts with zero data retention, which Opus 5.6 and Fable 5.2 do not accept.',
  },
  {
    id: 'claude-fable-5-2',
    provider: 'anthropic',
    label: 'Claude Fable 5.2',
    note: 'Most capable. Slower and costs more.',
  },
  {
    id: 'claude-sonnet-5-6',
    provider: 'anthropic',
    label: 'Claude Sonnet 5.6',
    note: 'Faster, about half the cost.',
  },
  {
    id: 'claude-haiku-5-5',
    provider: 'anthropic',
    label: 'Claude Haiku 5.5',
    note: 'Fastest and cheapest. Fine for quick questions.',
  },
  {
    id: 'gpt-6.3-astra',
    provider: 'openai',
    label: 'GPT-6.3 Astra',
    note: 'Most capable. Slower and costs more.',
  },
  {
    id: 'gpt-6.2-sol',
    provider: 'openai',
    label: 'GPT-6.2 Sol',
    note: 'Everyday work at a lower cost.',
  },
  {
    id: 'gpt-6-luna',
    provider: 'openai',
    label: 'GPT-6 Luna',
    note: 'Fastest and cheapest. Fine for quick questions.',
  },
];

/** What the renderer is told about Centurion's setup. Never a key. */
export interface AiSettings {
  /** Whether each provider has a stored key. */
  keys: Record<AiProvider, boolean>;
  /** The model questions go to; null until some provider has a key. */
  modelId: string | null;
}

export function findModel(modelId: string | null): CenturionModel | null {
  return CENTURION_MODELS.find((model) => model.id === modelId) ?? null;
}

export function modelsOf(provider: AiProvider): readonly CenturionModel[] {
  return CENTURION_MODELS.filter((model) => model.provider === provider);
}

/**
 * The model an ask really uses: the attorney's choice while its provider still
 * has a key, otherwise the default of the first provider that does. A stored
 * choice that this version no longer lists (a retired model) falls through the
 * same way, so an update can never leave Centurion pointing at nothing.
 */
export function resolveModel(
  chosen: string | null,
  keys: Record<AiProvider, boolean>
): CenturionModel | null {
  const wanted = findModel(chosen);
  if (wanted !== null && keys[wanted.provider]) return wanted;
  return CENTURION_MODELS.find((model) => keys[model.provider]) ?? null;
}
