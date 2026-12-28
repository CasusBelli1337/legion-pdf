/**
 * Centurion's setup: one encrypted key file per provider, and the model the
 * attorney picked. The keys stay in this process (engineering rule 4); the
 * renderer is told only which providers HAVE one, and which model is in use.
 *
 * The model choice is not a secret, so it is a plain JSON file beside the keys.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AI_PROVIDERS, findModel, resolveModel } from '@shared/centurion-models';
import type { AiProvider, AiSettings, CenturionModel } from '@shared/centurion-models';
import { Keystore } from './keystore';
import type { SafeStorageLike } from './keystore';

/** Ciphertext only. Anthropic keeps the name it had when it was the only provider. */
const KEY_FILES: Readonly<Record<AiProvider, string>> = {
  anthropic: 'centurion-key.dat',
  openai: 'centurion-openai-key.dat',
};

/** Development only: a key from the environment, while LIBRARIUS_DEV is set. */
export const DEV_KEY_ENVS: Readonly<Record<AiProvider, string>> = {
  anthropic: 'LIBRARIUS_DEV_ANTHROPIC_API_KEY',
  openai: 'LIBRARIUS_DEV_OPENAI_API_KEY',
};

const MODEL_FILE = 'centurion-model.json';

export interface CenturionSettingsOptions {
  /** `app.getPath('userData')` in production. */
  directory: string;
  safeStorage: SafeStorageLike;
  /** Injected in tests; see `Keystore`. */
  override?: (name: string) => string | undefined;
}

/** What an ask needs, for the main process only. Never sent over IPC. */
export interface ActiveModel {
  model: CenturionModel;
  apiKey: string;
}

function keystoresIn(options: CenturionSettingsOptions): Record<AiProvider, Keystore> {
  const make = (provider: AiProvider): Keystore =>
    new Keystore({
      keyFilePath: join(options.directory, KEY_FILES[provider]),
      safeStorage: options.safeStorage,
      devKeyEnv: DEV_KEY_ENVS[provider],
      ...(options.override === undefined ? {} : { override: options.override }),
    });
  return { anthropic: make('anthropic'), openai: make('openai') };
}

export class CenturionSettings {
  private readonly keystores: Record<AiProvider, Keystore>;
  private readonly modelFilePath: string;

  constructor(options: CenturionSettingsOptions) {
    this.keystores = keystoresIn(options);
    this.modelFilePath = join(options.directory, MODEL_FILE);
  }

  /** Everything the renderer is ever told. */
  status(): AiSettings {
    const keys = this.keys();
    return { keys, modelId: resolveModel(this.chosenModelId(), keys)?.id ?? null };
  }

  setKey(provider: AiProvider, key: string): void {
    this.keystores[provider].setKey(key);
  }

  clearKey(provider: AiProvider): void {
    this.keystores[provider].clearKey();
  }

  /** The schema has already refused an id that is not on the list. */
  setModel(modelId: string): void {
    if (findModel(modelId) === null) throw new Error('That model is not on the list.');
    mkdirSync(join(this.modelFilePath, '..'), { recursive: true });
    writeFileSync(this.modelFilePath, JSON.stringify({ modelId }), 'utf8');
  }

  /**
   * MAIN PROCESS ONLY. The model an ask goes to and its provider's key, or null
   * when no provider has a key yet. Never expose over IPC, never log.
   */
  active(): ActiveModel | null {
    const model = resolveModel(this.chosenModelId(), this.keys());
    if (model === null) return null;
    const apiKey = this.keystores[model.provider].getKey();
    return apiKey === null ? null : { model, apiKey };
  }

  private keys(): Record<AiProvider, boolean> {
    const has = (provider: AiProvider): boolean => this.keystores[provider].hasKey();
    return Object.fromEntries(AI_PROVIDERS.map((p) => [p, has(p)])) as Record<AiProvider, boolean>;
  }

  /** A missing or damaged file is "no choice yet": the default model answers. */
  private chosenModelId(): string | null {
    if (!existsSync(this.modelFilePath)) return null;
    try {
      const stored = JSON.parse(readFileSync(this.modelFilePath, 'utf8')) as { modelId?: unknown };
      return typeof stored.modelId === 'string' ? stored.modelId : null;
    } catch {
      return null;
    }
  }
}
