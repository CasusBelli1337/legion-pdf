/**
 * Request e-signatures on an install with no signing service: it says plainly
 * that sending is not part of this version, asks whether it should be, and
 * points to the two ways to get a signature that need no service. The settings
 * stay at the foot for someone who does have a service to connect.
 */

import { useState } from 'react';
import type { DocumentSession } from '@shared/types';
import { openStampsTab } from '@renderer/features/stamps/tab-request';
import { Button, HelpText, Notice, PanelBody, PanelSection } from '@renderer/components/panel';
import { ExportSection } from './export-section';
import { InterestQuestions } from './interest-questions';
import { RequestFields } from './request-fields';
import { useEsignFields, useEsignSigners } from './request-store';
import { SettingsSection } from './settings-section';
import type { EsignConfig } from './use-esign-config';

export const NOT_YET_TITLE = 'Not part of this free version yet';
export const NOT_YET =
  'Legion PDF cannot send a document out for signature yet. This may come to Legion ' +
  '(legion.law), our platform for litigators, as part of that platform.';

/** Signers, boxes and the export: everything a fillable copy needs, all on this computer. */
function FillableCopy({ session }: { session: DocumentSession }) {
  const signers = useEsignSigners(session.id);
  const fields = useEsignFields(session.id);
  return (
    <>
      <RequestFields session={session} signers={signers} fields={fields} />
      <ExportSection docId={session.id} signers={signers} fields={fields} />
    </>
  );
}

function WhatWorksNow({ session }: { session: DocumentSession | null }) {
  const hasStarted = useEsignSigners(session?.id ?? null).length > 0;
  const [isOpen, setIsOpen] = useState(hasStarted);
  return (
    <>
      <PanelSection title="What you can do now" help="Both work on this computer and send nothing.">
        <Button onClick={() => openStampsTab('signature')}>Add my own signature</Button>
        <Button disabled={session === null || isOpen} onClick={() => setIsOpen(true)}>
          Make a fillable PDF to sign
        </Button>
        <HelpText>
          {session === null
            ? 'Open a document first to make a fillable PDF of it.'
            : 'The fillable PDF has marked places to sign. You email it, and the signer fills it in with any PDF reader that can sign and sends it back.'}
        </HelpText>
      </PanelSection>
      {isOpen && session !== null && <FillableCopy session={session} />}
    </>
  );
}

interface NotInThisVersionProps {
  session: DocumentSession | null;
  config: EsignConfig;
}

export function NotInThisVersion({ session, config }: NotInThisVersionProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  return (
    <PanelBody>
      <Notice tone="note" title={NOT_YET_TITLE}>
        {NOT_YET}
      </Notice>
      <InterestQuestions />
      <WhatWorksNow session={session} />
      <HelpText>
        If you already have a Legion Sign account, enter its key under Settings to send requests.
      </HelpText>
      <SettingsSection config={config} open={settingsOpen} onToggle={setSettingsOpen} />
    </PanelBody>
  );
}
