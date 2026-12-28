/**
 * One tool at a time. A tool that is armed on the page (Add text, Highlight, a
 * signature) used to stay armed under whatever panel was opened next, so two
 * buttons were lit, the footer named the wrong tool, and a drag meant for the
 * new one drew a text box. Every way to open a panel ends in the same two
 * stores, so the rule is kept there and not in each button.
 */

import { disarmMarkupTool, useMarkupTool } from '@renderer/features/markup/markup-tool';
import { useRedactionStore } from '@renderer/features/redact/redaction-store';
import { disarmSignature, useSignatureArm } from '@renderer/features/signature/signature-arm';
import { disarmTextTool, usePanelRequest } from '@renderer/features/stamps/panel-request';
import { useStampsTabRequest } from '@renderer/features/stamps/tab-request';
import { useAppStore } from '../store';
import { onPageToolId } from './armed-tool';

/** Is any tool armed on the page? Its button is then the one that reads as on. */
export function isPageToolArmed(): boolean {
  const { armed } = useSignatureArm.getState();
  const text = usePanelRequest.getState().armed;
  return onPageToolId(useMarkupTool.getState().armed, text, armed !== null) !== null;
}

/**
 * Puts the text tool away without dropping words being typed. A paragraph open
 * for editing stays open with its tool off; a box being typed in exists only
 * while its tool is on, so that one waits for the attorney to finish it.
 */
function putTextToolAway(): void {
  const { status, setArmed } = usePanelRequest.getState();
  if (status.typing === 'none') disarmTextTool();
  else if (status.typing === 'block') setArmed('off');
}

/** The panel now in front keeps the page tool that is its own, and no other. */
function putOthersAway(own: 'text' | 'signature' | null): void {
  disarmMarkupTool();
  if (own !== 'text') putTextToolAway();
  if (own !== 'signature') disarmSignature();
}

/** Watches the stores that open a tool. Registered once, by the shell. */
export function keepOneToolOn(): () => void {
  const stops = [
    useAppStore.subscribe(({ activeToolId }, previous) => {
      if (activeToolId === null || activeToolId === previous.activeToolId) return;
      // Stamps is five jobs: which one is in front is known once its tab is up.
      if (activeToolId !== 'stamps') putOthersAway(null);
    }),
    useStampsTabRequest.subscribe(({ showing }, previous) => {
      if (showing === null || showing === previous.showing) return;
      putOthersAway(showing === 'text' || showing === 'signature' ? showing : null);
    }),
    useRedactionStore.subscribe(({ drawing }, previous) => {
      if (drawing && !previous.drawing) putOthersAway(null);
    }),
    ...[useMarkupTool, usePanelRequest, useSignatureArm].map((store) =>
      store.subscribe(() => {
        const redaction = useRedactionStore.getState();
        if (redaction.drawing && isPageToolArmed()) redaction.setDrawing(false);
      })
    ),
  ];
  return () => stops.forEach((stop) => stop());
}
