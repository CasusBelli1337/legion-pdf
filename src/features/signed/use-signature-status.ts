/**
 * The digital-signature state of the document in a tab, read from the main
 * process and tied to the bytes it was read from – so an edit, an undo or a
 * redo re-reads it rather than showing the previous version's answer.
 */

import { useEffect, useState } from 'react';
import type { SignatureStatus } from '@shared/signed-pdf';
import type { DocumentSession } from '@shared/types';

interface ReadFrom {
  bytes: Uint8Array;
  status: SignatureStatus | 'unknown';
}

/** Null while it is being read; 'unknown' when the read failed. */
export function useSignatureStatus(
  session: Pick<DocumentSession, 'id' | 'bytes'> | null
): SignatureStatus | 'unknown' | null {
  const [found, setFound] = useState<ReadFrom | null>(null);
  const id = session?.id ?? null;
  const bytes = session?.bytes ?? null;
  useEffect(() => {
    if (id === null || bytes === null) return;
    let live = true;
    window.librarius.file
      .signatures(id)
      .then((status) => live && setFound({ bytes, status }))
      .catch(() => live && setFound({ bytes, status: 'unknown' }));
    return () => {
      live = false;
    };
  }, [bytes, id]);
  return found !== null && found.bytes === bytes ? found.status : null;
}
