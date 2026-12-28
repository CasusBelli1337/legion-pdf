/**
 * The signature waiting to be clicked onto the page. It lives in a store, not
 * in the panel, so the tool lock (`app/shell/tool-lock.ts`) can see it: one
 * click places one signature and puts it away, unless the attorney kept the
 * tool on (double-click the signature), in which case every click places
 * another copy until Esc, Select or another tool. Arming a signature puts the
 * other on-page tools away, so a click on the page does exactly one thing.
 */

import { create } from 'zustand';
import type { SignatureAsset } from '@shared/types';
import { disarmMarkupTool } from '@renderer/features/markup/markup-tool';
import { disarmTextTool } from '@renderer/features/stamps/panel-request';

interface SignatureArmState {
  armed: SignatureAsset | null;
}

export const useSignatureArm = create<SignatureArmState>(() => ({ armed: null }));

export function armSignature(signature: SignatureAsset | null): void {
  if (signature !== null) {
    disarmMarkupTool();
    disarmTextTool();
  }
  useSignatureArm.setState({ armed: signature });
}

export function disarmSignature(): void {
  if (useSignatureArm.getState().armed !== null) useSignatureArm.setState({ armed: null });
}

export function isSignatureArmed(): boolean {
  return useSignatureArm.getState().armed !== null;
}
