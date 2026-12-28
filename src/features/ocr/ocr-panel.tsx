/**
 * Recognize text (OCR) (F-7). Finds the pages that are only pictures of words,
 * runs the bundled Tesseract over every CPU core, and writes an invisible text
 * layer so the scan becomes searchable — all on this machine, fully offline.
 *
 * Each phase's one button sits in the action bar at the foot of the pane
 * (`OcrActions`); the views above it say what is going on.
 */

import { useActiveSession } from '@renderer/app/store';
import {
  Notice,
  PanelActions,
  PanelBody,
  PanelSection,
  PanelState,
} from '@renderer/components/panel';
import { FileText } from 'lucide-react';
import { BulkOcrSection } from './bulk-ocr-section';
import { detectSummary, pageLabel, runButtonLabel } from './ocr-messages';
import { useOcr } from './use-ocr';
import type { OcrController } from './use-ocr';
import { WAITING_FOR_MEMORY, isShortOfMemory } from '@shared/ocr-memory';
import { PRODUCT_NAME } from '@shared/product';
import {
  ActionButton,
  ErrorNotice,
  PanelNotice,
  RunProgress,
  RunReceipt,
  StatusLine,
} from './ocr-panel-views';

interface ViewProps {
  controller: OcrController;
}

function CheckingView(_props: ViewProps) {
  return (
    <>
      <StatusLine label="Checking the document" tone="busy" />
      <PanelNotice>Looking for pages that have no text behind the picture.</PanelNotice>
    </>
  );
}

function RunningView({ controller }: ViewProps) {
  // Why it waits, and that it goes on by itself, is on the moving strip at the foot.
  if (controller.state.progress?.phase === WAITING_FOR_MEMORY) {
    return <StatusLine label="Waiting" tone="busy" />;
  }
  return (
    <>
      <StatusLine label="Reading the pages" tone="busy" />
      <PanelNotice>
        This uses as much of your computer as is free. You can keep reading the document while it
        runs.
      </PanelNotice>
    </>
  );
}

function ReadyView({ controller }: ViewProps) {
  const { detected } = controller.state;
  const pages = detected?.pagesNeedingOcr ?? [];
  return (
    <>
      <StatusLine label={pages.length === 0 ? 'Nothing to do' : 'Ready'} tone="idle" />
      <PanelNotice>{detected === null ? '' : detectSummary(detected)}</PanelNotice>
      <PanelNotice>
        Recognition runs on this computer. Nothing is uploaded and no internet connection is needed.
      </PanelNotice>
    </>
  );
}

function DoneView({ controller }: ViewProps) {
  const { detail, detected } = controller.state;
  return (
    <>
      {detail !== null && <RunReceipt detail={detail} />}
      <PanelNotice>{detected === null ? '' : detectSummary(detected)}</PanelNotice>
    </>
  );
}

function CancelledView(_props: ViewProps) {
  return (
    <>
      <StatusLine label="Canceled" tone="idle" />
      <PanelNotice>
        Text recognition was canceled. The document was not changed. The pages already read are kept
        while it stays open, so starting again goes on from there.
      </PanelNotice>
    </>
  );
}

/** Not a failure: the reason, what was kept and what to do are all in the one message. */
function ShortOfMemoryView({ message }: { message: string }) {
  return (
    <>
      <StatusLine label="Not enough free memory" tone="idle" />
      <Notice tone="warning">{message}</Notice>
    </>
  );
}

function FailedView({ controller }: ViewProps) {
  const { error } = controller.state;
  if (error !== null && isShortOfMemory(error)) return <ShortOfMemoryView message={error} />;
  return (
    <>
      <StatusLine label="Recognition failed" tone="idle" />
      <ErrorNotice message={error ?? 'Text recognition could not finish.'} />
      <PanelNotice>
        {`Nothing was changed. Every page has to succeed before ${PRODUCT_NAME} will touch the document.`}
      </PanelNotice>
    </>
  );
}

const VIEWS = {
  checking: CheckingView,
  ready: ReadyView,
  running: RunningView,
  done: DoneView,
  cancelled: CancelledView,
  failed: FailedView,
} as const;

/** The open document's own recognition. Bulk works with no document at all. */
function ActiveDocumentSection({ controller }: ViewProps) {
  const View = VIEWS[controller.state.phase];
  return (
    <PanelSection>
      <View controller={controller} />
    </PanelSection>
  );
}

/** The bar at the foot: the current phase's one button, and the run's movement. */
function OcrActions({ controller }: ViewProps) {
  const { phase, detected, progress, error } = controller.state;
  if (phase === 'checking') return null;
  if (phase === 'running') {
    return (
      <PanelActions status={<RunProgress event={progress} counterOf={pageLabel} />}>
        <ActionButton label="Cancel" variant="quiet" onClick={() => controller.cancel()} />
      </PanelActions>
    );
  }
  if (phase === 'ready') {
    const pages = detected?.pagesNeedingOcr ?? [];
    return (
      <PanelActions>
        <ActionButton
          label={runButtonLabel(detected)}
          disabled={pages.length === 0}
          onClick={() => controller.start(pages)}
        />
      </PanelActions>
    );
  }
  // Only memory was missing: the same pages again, not a second look at the document.
  const goOn = error !== null && isShortOfMemory(error) && detected !== null;
  return (
    <PanelActions>
      <ActionButton
        label={phase === 'failed' ? 'Try again' : 'Check again'}
        variant={phase === 'done' ? 'quiet' : 'primary'}
        onClick={() => (goOn ? controller.start(detected.pagesNeedingOcr) : controller.recheck())}
      />
    </PanelActions>
  );
}

export function OcrPanel() {
  const session = useActiveSession();
  const controller = useOcr(session?.id ?? null);

  return (
    <PanelBody actions={session === null ? undefined : <OcrActions controller={controller} />}>
      {session === null ? (
        <PanelState icon={FileText} title="No document open">
          Open a PDF to check whether its pages carry searchable text – or recognize a whole folder
          of scans below.
        </PanelState>
      ) : (
        <ActiveDocumentSection controller={controller} />
      )}
      <BulkOcrSection />
    </PanelBody>
  );
}
