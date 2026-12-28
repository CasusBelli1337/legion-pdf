/**
 * The footer's "what a click does right now" line. Renders nothing when idle.
 * A tool kept on wears the same lock as its button and says it stays on.
 */

import { useMarkupTool } from '@renderer/features/markup/markup-tool';
import { useSignatureArm } from '@renderer/features/signature/signature-arm';
import { usePanelRequest } from '@renderer/features/stamps/panel-request';
import { armedToolHint, onPageToolId } from './armed-tool';
import { ToolLockMark } from './quick-button';
import { useLockedTool } from './tool-lock';

export function ArmedToolHint() {
  const markup = useMarkupTool((state) => state.armed);
  const text = usePanelRequest((state) => state.armed);
  const signature = useSignatureArm((state) => state.armed !== null);
  const lockedId = useLockedTool();
  const locked = lockedId !== null && lockedId === onPageToolId(markup, text, signature);
  const hint = armedToolHint(markup, text, locked, signature);
  if (hint === null) return null;
  return (
    <span className="flex min-w-0 shrink items-center gap-1.5 rounded-sm bg-brand-500/15 px-2 py-0.5">
      {locked ? (
        <ToolLockMark className="shrink-0 text-brand-300" />
      ) : (
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500" />
      )}
      <span className="truncate text-xs font-medium text-text-primary">{hint}</span>
    </span>
  );
}
