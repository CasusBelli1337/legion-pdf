/**
 * The selection menu, held back while the Highlight quick tool is armed.
 *
 * In highlight mode a finished selection is highlighted the moment the mouse
 * comes up (src/features/markup/highlight-mode.ts), so a menu offering Copy /
 * Highlight / Redact over it would only get in the way. The viewer still opens
 * the slot on the same gestures; this answers by closing straight away.
 */

import { useEffect } from 'react';
import type { SelectionMenuSlotProps } from '../../components/viewer/selection-menu-slot';
import { selectionMenuSuppressed, useMarkupTool } from '../markup/markup-tool';
import { SelectionMenu } from './selection-menu';

export function GatedSelectionMenu(props: SelectionMenuSlotProps) {
  const suppressed = useMarkupTool((state) => selectionMenuSuppressed(state.armed));
  const { onClose } = props;

  useEffect(() => {
    if (suppressed) onClose?.();
  }, [onClose, suppressed]);

  return suppressed ? null : <SelectionMenu {...props} />;
}
