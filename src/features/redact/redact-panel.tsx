/**
 * Redaction (F-8). Mark what has to go, then destroy it: the marked pages are
 * rebuilt from a 300 DPI picture with the marks burned into the pixels, and the
 * saved file is re-opened and counted to prove the MARKED copies are gone
 * before the attorney is ever told it worked.
 */

import { useActiveSession } from '@renderer/app/store';
import { NoDocumentState } from '@renderer/app/shell/no-document-state';
import { ScanNoticeView } from '@renderer/app/shell/scan-notice';
import {
  isWholeScan,
  useTextCoverage,
  type TextCoverageState,
} from '@renderer/lib/use-text-coverage';
import { PanelActions, PanelBody, PanelSection } from '@renderer/components/panel';
import {
  applyButtonLabel,
  DESTRUCTION_WARNING,
  failureText,
  markAllLabel,
  markSummary,
  SAVE_AS_NOTICE,
  SEARCHABLE_HINT,
  SEARCHABLE_LABEL,
  searchSummary,
} from './redact-messages';
import {
  ActionButton,
  CheckboxRow,
  ErrorNotice,
  MarkList,
  PanelNotice,
  RunProgress,
  SearchBox,
  StatusLine,
  WarningNotice,
} from './redact-panel-views';
import { useDrawnBoxNote } from './drawn-box-note';
import { RedactionReport } from './redact-report';
import { SearchFindingsView } from './search-findings-view';
import { useRedaction } from './use-redaction';
import type { RedactionController } from './use-redaction';
import { countMarks } from '@shared/redaction-count';
import { PRODUCT_NAME } from '@shared/product';
import type { DocumentSession } from '@shared/types';

interface SectionProps {
  redaction: RedactionController;
}

/** What a scan means for Redact; drawn boxes still work on it. */
const SCAN_EFFECT = 'a search finds nothing on them – draw boxes over what must go instead';

/** On a document that is all scan, the search gives way to this: what to do instead. */
const WHOLE_SCAN_EFFECT = 'a search finds nothing to mark – draw a box over what must go';

/** The fallback when a run failed without naming a cause. Never a soft one. */
const NOTHING_NAMED = {
  survivingStrings: [],
  textInMarkedAreas: [],
  pagesStillCarryingText: [],
};

function DrawButton({ redaction }: SectionProps) {
  return (
    <ActionButton
      label={redaction.drawing ? 'Stop drawing boxes' : 'Draw a box on the page'}
      variant={redaction.drawing ? 'primary' : 'quiet'}
      disabled={redaction.busy}
      onClick={() => redaction.setDrawing(!redaction.drawing)}
    />
  );
}

function SearchArea({ redaction }: SectionProps) {
  const { search } = redaction;
  return (
    <>
      <SearchBox
        query={search.query}
        onQuery={search.setQuery}
        onSearch={search.run}
        searching={search.searching}
        disabled={redaction.busy}
      />
      <PanelNotice>{searchSummary(search.matches, search.searched)}</PanelNotice>
      {search.matches.length > 0 && (
        <ActionButton
          label={markAllLabel(search.matches)}
          variant="quiet"
          disabled={redaction.busy}
          onClick={redaction.markAllMatches}
        />
      )}
      <SearchFindingsView
        findings={search.findings}
        disabled={redaction.busy}
        onMark={search.markRelated}
        onShow={search.showRelated}
      />
      {search.error !== null && <ErrorNotice message={search.error} />}
    </>
  );
}

/**
 * Draw a box, or search. On a document that is all scan a search finds
 * nothing, so the search box gives way to the notice that says so and offers
 * the two ways that do work: drawing a box, and recognizing the text first.
 */
function MarkingSection({ redaction, coverage }: SectionProps & { coverage: TextCoverageState }) {
  const wholeScan = isWholeScan(coverage);
  return (
    <PanelSection>
      {wholeScan ? (
        <ScanNoticeView
          coverage={coverage}
          effect={WHOLE_SCAN_EFFECT}
          scope="whole"
          extra={<DrawButton redaction={redaction} />}
        />
      ) : (
        <DrawButton redaction={redaction} />
      )}
      <PanelNotice>
        {redaction.drawing
          ? 'Drag across the page to mark a region. Drag a mark to move it, drag a corner to resize, press Delete to delete it.'
          : 'Marks are reversible until you apply them.'}
      </PanelNotice>
      {!wholeScan && <SearchArea redaction={redaction} />}
    </PanelSection>
  );
}

function MarksSection({ redaction }: SectionProps) {
  const partWords = useDrawnBoxNote(redaction.marks);
  return (
    <PanelSection>
      <StatusLine label={markSummary(countMarks(redaction.marks))} tone="idle" />
      {partWords !== null && <WarningNotice>{partWords}</WarningNotice>}
      <MarkList
        marks={redaction.marks}
        selectedId={redaction.selectedId}
        onSelect={redaction.selectMark}
        onRemove={redaction.removeBoxes}
        disabled={redaction.busy}
      />
      {redaction.marks.length > 0 && (
        <ActionButton
          label="Delete every mark"
          variant="quiet"
          disabled={redaction.busy}
          onClick={redaction.clearMarks}
        />
      )}
    </PanelSection>
  );
}

function ApplySection({ redaction }: SectionProps) {
  return (
    <PanelSection>
      <CheckboxRow
        label={SEARCHABLE_LABEL}
        hint={SEARCHABLE_HINT}
        checked={redaction.reOcr}
        disabled={redaction.busy}
        onChange={redaction.setReOcr}
      />
      <PanelNotice>{SAVE_AS_NOTICE}</PanelNotice>
    </PanelSection>
  );
}

/** Pinned to the foot of the pane: the warning, then the one button that destroys. */
function ApplyActions({ redaction }: SectionProps) {
  return (
    <PanelActions status={<WarningNotice>{DESTRUCTION_WARNING}</WarningNotice>}>
      <ActionButton
        label={applyButtonLabel(countMarks(redaction.marks))}
        variant="danger"
        disabled={redaction.busy || redaction.marks.length === 0}
        onClick={redaction.apply}
      />
    </PanelActions>
  );
}

function RunningView({ redaction }: SectionProps) {
  return (
    <>
      <StatusLine label="Destroying the marked content" tone="busy" />
      <RunProgress event={redaction.run.state.progress} />
      <PanelNotice>
        Each marked page is being photographed at 300 dots per inch, blacked out, and rebuilt from
        that picture. Nothing is saved until the check at the end passes.
      </PanelNotice>
    </>
  );
}

function DoneView({ redaction }: SectionProps) {
  const { receipt, resultDocId, sourceDocId } = redaction.run.state;
  return (
    <>
      {receipt !== null && (
        <RedactionReport receipt={receipt} resultDocId={resultDocId} sourceDocId={sourceDocId} />
      )}
    </>
  );
}

/** Pinned: under a long receipt on a small screen the way on was out of sight. */
function DoneActions({ redaction }: SectionProps) {
  return (
    <PanelActions>
      <ActionButton label="Mark something else" onClick={redaction.run.reset} />
    </PanelActions>
  );
}

function FailedView({ redaction }: SectionProps) {
  return (
    <>
      <StatusLine label="Redaction not applied" tone="idle" />
      <ErrorNotice message={redaction.run.state.error ?? failureText(NOTHING_NAMED)} />
      <PanelNotice>
        {`Your document was not changed. Nothing is handed over unless ${PRODUCT_NAME} can prove ` +
          'the marked text is gone from the saved file.'}
      </PanelNotice>
      <ActionButton label="Back to the marks" onClick={redaction.run.reset} />
    </>
  );
}

const VIEWS = {
  running: RunningView,
  done: DoneView,
  failed: FailedView,
} as const;

function IdleView({ redaction, coverage }: SectionProps & { coverage: TextCoverageState }) {
  return (
    <>
      {/* Some pages scans: said once at the top. All of it: said where the search was. */}
      <ScanNoticeView coverage={coverage} effect={SCAN_EFFECT} scope="part" />
      <MarkingSection redaction={redaction} coverage={coverage} />
      <MarksSection redaction={redaction} />
      <ApplySection redaction={redaction} />
    </>
  );
}

/** Keyed off the document in front: the text check belongs to that document's bytes. */
function RedactBody({ session, redaction }: SectionProps & { session: DocumentSession }) {
  const coverage = useTextCoverage(session);
  const { phase } = redaction.run.state;
  const View = phase === 'idle' ? null : VIEWS[phase];
  const Actions = phase === 'idle' ? ApplyActions : phase === 'done' ? DoneActions : null;
  return (
    <PanelBody actions={Actions === null ? undefined : <Actions redaction={redaction} />}>
      {View === null ? (
        <IdleView redaction={redaction} coverage={coverage} />
      ) : (
        <View redaction={redaction} />
      )}
    </PanelBody>
  );
}

export function RedactPanel() {
  const session = useActiveSession();
  const redaction = useRedaction();

  if (session === null) {
    return <NoDocumentState job="mark and destroy content in it" />;
  }
  return <RedactBody session={session} redaction={redaction} />;
}
