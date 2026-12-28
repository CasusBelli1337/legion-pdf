/**
 * Send feedback: a tool panel in the left pane, so it pushes the document aside
 * like every other tool and never covers it.
 *
 * Privacy is the design, not a footnote: the panel says in one sentence what is
 * sent, shows the literal payload on request (built by the main process with
 * the same function Send uses), and nothing leaves the PC until Send is pressed.
 */

import { BUTTON, PanelActions, PanelBody, PanelSection, TYPE } from '@renderer/components/panel';
import { useEffect, useState } from 'react';
import type { FeedbackPreview } from '@shared/options-feedback';
import { contextOf, sendFeedback, watchFeedbackStatus } from './feedback-actions';
import {
  SENT_ONLY_ON_SEND,
  laterLines,
  resultLine,
  waitingLine,
  whatIsSent,
} from './feedback-copy';
import type { ResultTone } from './feedback-copy';
import { ContactLine, Faces, TopicChips, WordsBox } from './feedback-fields';
import { canSend, draftOf, useFeedbackStore } from './feedback-store';

const PREVIEW_DELAY_MS = 250;

const TONES: Record<ResultTone, string> = {
  good: 'border-success/40 text-text-primary',
  saved: 'border-armory-border-strong text-text-primary',
  problem: 'border-danger/50 text-text-primary',
};

function Heading({ children }: { children: string }) {
  return <h3 className={TYPE.heading}>{children}</h3>;
}

/** Above the Send button, in the bar that never scrolls: where the attorney looks after pressing it. */
function ResultNotice() {
  const result = useFeedbackStore((state) => state.result);
  if (result === null) return null;
  const line = resultLine(result);
  return (
    <p
      role="status"
      className={`rounded-md border bg-armory-elevated p-3 text-ui leading-relaxed ${TONES[line.tone]}`}
    >
      {line.text}
    </p>
  );
}

/** Asks main for the payload whenever the draft changes, but only while it is being looked at. */
function usePreview(isOpen: boolean): FeedbackPreview | null {
  const [preview, setPreview] = useState<FeedbackPreview | null>(null);
  const state = useFeedbackStore();
  const draft = JSON.stringify(draftOf(state));
  useEffect(() => {
    if (!isOpen) return undefined;
    let isCurrent = true;
    const timer = window.setTimeout(() => {
      void window.librarius.feedback
        .preview(draftOf(useFeedbackStore.getState()), contextOf())
        .then((next) => {
          if (isCurrent) setPreview(next);
        })
        .catch(() => undefined);
    }, PREVIEW_DELAY_MS);
    return () => {
      isCurrent = false;
      window.clearTimeout(timer);
    };
  }, [isOpen, draft]);
  return isOpen ? preview : null;
}

function ExactPayload() {
  const [isOpen, setOpen] = useState(false);
  const preview = usePreview(isOpen);
  return (
    <details
      className="text-xs text-text-secondary"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer underline-offset-2 hover:text-text-primary hover:underline">
        See exactly what is sent
      </summary>
      {preview !== null && !preview.ok && <p className="mt-2 text-text-muted">{preview.message}</p>}
      {preview !== null && preview.ok && (
        <>
          <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words rounded-md border border-armory-border bg-armory-base p-2 font-mono text-xs leading-relaxed text-text-primary">
            {JSON.stringify(preview.payload, null, 2)}
          </pre>
          <p className="mt-1 text-text-muted">
            This is the whole message. "id" and "written" are made new when you press Send.
          </p>
        </>
      )}
    </details>
  );
}

function WaitingNotice() {
  const status = useFeedbackStore((state) => state.status);
  const lines = [...laterLines(status), waitingLine(status), status?.problem ?? null].filter(
    (line): line is string => line !== null
  );
  if (lines.length === 0) return null;
  return (
    <div role="status" className="flex flex-col gap-1 text-xs text-text-muted">
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
}

function SendRow() {
  const state = useFeedbackStore();
  return (
    <PanelActions
      status={
        <>
          <ResultNotice />
          <p className={TYPE.help}>
            {state.isSending ? 'Sending your feedback…' : SENT_ONLY_ON_SEND}
          </p>
        </>
      }
    >
      <button
        type="button"
        disabled={!canSend(state)}
        onClick={() => void sendFeedback()}
        className={BUTTON.primary}
      >
        {state.isSending ? 'Sending…' : 'Send'}
      </button>
    </PanelActions>
  );
}

export function FeedbackPanel() {
  const wantsContact = useFeedbackStore((state) => state.wantsContact);
  useEffect(watchFeedbackStatus, []);

  return (
    <PanelBody actions={<SendRow />}>
      <PanelSection>
        <Heading>How is it going?</Heading>
        <Faces />
      </PanelSection>
      <PanelSection>
        <Heading>What is it about?</Heading>
        <TopicChips />
      </PanelSection>
      <WordsBox />
      <ContactLine />
      <p className={TYPE.body}>{whatIsSent(wantsContact)}</p>
      <ExactPayload />
      <WaitingNotice />
    </PanelBody>
  );
}
