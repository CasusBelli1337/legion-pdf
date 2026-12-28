/**
 * The protocol one proposed Centurion tool call goes through: validate, show
 * the attorney a card, wait, run, hand the result back to the model.
 *
 * The catalogue of tool definitions itself lives in ./centurion-tool-catalog
 * and is re-exported here, so callers keep one import point for "the tools".
 */

import type {
  AiChunk,
  CenturionToolCall,
  CenturionToolDecision,
  CenturionToolProposal,
  CenturionToolResult,
} from '@shared/types';
import {
  CenturionToolInputError,
  detailOf,
  validateToolCall,
  verdictOf,
} from '@shared/centurion-tools';
import type { ToolCallAnswer, ToolCallRequest } from './centurion-provider';
import { toolDefinition } from './centurion-tool-catalog';

export { CENTURION_TOOLS, toolDefinition } from './centurion-tool-catalog';
export type {
  CenturionToolDefinition,
  JsonSchemaNode,
  JsonSchemaObject,
} from './centurion-tool-schema';

/* ── one proposed call, from the model's request to its answer ──────────────────── */

/** What the model is told when a confirm card comes back refused. */
/**
 * Addressed so the model keeps talking TO the attorney: told "the attorney
 * declined", a small model repeated it back in the third person (live QA).
 */
export const DECLINED_RESULT =
  'Skipped: the person you are talking with pressed Skip on this action. Do not propose it again. Speak to them directly as "you" and ask what they would like changed.';

/** Main's side of a tool call: the sentence, the wait, and the work. */
export interface CenturionToolHooks {
  /** The plain-English one-liner the confirm card shows. */
  summarize(call: CenturionToolCall): string;
  /** Resolves when the attorney answers. Silence resolves as a refusal. */
  confirm(requestId: string, toolUseId: string): Promise<CenturionToolDecision>;
  /** Runs an approved main-side call; the receipt is quoted back to the model. */
  execute(call: CenturionToolCall): Promise<string>;
}

function toolResult(id: string, content: string, isError: boolean): ToolCallAnswer {
  return { id, content, isError };
}

/** A validation refusal is already written for the model; anything else is a bug. */
function readableInput(error: unknown): string {
  if (error instanceof CenturionToolInputError) return error.message;
  return 'That tool call could not be read. Check it against the tool schema and try once more.';
}

function plainMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Approved: main rewrites the bytes, unless the renderer already did the work. */
async function runApproved(
  hooks: CenturionToolHooks,
  call: CenturionToolCall,
  toolUseId: string,
  decision: CenturionToolDecision,
  settle: (result: CenturionToolResult) => void
): Promise<ToolCallAnswer> {
  if (toolDefinition(call.name).runsIn === 'renderer') {
    const detail = detailOf(decision) ?? 'The terms were marked in the Redact panel.';
    settle({ outcome: 'done', message: detail });
    return toolResult(toolUseId, detail, false);
  }
  try {
    const receipt = await hooks.execute(call);
    settle({ outcome: 'done', message: receipt });
    return toolResult(toolUseId, receipt, false);
  } catch (error) {
    const message = plainMessage(error);
    settle({ outcome: 'failed', message });
    return toolResult(toolUseId, `That did not run: ${message}`, true);
  }
}

async function answerOne(
  hooks: CenturionToolHooks,
  block: ToolCallRequest,
  requestId: string,
  onChunk: (chunk: AiChunk) => void
): Promise<ToolCallAnswer> {
  let call: CenturionToolCall;
  try {
    call = validateToolCall(block.name, block.input);
  } catch (error) {
    // No card was ever shown: the model gets the reason and corrects itself.
    return toolResult(block.id, readableInput(error), true);
  }

  const proposal: CenturionToolProposal = {
    toolUseId: block.id,
    name: call.name,
    input: call.input,
    summary: hooks.summarize(call),
  };
  onChunk({ requestId, text: '', done: false, proposal });
  const settle = (result: CenturionToolResult): void =>
    onChunk({ requestId, text: '', done: false, proposal: { ...proposal, result } });

  const decision = await hooks.confirm(requestId, block.id);
  if (verdictOf(decision) === 'rejected') {
    settle({ outcome: 'skipped', message: detailOf(decision) ?? 'Skipped.' });
    return toolResult(block.id, DECLINED_RESULT, false);
  }
  return runApproved(hooks, call, block.id, decision, settle);
}

/**
 * Every tool call in one assistant turn, answered in the order the model asked.
 * Strictly one card at a time: two cards racing for the same Approve button is
 * not a decision an attorney can make.
 */
export async function answerToolCalls(
  hooks: CenturionToolHooks | undefined,
  calls: readonly ToolCallRequest[],
  requestId: string,
  onChunk: (chunk: AiChunk) => void
): Promise<ToolCallAnswer[]> {
  const results: ToolCallAnswer[] = [];
  for (const block of calls) {
    results.push(
      hooks === undefined
        ? toolResult(block.id, 'Tools are switched off for this conversation.', true)
        : await answerOne(hooks, block, requestId, onChunk)
    );
  }
  return results;
}
