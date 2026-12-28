/** What the model picker shows, worked out from the list of models and the keys there are. */

import { AI_PROVIDERS, PROVIDERS, findModel, modelsOf } from '@shared/centurion-models';
import type { AiProvider, AiSettings, CenturionModel } from '@shared/centurion-models';

export interface ModelGroup {
  provider: AiProvider;
  name: string;
  /** Without a key the group's models are shown but cannot be picked. */
  hasKey: boolean;
  models: readonly CenturionModel[];
}

export function modelGroups(settings: AiSettings): ModelGroup[] {
  return AI_PROVIDERS.map((provider) => ({
    provider,
    name: PROVIDERS[provider].name,
    hasKey: settings.keys[provider],
    models: modelsOf(provider),
  }));
}

/** "Opus 5.6" for the header, where "Claude" says nothing the picker does not. */
export function shortModelName(modelId: string | null): string {
  return findModel(modelId)?.label.replace(/^Claude /, '') ?? 'Choose a model';
}

/** The company the next question goes to. */
export function providerName(settings: AiSettings): string {
  const model = findModel(settings.modelId);
  return model === null ? 'the AI provider' : PROVIDERS[model.provider].name;
}
