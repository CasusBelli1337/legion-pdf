/**
 * Keys and the model, as plain functions against the store. A key goes straight
 * from the box to the main process and is never kept here (engineering rule 4):
 * every answer that comes back is `AiSettings`, which only says whether there is one.
 */

import { findModel } from '@shared/centurion-models';
import type { AiProvider, AiSettings } from '@shared/centurion-models';
import { NO_SETTINGS } from './centurion-setup';
import { useCenturionStore } from './centurion-store';
import { readFailure, sectionFor } from './error-text';
import type { CenturionFailure } from './error-text';

function store(): ReturnType<typeof useCenturionStore.getState> {
  return useCenturionStore.getState();
}

/** Runs one change and takes main's answer as the truth. Returns the sentence to show, or null. */
async function change(request: () => Promise<AiSettings>): Promise<string | null> {
  try {
    store().setSettings(await request());
    return null;
  } catch (error) {
    return readFailure(error).message;
  }
}

export async function refreshSettings(): Promise<void> {
  const failure = await change(() => window.librarius.ai.settings());
  if (failure !== null) store().setSettings(NO_SETTINGS);
}

export function saveKey(provider: AiProvider, key: string): Promise<string | null> {
  return change(() => window.librarius.ai.setKey(provider, key));
}

export function removeKey(provider: AiProvider): Promise<string | null> {
  return change(() => window.librarius.ai.clearKey(provider));
}

export function chooseModel(modelId: string): Promise<string | null> {
  return change(() => window.librarius.ai.setModel(modelId));
}

/**
 * Opens the part of the header that fixes a failed ask, when one does. The keys
 * are asked for again first: one can disappear between turns, and with none
 * left the panel goes back to its first-run form by itself.
 */
export async function openRemedy(failure: CenturionFailure): Promise<void> {
  const section = sectionFor(failure);
  if (section === null) return;
  if (section !== 'keys') {
    store().openSection(section);
    return;
  }
  const asked = findModel(store().settings?.modelId ?? null)?.provider ?? null;
  await refreshSettings();
  if (store().settings?.modelId != null) store().openKeys(asked);
}

/** Main opens https addresses only, in the attorney's own browser. */
export function openInBrowser(url: string): void {
  void window.librarius.app.openExternal(url).catch(() => undefined);
}
