/**
 * What a tool panel shows with no document open: what the tool would do, and
 * the button that opens a PDF to do it on. One sentence and one button, the
 * same in every panel – and the button sits where every panel's main button
 * sits, full width in the action bar at the foot of the pane.
 */

import { FileText, FolderOpen } from 'lucide-react';
import { Button, PanelActions, PanelState } from '@renderer/components/panel';
import { openDialog } from '../document-actions';

/** `job` finishes "Open a PDF to …": "stamp Bates numbers on its pages". */
export function NoDocumentState({ job }: { job: string }) {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <div className="flex-1">
        <PanelState icon={FileText} title="No document open">
          {`Open a PDF to ${job}.`}
        </PanelState>
      </div>
      <PanelActions>
        <Button kind="primary" icon={FolderOpen} onClick={() => void openDialog()}>
          Open a PDF
        </Button>
      </PanelActions>
    </div>
  );
}
