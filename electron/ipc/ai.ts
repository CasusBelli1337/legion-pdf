// #seam:ipc-contract
/**
 * LANE F (Centurion) - owned by the AI agent.
 * The API keys live in safeStorage in this process and never leave it: the
 * renderer only ever learns which providers have one and which model is in
 * use. Every answer's ending is checked; one cut off at the output ceiling is
 * a failure to retry, never a result to display.
 */

import { app, safeStorage } from 'electron';
import { IPC } from '@shared/ipc';
import type {
  AiAskRequest,
  AiAskResult,
  AiChunk,
  AiProvider,
  AiSettings,
  CenturionToolDecision,
} from '@shared/types';
import { anthropicProvider } from '../services/anthropic';
import { CenturionError, plainFailure } from '../services/centurion-errors';
import type { CenturionProvider } from '../services/centurion-provider';
import { CenturionService } from '../services/centurion-service';
import { CenturionSettings } from '../services/centurion-settings';
import type { ActiveModel } from '../services/centurion-settings';
import { openAiProvider } from '../services/openai-provider';
import type { CenturionToolHooks } from '../services/centurion-tool-protocol';
import {
  CenturionToolExecutor,
  ToolDecisionGate,
  summarizeToolCall,
} from '../services/centurion-executor';
import { documentTurns } from '../services/document-turns';
import { KeystoreError } from '../services/keystore';
import type { IpcContext } from './context';
import { handle } from './guard';

/** Config over code: a provider is a row here and its file in ../services. */
const PROVIDERS: Readonly<Record<AiProvider, (active: ActiveModel) => CenturionProvider>> = {
  anthropic: ({ apiKey, model }) => anthropicProvider({ apiKey, model: model.id }),
  openai: ({ apiKey, model }) => openAiProvider({ apiKey, model: model.id }),
};

export function registerAiHandlers(context: IpcContext): void {
  const settings = new CenturionSettings({ directory: app.getPath('userData'), safeStorage });
  // One gate for the window: the confirm cards on screen, and what they are
  // still waiting for. Every proposal parks here until an answer arrives.
  const gate = new ToolDecisionGate();
  registerSettingsHandlers(settings);
  registerAskHandler(context, settings, gate);
  registerDecisionHandler(gate);
}

function registerDecisionHandler(gate: ToolDecisionGate): void {
  handle(
    IPC.ai.toolDecision,
    (_event, requestId: string, toolUseId: string, decision: CenturionToolDecision): void => {
      // A false here is a card that already settled — a double click, or an
      // answer that arrived after the timeout. Both are no-ops, never a rerun.
      gate.settle(requestId, toolUseId, decision);
    }
  );
}

/**
 * The card's sentence needs the document's length ("all 450 pages"), which only
 * the store knows. A document that has gone away reports zero rather than
 * throwing: the proposal is about to be refused anyway.
 */
function pageCountOf(context: IpcContext, docId: string): number {
  return context.store.has(docId) ? context.store.session(docId).pageCount : 0;
}

function toolHooks(
  context: IpcContext,
  gate: ToolDecisionGate,
  executor: CenturionToolExecutor,
  docId: string
): CenturionToolHooks {
  return {
    summarize: (call) => summarizeToolCall(call, pageCountOf(context, docId)),
    confirm: (requestId, toolUseId) => gate.waitFor(requestId, toolUseId),
    execute: (call) =>
      documentTurns.hold(docId, 'Centurion’s change', () => executor.run(docId, call)),
  };
}

// A development copy may take its keys from the environment (QA drives
// Centurion live that way); that rule lives in the keystore alone, through
// devOverride(), so an installed program never does.
function registerSettingsHandlers(settings: CenturionSettings): void {
  const changed = (change: () => void): AiSettings => {
    try {
      change();
    } catch (error) {
      throw plainError(error);
    }
    return settings.status();
  };
  handle(IPC.ai.settings, (): AiSettings => settings.status());
  handle(IPC.ai.setKey, (_event, provider: AiProvider, key: string): AiSettings =>
    changed(() => settings.setKey(provider, key))
  );
  handle(IPC.ai.clearKey, (_event, provider: AiProvider): AiSettings =>
    changed(() => settings.clearKey(provider))
  );
  handle(IPC.ai.setModel, (_event, modelId: string): AiSettings =>
    changed(() => settings.setModel(modelId))
  );
}

function registerAskHandler(
  context: IpcContext,
  settings: CenturionSettings,
  gate: ToolDecisionGate
): void {
  const executor = new CenturionToolExecutor(context);
  // One answer at a time per window, so one handle on the request in flight.
  let inFlight: AbortController | null = null;
  handle(IPC.ai.cancel, (): void => {
    inFlight?.abort();
    // A card on screen when the question is stopped must never run afterwards.
    gate.abandonAll();
  });
  handle(IPC.ai.ask, async (_event, request: AiAskRequest): Promise<AiAskResult> => {
    const emit = (chunk: AiChunk): void => {
      context.getWindow()?.webContents.send(IPC.ai.chunk, chunk);
    };
    const active = readActive(settings, emit);
    const provider = PROVIDERS[active.model.provider](active);
    const tools = toolHooks(context, gate, executor, request.docId);
    const stop = new AbortController();
    inFlight = stop;
    try {
      return await new CenturionService({ provider, tools }).ask(request, emit, stop.signal);
    } catch (error) {
      // The service already closed the stream with the taxonomy code; only the
      // sentence has to survive the IPC boundary.
      throw plainError(error);
    } finally {
      // A card left on screen when the ask dies must never run afterwards.
      gate.abandonAll();
      if (inFlight === stop) inFlight = null;
    }
  });
}

/**
 * The key lookup happens before any stream exists, so a failure here closes the
 * panel's typing indicator itself rather than leaving it typing forever.
 */
function readActive(settings: CenturionSettings, emit: (chunk: AiChunk) => void): ActiveModel {
  try {
    const active = settings.active();
    if (active === null) throw plainFailure('NO_KEY');
    return active;
  } catch (error) {
    const failure = keyFailure(error);
    emit({ requestId: '', text: '', done: true, code: failure.code });
    // The cause is a KeystoreError or a CenturionError; neither ever quotes the
    // key, and Electron drops it on the way to the renderer regardless.
    throw new Error(failure.message, { cause: error });
  }
}

/** A locked or unreadable key file is a key problem to the attorney. */
function keyFailure(error: unknown): CenturionError {
  if (error instanceof CenturionError) return error;
  if (error instanceof KeystoreError) return new CenturionError('BAD_KEY', error.message);
  return plainFailure('UNKNOWN');
}

/**
 * Electron flattens a thrown Error to its message across IPC. Every message here
 * is already written for an attorney, and the API key can never appear in one:
 * neither error type carries it.
 */
function plainError(error: unknown): Error {
  if (error instanceof CenturionError || error instanceof KeystoreError) {
    return new Error(error.message);
  }
  return new Error(plainFailure('UNKNOWN').message);
}
