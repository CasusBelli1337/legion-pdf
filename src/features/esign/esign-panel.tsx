/**
 * E-Sign — the dock panel: assemble a signature request (who signs, which
 * boxes are theirs), send it out for hosted signing, watch who has signed,
 * and export a fillable copy for Acrobat holdouts.
 *
 * An install with no signing service connected cannot send anything, so it
 * sees `NotInThisVersion` instead: what is missing, two short questions, and
 * what does work here.
 *
 * The body is keyed by document id so switching tabs starts the FORM clean;
 * the request itself lives in the store and survives tool and tab switches.
 */

import { useState } from 'react';
import type { DocumentSession } from '@shared/types';
import { useActiveSession } from '@renderer/app/store';
import { NoDocumentState } from '@renderer/app/shell/no-document-state';
import { PanelBody } from '@renderer/components/panel';
import { ExportSection } from './export-section';
import { NotInThisVersion } from './not-in-this-version';
import { RequestFields } from './request-fields';
import { useEsignFields, useEsignSigners } from './request-store';
import { SendActions, SendSection } from './send-section';
import { useSendForm } from './use-send-form';
import { SettingsSection } from './settings-section';
import { StatusSection } from './status-section';
import { useEsignConfig, type EsignConfig } from './use-esign-config';

function EsignBody({ session, config }: { session: DocumentSession; config: EsignConfig }) {
  const signers = useEsignSigners(session.id);
  const fields = useEsignFields(session.id);
  const send = useSendForm(session, config.mail);
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <PanelBody
      actions={
        <SendActions
          form={send}
          session={session}
          signers={signers}
          fields={fields}
          service={config.service}
        />
      }
    >
      <RequestFields session={session} signers={signers} fields={fields} />
      <SendSection form={send} mail={config.mail} />
      <StatusSection docId={session.id} />
      <ExportSection docId={session.id} signers={signers} fields={fields} />
      <SettingsSection config={config} open={settingsOpen} onToggle={setSettingsOpen} />
    </PanelBody>
  );
}

export function EsignPanel() {
  const session = useActiveSession();
  const config = useEsignConfig();
  // The read takes a moment; showing either panel before it answers would flash the wrong one.
  if (config.isReading) return null;
  if (config.service?.configured === false) {
    return <NotInThisVersion key={session?.id} session={session} config={config} />;
  }
  if (session === null) {
    return <NoDocumentState job="send it out for electronic signatures" />;
  }
  return <EsignBody key={session.id} session={session} config={config} />;
}
