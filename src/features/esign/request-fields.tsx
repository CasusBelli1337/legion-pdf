/**
 * Who signs and where: the signers, the boxes placed for them, and the overlay
 * that draws those boxes on the page. Shared by a request that is sent out and
 * by a fillable copy made on this computer.
 */

import { useState } from 'react';
import type { DocumentSession } from '@shared/types';
import { useViewerApi } from '@renderer/components/viewer';
import { FieldListSection } from './field-list';
import { PlaceFieldsSection } from './place-fields';
import { useEsignStore, type RequestField, type RequestSigner } from './request-store';
import { SignerSection } from './signer-list';
import { useEsignOverlay } from './use-esign-overlay';

interface RequestFieldsProps {
  session: DocumentSession;
  signers: readonly RequestSigner[];
  fields: readonly RequestField[];
}

export function RequestFields({ session, signers, fields }: RequestFieldsProps) {
  const api = useViewerApi();
  const selectedId = useEsignStore((state) => state.selectedFieldId);
  const [chosenSignerId, setChosenSignerId] = useState<string | null>(null);

  // The chip the attorney picked, as long as that signer still exists —
  // otherwise the first signer, so placement always has an owner.
  const activeSignerId = signers.some((signer) => signer.id === chosenSignerId)
    ? chosenSignerId
    : (signers[0]?.id ?? null);

  useEsignOverlay(api, session.id, signers, fields, selectedId, activeSignerId);

  return (
    <>
      <SignerSection docId={session.id} signers={signers} />
      <PlaceFieldsSection
        signers={signers}
        activeSignerId={activeSignerId}
        onChoose={setChosenSignerId}
      />
      <FieldListSection signers={signers} fields={fields} selectedId={selectedId} />
    </>
  );
}
