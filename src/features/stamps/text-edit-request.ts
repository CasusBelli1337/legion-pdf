/**
 * Asking for Edit text – from the toolbar, All tools, the quick-tools bar,
 * Ctrl+E or the Text tab. On a document with words it arms the tool exactly as
 * `requestTextTool` does. On a scan it does not arm: there are no words to
 * change, so it opens Add or cover text instead, where the scan notice says
 * why, offers Recognize text (OCR), and Cover and retype is one click away.
 *
 * The answer is read when the document comes in front (`useTextPresenceCheck`
 * in the text tools host), so this decides at once and the double-click that
 * keeps the tool on still finds it armed. Until the answer is in, the tool
 * arms: a page with nothing on it says so for itself.
 */

import { useAppStore } from '@renderer/app/store';
import { textPresenceOf } from '@renderer/features/text/text-presence';
import { requestTextTool, usePanelRequest } from './panel-request';
import { openStampsTab, useStampsTabRequest } from './tab-request';

/** Whether Edit text, asked for now, would find nothing to edit in the document in front. */
export function editFindsNoText(): boolean {
  const { sessions, activeId } = useAppStore.getState();
  const session = sessions.find((item) => item.id === activeId);
  return session !== undefined && textPresenceOf(session.bytes) === 'none';
}

/** Shows Add or cover text, whose scan notice explains; never shuts it if it is already up. */
function explainScan(): void {
  if (useStampsTabRequest.getState().showing !== 'text') openStampsTab('text');
}

export function requestEditText(): void {
  const putAway = usePanelRequest.getState().armed === 'edit';
  if (!putAway && editFindsNoText()) explainScan();
  else requestTextTool('edit');
}
