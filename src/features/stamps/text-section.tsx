/**
 * F-10 add text and whiteout — "whiteout and retype", the pragmatic ninety
 * percent of editing a PDF.
 *
 * The tools themselves live in `TextToolsHost`, outside any panel, so they work
 * with the dock shut. This tab is their remote control: three buttons that arm
 * the same tools the toolbar and the menu arm, a line of instructions, and the
 * standing warning that covering is not redaction. That last one is the
 * difference between a production and a malpractice claim.
 */

import { keyLabel } from '@shared/platform';
import { ScanNotice } from '@renderer/app/shell/scan-notice';
import { PanelBody } from '@renderer/components/panel';
import { useTextPresence } from '@renderer/features/text';
import type { StampSectionProps } from './stamps-panel';
import { ActionButton, Caution, Hint } from './stamp-views';
import {
  requestTextTool,
  usePanelRequest,
  type TextTool,
  type TextToolStatus,
} from './panel-request';
import { requestEditText } from './text-edit-request';

type ArmableTool = Exclude<TextTool, 'off'>;

const TOOLS: readonly { tool: ArmableTool; label: string; armed: string }[] = [
  { tool: 'edit', label: 'Edit text', armed: 'Click on text…' },
  { tool: 'text', label: 'Add text', armed: 'Drawing a box…' },
  { tool: 'cover', label: 'Cover and retype', armed: 'Drag a box…' },
];

function request(tool: ArmableTool): void {
  if (tool === 'edit') requestEditText();
  else requestTextTool(tool);
}

/** `noText`: a scan, where Edit text has nothing to change and the notice above says so. */
function ToolButtons({ tool, noText }: { tool: TextTool; noText: boolean }) {
  return (
    // One per row: "Cover and retype" would break over three lines in a narrow pane.
    <div className="flex flex-col gap-1.5">
      {TOOLS.map((entry) => (
        <ActionButton
          key={entry.tool}
          label={tool === entry.tool ? entry.armed : entry.label}
          variant={tool === entry.tool ? 'primary' : 'quiet'}
          disabled={entry.tool === 'edit' && noText}
          onClick={() => request(entry.tool)}
        />
      ))}
    </div>
  );
}

const WHILE_TYPING: Record<Exclude<TextToolStatus['typing'], 'none'>, string> = {
  block:
    "Change the words in the box on the page. The paragraph re-wraps in the document's own font " +
    `where it can. ${keyLabel('Ctrl+Enter')} applies the change, Esc leaves the text as it was.`,
  box:
    `Type in the box on the page. ${keyLabel('Ctrl+Enter')} places it, Esc throws it away, and the little ` +
    'toolbar beside it sets the font. Leaving it empty just leaves the area blank.',
};

const WHILE_ARMED: Record<ArmableTool, string> = {
  edit: 'Every paragraph you can edit is outlined with gray dashes. Click one to change its words.',
  text: 'Draw a box on the page and type. The text is set in the box you draw.',
  cover:
    'Drag a box over the words to replace. Legion PDF blanks the area, removes the text under ' +
    'it, and opens a cursor there so you can type the replacement.',
};

function Instructions({ tool, status }: { tool: TextTool; status: TextToolStatus }) {
  if (status.typing !== 'none') return <Hint>{WHILE_TYPING[status.typing]}</Hint>;
  if (tool === 'off') return null;
  return (
    <>
      <Hint>{WHILE_ARMED[tool]}</Hint>
      {tool === 'edit' && status.note !== null && <Hint>{status.note}</Hint>}
    </>
  );
}

export function TextSection({ session }: StampSectionProps) {
  const tool = usePanelRequest((state) => state.armed);
  const status = usePanelRequest((state) => state.status);
  const noText = useTextPresence(session.bytes) === 'none';

  return (
    <PanelBody>
      <ScanNotice
        session={session}
        effect="Edit text cannot change the words on them – Add text and Cover and retype still work"
      />
      <ToolButtons tool={tool} noText={noText} />
      <Instructions tool={tool} status={status} />
      <Caution>
        Covering removes the words under the box from the file, not just from view, including any
        hidden copy kept for screen readers. A scanned picture is only covered. Use Redact for
        anything that must be provably gone.
      </Caution>
    </PanelBody>
  );
}
