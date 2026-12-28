/**
 * Placed e-signature fields, kept on the page when the E-signatures panel is
 * shut. They are never part of this file – they leave with the request or the
 * fillable copy – so they are drawn as waiting, without handles
 * (the same rule as redact/use-pending-marks.ts).
 */

import type { PageOverlayContext } from '@renderer/components/viewer';
import { highestOf } from '@renderer/features/stamps/highest-of';
import { WaitingLabel } from '@renderer/features/stamps/waiting-label';
import { FIELD_TITLES } from './field-geometry';
import type { RequestField, RequestSigner } from './request-store';
import { accentForSigner, signerNameOf } from './signer-colors';

const WAITING_LABEL = 'E-signature fields – not sent yet';

interface WaitingFieldsProps {
  context: PageOverlayContext;
  signers: readonly RequestSigner[];
  fields: readonly RequestField[];
}

export function WaitingFields({ context, signers, fields }: WaitingFieldsProps) {
  const drawn = fields
    .filter((field) => field.page === context.page)
    .map((field) => ({ field, ...context.toLocalBox(field.rect) }));
  const highest = highestOf(drawn);
  if (highest === null) return null;
  return (
    <>
      {drawn.map(({ field, left, top, width, height }) => {
        const accent = accentForSigner(signers, field.signerId);
        return (
          <div
            key={field.id}
            className={`absolute overflow-hidden border border-dashed ${accent.box}`}
            style={{
              left: `${left}px`,
              top: `${top}px`,
              width: `${width}px`,
              height: `${height}px`,
            }}
          >
            <span className={`block truncate px-1 text-xs leading-tight ${accent.text}`}>
              {FIELD_TITLES[field.kind]} · {signerNameOf(signers, field.signerId)}
            </span>
          </div>
        );
      })}
      <WaitingLabel at={highest} text={WAITING_LABEL} />
    </>
  );
}
