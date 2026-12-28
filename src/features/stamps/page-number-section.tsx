/**
 * F-5 page numbers — "Page 3 of 12" in a header or footer, independent of any
 * Bates run. "of" counts the pages being numbered, so a numbered excerpt reads
 * correctly to whoever receives the excerpt.
 *
 * The attorney picks a style by how it looks, or writes Custom wording with
 * the number put in by a button (./page-number-style). The settings are
 * remembered between sessions; the page range is not (./page-number-settings).
 */

import { useEffect, useMemo, useState } from 'react';
import type { Alignment, DocumentSession } from '@shared/types';
import {
  PanelBody,
  PanelSection,
  PositionPicker,
  type PositionOption,
} from '@renderer/components/panel';
import { useViewerApi, type PageOverlayRenderer } from '@renderer/components/viewer';
import { LONG_JOBS, clearedForLongJob } from '@renderer/features/organize/long-job';
import { BandMark } from './mark-preview';
import {
  formProblem,
  formTemplate,
  NUMBER_PLACEMENTS,
  pickStyle,
  renderPageNumber,
  type PageNumberForm,
  type PageNumberPlacement,
} from './page-number-format';
import { rememberPageNumbers, startingPageNumberForm } from './page-number-settings';
import { NumberStyleSection } from './page-number-style';
import { describePageCount, parsePageRange, type PageRangeResult } from './page-range';
import { ActionButton, NumberField, RangeField, StampActions } from './stamp-views';
import { useMarkOverlay } from './use-mark-overlay';
import { usePreviewShown } from './use-preview-shown';
import type { StampRunner } from './use-stamp-runner';

const OVERLAY_ID = 'page-number-preview';

/** Header or footer, and left, center or right: six places on the drawn page. */
type NumberSpot = `${PageNumberPlacement}-${Alignment}`;

const BAND: Readonly<Record<PageNumberPlacement, { side: 'top' | 'bottom'; words: string }>> = {
  header: { side: 'top', words: 'Top' },
  footer: { side: 'bottom', words: 'Bottom' },
};

const ALIGNMENTS: readonly Alignment[] = ['left', 'center', 'right'];

const PLACES: readonly PositionOption<NumberSpot>[] = NUMBER_PLACEMENTS.flatMap((placement) =>
  ALIGNMENTS.map((alignment) => ({
    value: `${placement}-${alignment}` as const,
    spot: `${BAND[placement].side}-${alignment}` as const,
    label: `${BAND[placement].words} ${alignment}`,
  }))
);

function splitSpot(spot: NumberSpot): Pick<PageNumberForm, 'placement' | 'alignment'> {
  const [placement, alignment] = spot.split('-') as [PageNumberPlacement, Alignment];
  return { placement, alignment };
}

type Change = (patch: Partial<PageNumberForm>) => void;

function SizeFields({ form, onChange }: { form: PageNumberForm; onChange: Change }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <NumberField
        label="Start at"
        value={form.startNumber}
        min={0}
        onChange={(startNumber) => onChange({ startNumber })}
      />
      <NumberField
        label="Text size"
        value={form.fontSize}
        min={6}
        max={48}
        onChange={(fontSize) => onChange({ fontSize })}
      />
    </div>
  );
}

function PlaceFields({ form, onChange }: { form: PageNumberForm; onChange: Change }) {
  return (
    <PanelSection title="Where the numbers go">
      <PositionPicker
        label="Position"
        value={`${form.placement}-${form.alignment}`}
        options={PLACES}
        onChange={(spot) => onChange(splitSpot(spot))}
      />
    </PanelSection>
  );
}

interface ApplyInputs {
  session: DocumentSession;
  runner: StampRunner;
  form: PageNumberForm;
  pages: readonly number[];
  onApplied(): void;
}

async function applyNumbers(inputs: ApplyInputs): Promise<void> {
  const { session, runner, form, pages, onApplied } = inputs;
  if (!(await clearedForLongJob(session.id, pages.length, LONG_JOBS.pageNumbers))) return;
  await runner.run('Adding page numbers', async () => {
    const result = await window.librarius.stamp.pageNumbers(session.id, {
      template: formTemplate(form),
      pages: [...pages],
      placement: form.placement,
      alignment: form.alignment,
      fontSize: form.fontSize,
      margin: form.margin,
      startNumber: form.startNumber,
    });
    onApplied();
    const applied = result.detail.numbersApplied;
    return `Numbered ${describePageCount(applied.length)}: "${applied[0] ?? ''}" to "${applied.at(-1) ?? ''}". Save the document to keep it.`;
  });
}

function usePageNumberOverlay(
  form: PageNumberForm,
  pages: readonly number[],
  total: number,
  blocked: boolean
) {
  return useMemo<PageOverlayRenderer | null>(() => {
    if (blocked || pages.length === 0) return null;
    const template = formTemplate(form);
    const ordinals = new Map(pages.map((page, index) => [page, index]));
    return (context) => {
      const index = ordinals.get(context.page);
      if (index === undefined) return null;
      return (
        <BandMark
          context={context}
          placement={form.placement}
          alignment={form.alignment}
          margin={form.margin}
          mark={{
            text: renderPageNumber(template, form.startNumber + index, total),
            fontSize: form.fontSize,
            bold: false,
            serif: true,
          }}
        />
      );
    };
  }, [blocked, form, pages, total]);
}

interface FieldsProps {
  form: PageNumberForm;
  pageCount: number;
  range: PageRangeResult;
  total: number;
  onEdit(next: (current: PageNumberForm) => PageNumberForm): void;
}

function PageNumberFields({ form, pageCount, range, total, onEdit }: FieldsProps) {
  const change: Change = (patch) => onEdit((current) => ({ ...current, ...patch }));
  return (
    <>
      <NumberStyleSection
        form={form}
        first={form.startNumber}
        last={Math.max(form.startNumber, total)}
        onPick={(style) => onEdit((current) => pickStyle(current, style))}
        onCustom={(custom) => change({ custom })}
      >
        <SizeFields form={form} onChange={change} />
      </NumberStyleSection>
      <PlaceFields form={form} onChange={change} />
      <PanelSection>
        <RangeField
          pageCount={pageCount}
          value={form.range}
          error={range.error}
          note={`${describePageCount(range.pages.length)} will be numbered.`}
          onChange={(next) => change({ range: next })}
        />
      </PanelSection>
    </>
  );
}

export function PageNumberSection({
  session,
  runner,
}: {
  session: DocumentSession;
  runner: StampRunner;
}) {
  const api = useViewerApi();
  const [form, setForm] = useState<PageNumberForm>(startingPageNumberForm);
  const [previewShown, setPreviewShown] = usePreviewShown(session.id);
  const range = parsePageRange(form.range, session.pageCount);
  const total = form.startNumber + range.pages.length - 1;
  const blocked = range.error !== null || formProblem(form) !== null;

  useEffect(() => rememberPageNumbers(form), [form]);
  useMarkOverlay(
    api,
    OVERLAY_ID,
    usePageNumberOverlay(form, range.pages, total, !previewShown || blocked)
  );
  const pages = range.pages;
  const apply = (): void =>
    void applyNumbers({ session, runner, form, pages, onApplied: () => setPreviewShown(false) });

  return (
    <PanelBody
      actions={
        <StampActions runner={runner}>
          <ActionButton
            label={`Number ${describePageCount(pages.length)}`}
            disabled={blocked || runner.busy !== null}
            onClick={apply}
          />
        </StampActions>
      }
    >
      <PageNumberFields
        form={form}
        pageCount={session.pageCount}
        range={range}
        total={total}
        onEdit={(next) => {
          setPreviewShown(true);
          setForm(next);
        }}
      />
    </PanelBody>
  );
}
