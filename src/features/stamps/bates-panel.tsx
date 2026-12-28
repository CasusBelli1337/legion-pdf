/**
 * F-3 Bates Numbering — the dock panel.
 *
 * Two things stand between the attorney and a mis-numbered production: the
 * exact first and last string, shown before anything is applied, and a live
 * preview drawn on the real pages in the real corner. Both come from the same
 * arithmetic the main process will run (./bates-preview).
 *
 * The body is keyed by document id, so switching tabs starts a clean form
 * instead of carrying another file's page numbers.
 */

import { useEffect, useMemo, useState } from 'react';
import type { DocumentSession } from '@shared/types';
import { useViewerApi, type PageOverlayRenderer } from '@renderer/components/viewer';
import { useActiveSession } from '@renderer/app/store';
import { LONG_JOBS, clearedForLongJob } from '@renderer/features/organize/long-job';
import { BatesFields } from './bates-form';
import { repeatsAhead, runFromForm } from './bates-history';
import { useBatesHistory } from './bates-history-store';
import { BatesContinue, BatesHistoryList, BatesOverlap } from './bates-history-view';
import {
  batesLabelAt,
  batesReceipt,
  previewBates,
  toBatesOptions,
  type BatesForm,
} from './bates-preview';
import { CornerMark } from './mark-preview';
import { parsePageRange } from './page-range';
import { rememberBates, startingBatesForm } from './stamp-settings';
import { NoDocumentState } from '@renderer/app/shell/no-document-state';
import { PanelBody, TYPE } from '@renderer/components/panel';
import { ActionButton, Hint, StampActions } from './stamp-views';
import { useMarkOverlay } from './use-mark-overlay';
import { usePreviewShown } from './use-preview-shown';
import { useStampRunner, type StampRunner } from './use-stamp-runner';

const OVERLAY_ID = 'bates-preview';

function BatesReadout({ first, last, summary }: { first: string; last: string; summary: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-md border border-armory-border bg-armory-elevated p-3">
      <span className={TYPE.label}>First page</span>
      <span className={`font-mono ${TYPE.item}`}>{first}</span>
      <span className={`mt-1 ${TYPE.label}`}>Last page</span>
      <span className={`font-mono ${TYPE.item}`}>{last}</span>
      <span className={`mt-1 ${TYPE.help}`}>{summary}</span>
    </div>
  );
}

/** The preview mark, rebuilt whenever the form changes so the page follows it. */
function useBatesOverlay(form: BatesForm, pages: readonly number[], hidden: boolean) {
  return useMemo<PageOverlayRenderer | null>(() => {
    if (hidden || pages.length === 0) return null;
    const ordinals = new Map(pages.map((page, index) => [page, index]));
    return (context) => {
      const index = ordinals.get(context.page);
      if (index === undefined) return null;
      return (
        <CornerMark
          context={context}
          corner={form.position}
          margin={form.margin}
          mark={{
            text: batesLabelAt(form, index),
            fontSize: form.fontSize,
            backing: form.whiteBackingBox,
          }}
        />
      );
    };
  }, [hidden, form, pages]);
}

function BatesActions({
  runner,
  blocked,
  justStamped,
  onApply,
}: {
  runner: StampRunner;
  blocked: string | null;
  /** These very numbers are on the page: pressing again would print them twice. */
  justStamped: boolean;
  onApply(): void;
}) {
  // Pinned to the foot of the pane: Apply, "Page 37 / 320" and the receipt
  // stay in view however far down the form has been scrolled.
  return (
    <StampActions runner={runner} blocked={blocked}>
      <ActionButton
        label={runner.busy === null ? 'Apply Bates numbers' : 'Working…'}
        disabled={blocked !== null || justStamped || runner.busy !== null}
        onClick={onApply}
      />
    </StampActions>
  );
}

type Change = (patch: Partial<BatesForm>) => void;

/** Where this prefix's last production ended, and whether these numbers repeat it. */
function HistoryNotes({
  docId,
  form,
  formChanged,
  pages,
  justStamped,
  onChange,
}: {
  docId: string;
  form: BatesForm;
  formChanged: boolean;
  pages: number;
  justStamped: boolean;
  onChange: Change;
}) {
  const history = useBatesHistory();
  const now = new Date();
  return (
    <>
      <BatesContinue
        runs={history.runs}
        form={form}
        now={now}
        stampedHere={history.stampedOn[docId]}
        formChanged={formChanged}
        onTake={onChange}
        onForget={history.forget}
      />
      <BatesOverlap overlaps={repeatsAhead(history.runs, form, pages, justStamped)} now={now} />
    </>
  );
}

function PastProductions({ onChange }: { onChange: Change }) {
  const history = useBatesHistory();
  return (
    <BatesHistoryList
      runs={history.runs}
      now={new Date()}
      onUse={(prefix) => onChange({ prefix })}
      onForget={history.forget}
      onClear={history.clear}
    />
  );
}

/**
 * Stamps the run, then records it in the history. Recorded only once the numbers
 * are on the page: a run that threw never reaches the record, so the history
 * never claims numbers that were not used.
 */
async function stampAndRecord(
  session: DocumentSession,
  form: BatesForm,
  pages: number[]
): Promise<string> {
  const result = await window.librarius.stamp.bates(session.id, toBatesOptions(form, pages));
  const applied = result.detail.batesApplied.length;
  if (applied > 0) {
    useBatesHistory
      .getState()
      .record(runFromForm(form, applied, session.fileName, new Date()), session.id);
  }
  return batesReceipt(result.detail.batesApplied);
}

/** On a long production the heads-up comes first; then the stamping, through the panel's runner. */
async function applyBates(
  runner: StampRunner,
  session: DocumentSession,
  form: BatesForm,
  pages: number[],
  onApplied: () => void
): Promise<void> {
  if (!(await clearedForLongJob(session.id, pages.length, LONG_JOBS.bates))) return;
  await runner.run('Stamping Bates numbers', async () => {
    const receipt = await stampAndRecord(session, form, pages);
    onApplied();
    return receipt;
  });
}

/** The form, and what has happened to it since the numbers last went on the page. */
function useBatesForm(docId: string) {
  const [form, setForm] = useState<BatesForm>(startingBatesForm);
  const [formChanged, setFormChanged] = useState(false);
  const [previewShown, setPreviewShown] = usePreviewShown(docId);
  // The prefix, corner, and size an attorney sets are the ones he wants on the
  // next production too — remembered whatever changed them.
  useEffect(() => rememberBates(form), [form]);
  const change: Change = (patch) => {
    setForm((current) => ({ ...current, ...patch }));
    setFormChanged(true);
    setPreviewShown(true);
  };
  const markApplied = (): void => {
    setFormChanged(false);
    setPreviewShown(false);
  };
  return { form, change, formChanged, previewShown, markApplied };
}

function BatesBody({ session }: { session: DocumentSession }) {
  const api = useViewerApi();
  const runner = useStampRunner(session.id);
  const { form, change, formChanged, previewShown, markApplied } = useBatesForm(session.id);

  const range = parsePageRange(form.range, session.pageCount);
  const preview = previewBates(form, range.pages);
  const blocked = range.error ?? preview.problem;
  // From the moment the run starts, so the warning cannot flash before the receipt lands.
  const justStamped = runner.busy !== null || (!previewShown && runner.receipt !== null);

  useMarkOverlay(
    api,
    OVERLAY_ID,
    useBatesOverlay(form, range.pages, blocked !== null || !previewShown)
  );

  const apply = (): void => void applyBates(runner, session, form, range.pages, markApplied);

  return (
    <PanelBody actions={<BatesActions {...{ runner, blocked, justStamped }} onApply={apply} />}>
      <Hint>
        Numbers are burned into the page: once the document is saved they cannot be moved or
        deleted. The preview on the page is not applied until you press Apply.
      </Hint>

      <BatesReadout first={preview.first} last={preview.last} summary={preview.summary} />

      <BatesFields
        form={form}
        pageCount={session.pageCount}
        selectedPages={range.pages.length}
        rangeError={range.error}
        history={
          blocked === null && (
            <HistoryNotes
              docId={session.id}
              form={form}
              formChanged={formChanged}
              pages={range.pages.length}
              justStamped={justStamped}
              onChange={change}
            />
          )
        }
        onChange={change}
      />

      <PastProductions onChange={change} />
    </PanelBody>
  );
}

export function BatesPanel() {
  const session = useActiveSession();
  if (session === null) {
    return <NoDocumentState job="stamp a continuous production number on every page" />;
  }
  return <BatesBody key={session.id} session={session} />;
}
