/**
 * The strip a document prompt appears in: above the page, part of the column,
 * so it pushes the document down rather than covering it.
 */

import { useEffect, useRef } from 'react';
import { useActiveSession, useAppStore } from '@renderer/app/store';
import {
  CANCELLED,
  answerPrompt,
  isReceipt,
  receiptOutlived,
  useDocumentPromptStore,
} from './document-prompt';
import type { DocumentPrompt, PromptChoice } from './document-prompt';
import { PromptChecklist } from './prompt-checklist';
import { PromptSpots } from './prompt-spots';

const CHOICE_STYLES: Record<PromptChoice['variant'], string> = {
  primary: 'bg-brand-700 text-text-on-brand hover:bg-brand-600',
  quiet:
    'border border-armory-border-strong text-text-secondary hover:bg-armory-interactive hover:text-text-primary',
};

/**
 * Whole lines only: every line is 20 px (`leading-5`) with nothing between, and
 * the list is a whole number of them tall, so none is ever cut in half at rest.
 */
const DETAIL_LIST =
  'max-h-25 snap-y snap-proximity overflow-y-auto pr-1 [@media(min-height:900px)]:max-h-45';

/**
 * A prompt describes the document as it was when it went up. Once that
 * document changes (Undo, Redo, another edit) the words no longer describe
 * the file, so the strip goes away rather than state something untrue.
 */
function useCloseWhenDocumentChanges(
  prompt: DocumentPrompt | null,
  bytes: Uint8Array | null
): void {
  const shownWith = useRef<{ prompt: DocumentPrompt; bytes: Uint8Array | null } | null>(null);
  useEffect(() => {
    if (prompt === null) {
      shownWith.current = null;
      return;
    }
    if (shownWith.current?.prompt !== prompt) {
      shownWith.current = { prompt, bytes };
      return;
    }
    if (shownWith.current.bytes !== bytes) answerPrompt(CANCELLED);
  }, [prompt, bytes]);
}

/**
 * A receipt belongs to the work that produced it; once the attorney picks
 * another tool it would sit over unrelated work, so it closes. A question
 * stays: it still needs an answer.
 */
function useCloseReceiptOnToolChange(prompt: DocumentPrompt | null, toolId: string | null): void {
  const shownWith = useRef<{ prompt: DocumentPrompt; toolId: string | null } | null>(null);
  useEffect(() => {
    if (prompt === null || !isReceipt(prompt)) {
      shownWith.current = null;
      return;
    }
    if (shownWith.current?.prompt !== prompt) {
      shownWith.current = { prompt, toolId };
      return;
    }
    if (receiptOutlived(prompt, shownWith.current.toolId, toolId)) answerPrompt(CANCELLED);
  }, [prompt, toolId]);
}

function PromptBody({ prompt }: { prompt: DocumentPrompt }) {
  const checklist = prompt.checklist;
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <p className={`text-ui text-text-primary ${checklist === undefined ? '' : 'font-medium'}`}>
        {prompt.message}
      </p>
      {prompt.conclusion !== undefined && (
        <p className="text-ui font-medium text-text-primary">{prompt.conclusion}</p>
      )}
      {prompt.details.length > 0 && (
        <ul className={DETAIL_LIST}>
          {prompt.details.map((line) => (
            <li key={line} className="snap-start text-xs leading-5 text-text-secondary">
              {line}
            </li>
          ))}
        </ul>
      )}
      {checklist !== undefined && (
        <PromptChecklist lines={checklist} footnotes={prompt.footnotes ?? []} />
      )}
      {prompt.spots !== undefined && <PromptSpots docId={prompt.docId} groups={prompt.spots} />}
    </div>
  );
}

export function DocumentPromptStrip() {
  const session = useActiveSession();
  const prompt = useDocumentPromptStore((state) => state.prompt);
  const bytes = session !== null && prompt?.docId === session.id ? session.bytes : null;
  const toolId = useAppStore((state) => state.activeToolId);
  useCloseWhenDocumentChanges(prompt, bytes);
  useCloseReceiptOnToolChange(prompt, toolId);
  if (prompt === null || session === null || prompt.docId !== session.id) return null;

  return (
    <div
      role="status"
      className="flex shrink-0 flex-wrap items-start gap-3 border-b border-armory-border bg-armory-surface px-4 py-2"
    >
      <PromptBody prompt={prompt} />
      <div className="flex shrink-0 gap-2">
        {prompt.choices.map((choice) => (
          <button
            key={choice.id}
            type="button"
            onClick={() => answerPrompt(choice.id)}
            className={`rounded-md px-3 py-1.5 text-ui font-medium transition-colors duration-150 ${CHOICE_STYLES[choice.variant]}`}
          >
            {choice.label}
          </button>
        ))}
      </div>
    </div>
  );
}
