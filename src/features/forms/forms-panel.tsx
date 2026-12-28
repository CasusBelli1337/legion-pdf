/**
 * The Forms dock panel: says whether the open document is a fillable form,
 * how many answers are typed but not yet in the file, and offers to write
 * them now. Filling itself happens ON the page — click a field and type —
 * and answers are committed automatically by every save and print.
 */

import { useState } from 'react';
import { FormInput, Type } from 'lucide-react';
import { NoDocumentState } from '@renderer/app/shell/no-document-state';
import { useActiveSession, useAppStore } from '@renderer/app/store';
import { openStamps } from '@renderer/app/tool-actions';
import { toolTitle } from '@renderer/app/tool-catalog';
import {
  Button,
  PanelActions,
  PanelBody,
  PanelState,
  PanelText,
  TYPE,
  Working,
} from '@renderer/components/panel';
import { countOf } from '@shared/plural';
import { useFormFieldCount, usePendingFormEditCount } from './form-store';
import { commitFormValuesFor } from './save-filling';

function StatusLine({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="h-2 w-2 shrink-0 rounded-full bg-text-muted" />
      <span className={TYPE.item}>{label}</span>
    </div>
  );
}

function fieldSummary(count: number): string {
  const fields = count === 1 ? 'fillable field' : 'fillable fields';
  return `This document has ${count} ${fields}. Click any field on the page and type; use Tab to move to the next one.`;
}

/** The action bar while answers wait: writing them in is the panel's one action. */
function PendingActions({ docId, pending }: { docId: string; pending: number }) {
  const [writing, setWriting] = useState(false);
  const answers = pending === 1 ? 'answer is' : 'answers are';

  async function writeNow(): Promise<void> {
    setWriting(true);
    try {
      if (await commitFormValuesFor(docId)) {
        useAppStore.getState().setNotice('The form answers are now part of the document.');
      }
    } finally {
      setWriting(false);
    }
  }

  return (
    <PanelActions
      status={
        <p className={TYPE.help}>
          {`${pending} ${answers} on the page but not in the file yet. Saving or printing writes them in automatically.`}
        </p>
      }
    >
      <Button kind="primary" onClick={() => void writeNow()} disabled={writing}>
        {writing ? 'Writing answers…' : 'Write answers into the document'}
      </Button>
    </PanelActions>
  );
}

/** A scan or a plain PDF: nothing to fill, and the tool that can type on it instead. */
function NoFields() {
  const addText = toolTitle('add-text');
  return (
    <PanelState
      icon={FormInput}
      title="No form fields"
      action={
        <Button kind="secondary" icon={Type} onClick={() => openStamps('text')}>
          {addText}
        </Button>
      }
    >
      {`This document has no fillable form fields. A court form that is only a scan can still be filled with ${addText}.`}
    </PanelState>
  );
}

function DocumentSection({ docId }: { docId: string }) {
  const fieldCount = useFormFieldCount(docId);
  const pending = usePendingFormEditCount(docId);

  if (fieldCount === null) {
    return (
      <div className="p-4">
        <Working phase="Looking for fillable form fields…" percent={null} />
      </div>
    );
  }
  if (fieldCount === 0) return <NoFields />;
  return (
    <PanelBody
      actions={pending > 0 ? <PendingActions docId={docId} pending={pending} /> : undefined}
    >
      <StatusLine
        label={
          pending === 0
            ? `${countOf(fieldCount, 'fillable field')} – every answer is saved in the file`
            : `${pending} unsaved ${pending === 1 ? 'answer' : 'answers'}`
        }
      />
      <PanelText>{fieldSummary(fieldCount)}</PanelText>
    </PanelBody>
  );
}

export function FormsPanel() {
  const session = useActiveSession();
  if (session === null) return <NoDocumentState job="fill in a court form" />;
  return <DocumentSection docId={session.id} />;
}
