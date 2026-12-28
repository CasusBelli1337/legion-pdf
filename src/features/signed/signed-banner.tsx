/**
 * The notice above a digitally signed document. A signature made with a
 * certificate only holds for the exact file that was signed, and nothing on
 * the page says so – so this strip does, from the moment the file opens, and
 * again once a change has taken the signature out. It is part of the document
 * column: it pushes the page down and never covers it.
 */

import { FileSignature, X } from 'lucide-react';
import { useActiveSession } from '@renderer/app/store';
import { removedBanner, signedNotice } from './signed-messages';
import { dismissNotice, useSignedStore } from './signed-store';
import type { NoticeKind } from './signed-store';
import { useSignatureStatus } from './use-signature-status';

interface StripProps {
  docId: string;
  kind: NoticeKind;
  text: string;
}

function Strip({ docId, kind, text }: StripProps) {
  return (
    <div
      role="status"
      className="flex shrink-0 items-start gap-3 border-b border-warning/40 bg-armory-elevated px-4 py-2"
    >
      <FileSignature className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-sm leading-snug text-text-primary">{text}</p>
      <button
        type="button"
        aria-label="Hide this notice"
        title="Hide this notice. Document properties keeps showing it."
        onClick={() => dismissNotice(docId, kind)}
        className="shrink-0 rounded-md p-1 text-text-muted transition-colors duration-150 hover:bg-armory-interactive hover:text-text-primary"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

export function SignedBanner() {
  const session = useActiveSession();
  const status = useSignatureStatus(session);
  const dismissed = useSignedStore((state) =>
    session === null ? undefined : state.dismissed[session.id]
  );
  if (session === null || status === null || status === 'unknown') return null;
  if (status.signatures.length > 0) {
    if (dismissed === 'signed') return null;
    return <Strip docId={session.id} kind="signed" text={signedNotice(status.signatures)} />;
  }
  if (status.removed === null || dismissed === 'removed') return null;
  return <Strip docId={session.id} kind="removed" text={removedBanner(status.removed, session)} />;
}
