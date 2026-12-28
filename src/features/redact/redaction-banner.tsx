/**
 * The banner that stays up while marks are waiting – "not applied yet" is the
 * dangerous state, because a black box on screen looks exactly like a finished
 * redaction (the Manafort filing). It sits above the page in the document
 * column and pushes the page down; it never covers it. It shows whether or not
 * the Redact panel is open, counts the marks live, and turns into the progress
 * readout while a run is going.
 */

import { BUTTON } from '@renderer/components/panel';
import { AlertTriangle } from 'lucide-react';
import { countMarks } from '@shared/redaction-count';
import { useActiveSession, useAppStore } from '@renderer/app/store';
import { confirmAndApply } from './confirm-apply';
import { pendingMarksWaiting, STILL_IN_FILE } from './exit-messages';
import { RunProgress } from './redact-panel-views';
import { useRedactionStore } from './redaction-store';
import { useRedactApply } from './use-redact-apply';

const REDACT_TOOL_ID = 'redact';

function openRedactPanel(): void {
  useAppStore.getState().setActiveTool(REDACT_TOOL_ID);
}

async function applyFromBanner(docId: string): Promise<void> {
  // The panel is where the progress and the report live, so it opens once the
  // attorney has confirmed – never before, so Cancel changes nothing at all.
  if (await confirmAndApply(docId)) openRedactPanel();
}

const STRIP = 'flex shrink-0 items-center gap-3 border-b px-4 py-2';

function Running() {
  const run = useRedactApply();
  return (
    <div role="status" className={`${STRIP} border-armory-border bg-armory-surface`}>
      <span className="shrink-0 text-ui font-medium text-text-primary">Redacting</span>
      <div className="min-w-0 flex-1">
        <RunProgress event={run.state.progress} />
      </div>
    </div>
  );
}

function Pending({ docId, count }: { docId: string; count: number }) {
  return (
    <div role="alert" className={`${STRIP} border-warning/40 bg-armory-elevated`}>
      <AlertTriangle className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-ui text-text-primary">
        <span className="font-semibold">{pendingMarksWaiting(count)}</span> {STILL_IN_FILE}
      </p>
      <button type="button" onClick={openRedactPanel} className={BUTTON.secondary}>
        Review
      </button>
      <button type="button" onClick={() => void applyFromBanner(docId)} className={BUTTON.danger}>
        Apply
      </button>
    </div>
  );
}

export function RedactionBanner() {
  const session = useActiveSession();
  const markedDocId = useRedactionStore((state) => state.docId);
  const count = useRedactionStore((state) => countMarks(state.marks));
  const running = useRedactionStore(
    (state) => state.run.phase === 'running' && state.run.sourceDocId === session?.id
  );
  if (session === null) return null;
  if (running) return <Running />;
  if (markedDocId !== session.id || count === 0) return null;
  return <Pending docId={session.id} count={count} />;
}
