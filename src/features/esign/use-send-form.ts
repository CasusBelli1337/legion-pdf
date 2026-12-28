/**
 * The Send request form's state, held by the E-Sign panel because its two
 * halves sit apart: the fields in the panel body and the Send button with its
 * outcome in the action bar at the foot (`send-section.tsx`).
 */

import { useEffect, useRef, useState } from 'react';
import type { DocumentSession, EsignDelivery, EsignMailStatus, EsignReceipt } from '@shared/types';
import { commitFormValuesFor } from '@renderer/features/forms/save-filling';
import { clearedToCarry } from '@renderer/features/leave/carry-gate';
import { clearedToLeave } from '@renderer/features/redact/leave-guard';
import type { RequestField, RequestSigner } from './request-store';
import { sendRequest, type SendOutcome } from './send-actions';

export interface Draft {
  title: string;
  message: string;
  requesterName: string;
  requesterEmail: string;
}

function defaultTitle(fileName: string): string {
  return fileName.replace(/\.pdf$/i, '');
}

function noteFor(delivery: EsignDelivery, outcome: SendOutcome): string | null {
  if (!outcome.ok) return null;
  if (delivery === 'service') return 'Request sent – Legion Sign emailed each signer their link.';
  if (delivery === 'links') return "Request created – share each signer's link below.";
  if (outcome.emailError !== null) return null;
  const emails = outcome.emailedCount === 1 ? 'email' : 'emails';
  return `Request sent – ${outcome.emailedCount ?? 0} ${emails} went out from your mailbox.`;
}

export interface SendRun {
  busy: boolean;
  error: string | null;
  note: string | null;
  links: EsignReceipt | null;
  send(docId: string, draft: Draft, delivery: EsignDelivery, request: RequestParts): Promise<void>;
}

interface RequestParts {
  signers: readonly RequestSigner[];
  fields: readonly RequestField[];
}

/** One send in flight at a time, and what the last one left behind. */
function useSendRun(): SendRun {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [links, setLinks] = useState<EsignReceipt | null>(null);

  async function send(
    docId: string,
    draft: Draft,
    delivery: EsignDelivery,
    request: RequestParts
  ): Promise<void> {
    if (!(await clearedToLeave(docId, 'esign'))) return;
    // The upload is the document as main holds it: answers typed on the page are
    // written in first, or the signer would get a form without them.
    if (!(await commitFormValuesFor(docId))) return;
    if (!(await clearedToCarry(docId, 'esign'))) return;
    setBusy(true);
    setError(null);
    setNote(null);
    setLinks(null);
    try {
      const outcome = await sendRequest(docId, {
        ...draft,
        delivery,
        signers: [...request.signers],
        fields: [...request.fields],
      });
      if (!outcome.ok) {
        setError(outcome.error);
        return;
      }
      setNote(noteFor(delivery, outcome));
      setError(outcome.emailError);
      if (delivery === 'links') setLinks(outcome.receipt);
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, note, links, send };
}

/** Fills the attorney's email from the relay's from-mailbox, once, if untouched. */
function usePrefillEmail(
  mail: EsignMailStatus | null,
  setDraft: (update: (current: Draft) => Draft) => void
): void {
  const prefilled = useRef(false);
  useEffect(() => {
    if (prefilled.current || mail === null || !mail.configured) return;
    prefilled.current = true;
    setDraft((current) =>
      current.requesterEmail === '' ? { ...current, requesterEmail: mail.from } : current
    );
  }, [mail, setDraft]);
}

export interface SendForm {
  draft: Draft;
  patch(change: Partial<Draft>): void;
  delivery: EsignDelivery;
  setDelivery(delivery: EsignDelivery): void;
  run: SendRun;
}

export function useSendForm(session: DocumentSession, mail: EsignMailStatus | null): SendForm {
  const [draft, setDraft] = useState<Draft>({
    title: defaultTitle(session.fileName),
    message: '',
    requesterName: '',
    requesterEmail: '',
  });
  const [delivery, setDelivery] = useState<EsignDelivery>('service');
  const run = useSendRun();
  usePrefillEmail(mail, setDraft);
  return {
    draft,
    patch: (change) => setDraft((current) => ({ ...current, ...change })),
    delivery,
    setDelivery,
    run,
  };
}
