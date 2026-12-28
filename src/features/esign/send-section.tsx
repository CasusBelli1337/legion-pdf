/**
 * Sending the request: what it is called, the covering note, who does the
 * emailing, and the send itself. Validation speaks plain English and happens
 * before anything leaves the machine; the busy button is the movement rule.
 *
 * The form's state lives in `useSendForm`, held by the panel, because its two
 * halves sit apart: the fields in the panel body (`SendSection`) and the Send
 * button with its outcome in the action bar at the foot (`SendActions`).
 */

import { useState } from 'react';
import type {
  DocumentSession,
  EsignDelivery,
  EsignMailStatus,
  EsignServiceStatus,
  EsignSignerLink,
} from '@shared/types';
import { CheckRow, HelpText, PanelActions, TEXTAREA, TYPE } from '@renderer/components/panel';
import {
  ActionButton,
  Field,
  Problem,
  Receipt,
  Section,
  TextField,
} from '@renderer/features/stamps';
import { useCarryAsked } from '@renderer/features/leave/carry-question';
import { CarryChoices, CarryStrip } from '@renderer/features/leave/carry-strip';
import { BusyButton } from './esign-views';
import { sendBlocker } from './send-blocker';
import type { RequestField, RequestSigner } from './request-store';
import type { Draft, SendForm } from './use-send-form';

interface DraftFieldsProps {
  draft: Draft;
  onPatch(change: Partial<Draft>): void;
}

function DraftFields({ draft, onPatch }: DraftFieldsProps) {
  return (
    <>
      <TextField label="Title" value={draft.title} onChange={(title) => onPatch({ title })} />
      <Field label="Message to signers">
        <textarea
          value={draft.message}
          rows={3}
          placeholder="Please sign where indicated."
          onChange={(event) => onPatch({ message: event.target.value })}
          className={`${TEXTAREA} resize-y`}
        />
      </Field>
      <TextField
        label="Your name"
        value={draft.requesterName}
        onChange={(requesterName) => onPatch({ requesterName })}
      />
      <TextField
        label="Your email"
        value={draft.requesterEmail}
        onChange={(requesterEmail) => onPatch({ requesterEmail })}
      />
    </>
  );
}

interface DeliveryChoiceProps {
  delivery: EsignDelivery;
  mailReady: boolean;
  onChange(delivery: EsignDelivery): void;
}

function DeliveryChoice({ delivery, mailReady, onChange }: DeliveryChoiceProps) {
  const options: { value: EsignDelivery; label: string; disabled?: boolean; hint?: string }[] = [
    { value: 'service', label: 'Email links from Legion Sign (recommended)' },
    {
      value: 'outreach',
      label: 'Email from my address (via my mail relay)',
      disabled: !mailReady,
      hint: mailReady ? undefined : 'Connect your mail relay under Settings below to use this.',
    },
    { value: 'links', label: "I'll share the links myself" },
  ];
  return (
    <div className="flex flex-col gap-2" role="radiogroup" aria-label="Who emails the signers">
      {options.map((option) => (
        <CheckRow
          key={option.value}
          radio={{ name: 'esign-delivery' }}
          label={option.label}
          hint={option.hint}
          checked={delivery === option.value}
          disabled={option.disabled}
          onChange={() => onChange(option.value)}
        />
      ))}
    </div>
  );
}

/** Each signer's private link, for the attorney to pass along however they like. */
function SignerLinks({ links }: { links: readonly EsignSignerLink[] }) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  function copy(link: EsignSignerLink): void {
    void navigator.clipboard.writeText(link.url).then(() => setCopiedId(link.id));
  }

  return (
    <div className="flex flex-col gap-1.5">
      {links.map((link) => (
        <div
          key={link.id}
          className="flex items-center gap-2 rounded-md border border-armory-border bg-armory-elevated px-2 py-1.5"
        >
          <div className="min-w-0 flex-1">
            <p className={`truncate ${TYPE.item}`}>{link.name}</p>
            <p className={`truncate font-mono ${TYPE.help}`}>{link.url}</p>
          </div>
          <ActionButton
            label={copiedId === link.id ? 'Copied' : 'Copy link'}
            variant="quiet"
            onClick={() => copy(link)}
          />
        </div>
      ))}
    </div>
  );
}

export function SendSection({ form, mail }: { form: SendForm; mail: EsignMailStatus | null }) {
  return (
    <Section title="Send request">
      <DraftFields draft={form.draft} onPatch={form.patch} />
      <DeliveryChoice
        delivery={form.delivery}
        mailReady={mail?.configured === true}
        onChange={form.setDelivery}
      />
      {form.run.links !== null && <SignerLinks links={form.run.links.signers} />}
    </Section>
  );
}

interface SendActionsProps {
  form: SendForm;
  session: DocumentSession;
  signers: readonly RequestSigner[];
  fields: readonly RequestField[];
  /** Null while the first read is in flight. */
  service: EsignServiceStatus | null;
}

/** The panel's action bar: Send, why it is off, and what the last send left behind. */
export function SendActions({ form, session, signers, fields, service }: SendActionsProps) {
  const { run } = form;
  const blocked = sendBlocker(service, signers, fields);
  const asked = useCarryAsked(session.id);
  const status = (
    <>
      <CarryStrip docId={session.id} />
      {/* While the question is up it is the only thing here: the last send's outcome is not about this one. */}
      {!asked && blocked !== null && !run.busy && <HelpText>{blocked}</HelpText>}
      {!asked && run.error !== null && <Problem message={run.error} />}
      {!asked && run.note !== null && <Receipt message={run.note} />}
    </>
  );
  return (
    <PanelActions status={status}>
      {asked ? (
        <CarryChoices />
      ) : (
        <BusyButton
          label="Send for signature"
          busyLabel="Sending…"
          busy={run.busy}
          disabled={blocked !== null}
          onClick={() => void run.send(session.id, form.draft, form.delivery, { signers, fields })}
        />
      )}
    </PanelActions>
  );
}
