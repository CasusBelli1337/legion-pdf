/**
 * Edit, on the toolbar where an attorney will find it, and spelled out: an
 * icon alone did not say what it does. Pressing it arms the Edit text tool —
 * every editable paragraph is outlined on the page, and a click opens one —
 * without opening any side panel, so the document stays exactly where it is.
 * Pressing it again puts the tool away. Its pressed state follows the tool
 * however it was armed (this button, the Text tab, or the Edit menu).
 */

import { TextCursorInput } from 'lucide-react';
import { useArmedTextTool } from '@renderer/features/stamps/panel-request';
import { requestEditText } from '@renderer/features/stamps/text-edit-request';
import { useActiveSession } from '../../store';
import { ToolLockBadge } from '../quick-button';
import { lockableClick, useLockedTool } from '../tool-lock';
import { toolShortTitle, toolTitle, withShortcut } from '../../tool-catalog';
import { TOOLBAR_LABELLED, TOOLBAR_PRESSED } from './toolbar-classes';

export function EditTextButton() {
  const hasDocument = useActiveSession() !== null;
  const isArmed = useArmedTextTool() === 'edit';
  const isLocked = useLockedTool() === 'edit-text';
  const click = lockableClick('edit-text', requestEditText, () => isArmed);
  return (
    <button
      type="button"
      className={`relative ${TOOLBAR_LABELLED} ${isArmed ? TOOLBAR_PRESSED : ''}`}
      disabled={!hasDocument}
      onClick={click.onClick}
      onDoubleClick={click.onDoubleClick}
      aria-label={isLocked ? `${toolTitle('edit-text')} – kept on` : toolTitle('edit-text')}
      aria-pressed={isArmed}
      {...withShortcut(
        `${toolTitle('edit-text')} – click any outlined paragraph on the page to change its words`,
        'edit-text'
      )}
    >
      <TextCursorInput size={15} aria-hidden />
      {toolShortTitle('edit-text')}
      {isLocked && <ToolLockBadge />}
    </button>
  );
}
