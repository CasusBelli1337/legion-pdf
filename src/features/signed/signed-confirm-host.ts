/**
 * Mounting the signed-document question from outside React. The op runners and
 * the save flow are plain functions, and the question has to appear whichever
 * panel is open, so the dialog gets its own root on the document body – the
 * same shape as the redaction and signature-flatten confirm hosts. Loaded
 * lazily by the gate: a document with no signature never pulls React DOM in.
 */

import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { SignatureRemoval } from '@shared/signed-pdf';
import { SignedConfirm } from './signed-confirm';
import type { SignedChoice } from './signed-confirm';
import type { SignedAsk } from './signed-messages';

const HOST_ID = 'signed-confirm';

export function askAboutSignature(
  ask: SignedAsk,
  removal: SignatureRemoval
): Promise<SignedChoice> {
  const host = document.createElement('div');
  host.id = HOST_ID;
  document.body.append(host);
  const root = createRoot(host);
  return new Promise<SignedChoice>((resolve) => {
    let answered = false;
    const onChoice = (choice: SignedChoice): void => {
      // Answered once: a second click on a stale render settles nothing.
      if (answered) return;
      answered = true;
      resolve(choice);
      // Deferred: React refuses a synchronous unmount from inside its own commit.
      queueMicrotask(() => {
        root.unmount();
        host.remove();
      });
    };
    root.render(createElement(SignedConfirm, { ask, removal, onChoice }));
  });
}
