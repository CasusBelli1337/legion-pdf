/**
 * F-5 watermarks. DRAFT and CONFIDENTIAL are one click away because those two
 * are ninety percent of the job; anything else can be typed.
 */

import { useMemo, useState } from 'react';
import type { DocumentSession, WatermarkOrientation } from '@shared/types';
import { watermarkSpin } from '@shared/watermark-placement';
import { CHOICE, PanelBody, PanelSection } from '@renderer/components/panel';
import { useViewerApi, type PageOverlayRenderer } from '@renderer/components/viewer';
import { LONG_JOBS, clearedForLongJob } from '@renderer/features/organize/long-job';
import { CentredMark } from './mark-preview';
import { describePageCount, parsePageRange, type PageRangeResult } from './page-range';
import {
  ActionButton,
  ChoiceField,
  Field,
  Hint,
  NumberField,
  RangeField,
  StampActions,
  TextField,
} from './stamp-views';
import { useMarkOverlay } from './use-mark-overlay';
import { usePreviewShown } from './use-preview-shown';
import { StrengthField } from './strength-field';
import type { StampRunner } from './use-stamp-runner';

const OVERLAY_ID = 'watermark-preview';
const PRESETS = ['DRAFT', 'CONFIDENTIAL', 'ATTORNEY WORK PRODUCT'];

const ORIENTATIONS: readonly { value: WatermarkOrientation; label: string }[] = [
  { value: 'diagonal', label: 'Diagonal' },
  { value: 'horizontal', label: 'Level' },
];

interface WatermarkState {
  text: string;
  orientation: WatermarkOrientation;
  opacity: number;
  fontSize: number;
  color: string;
  range: string;
}

const DEFAULTS: WatermarkState = {
  text: 'DRAFT',
  orientation: 'diagonal',
  opacity: 0.2,
  fontSize: 60,
  color: '#808080',
  range: 'all',
};

type Change = (patch: Partial<WatermarkState>) => void;

function Presets({ text, onPick }: { text: string; onPick(text: string): void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {PRESETS.map((preset) => (
        <button
          key={preset}
          type="button"
          aria-pressed={preset === text}
          onClick={() => onPick(preset)}
          className={`${CHOICE.base} ${preset === text ? CHOICE.on : CHOICE.off}`}
        >
          {preset}
        </button>
      ))}
    </div>
  );
}

function AppearanceFields({ form, onChange }: { form: WatermarkState; onChange: Change }) {
  return (
    <PanelSection title="How it looks">
      <ChoiceField
        label="Angle"
        value={form.orientation}
        options={ORIENTATIONS}
        onChange={(orientation) => onChange({ orientation })}
      />
      <StrengthField opacity={form.opacity} onChange={(opacity) => onChange({ opacity })} />
      <div className="grid grid-cols-2 gap-2">
        <NumberField
          label="Text size"
          value={form.fontSize}
          min={8}
          max={200}
          onChange={(fontSize) => onChange({ fontSize })}
        />
        <Field label="Color">
          <input
            type="color"
            value={form.color}
            onChange={(event) => onChange({ color: event.target.value })}
            className="h-8 w-full rounded-md border border-armory-border bg-armory-base"
          />
        </Field>
      </div>
    </PanelSection>
  );
}

function useWatermarkOverlay(form: WatermarkState, pages: readonly number[], blocked: boolean) {
  return useMemo<PageOverlayRenderer | null>(() => {
    if (blocked || form.text.trim().length === 0) return null;
    const marked = new Set(pages);
    return (context) =>
      marked.has(context.page) ? (
        <CentredMark
          context={context}
          spin={watermarkSpin(form.orientation)}
          mark={{
            text: form.text,
            fontSize: form.fontSize,
            color: form.color,
            opacity: form.opacity,
          }}
        />
      ) : null;
  }, [blocked, form, pages]);
}

interface ApplyInputs {
  session: DocumentSession;
  runner: StampRunner;
  form: WatermarkState;
  pages: number[];
  onApplied(): void;
}

async function applyWatermark(inputs: ApplyInputs): Promise<void> {
  const { session, runner, form, pages, onApplied } = inputs;
  if (!(await clearedForLongJob(session.id, pages.length, LONG_JOBS.watermark))) return;
  await runner.run('Applying the watermark', async () => {
    await window.librarius.stamp.watermark(session.id, {
      text: form.text,
      pages,
      orientation: form.orientation,
      opacity: form.opacity,
      fontSize: form.fontSize,
      color: form.color,
    });
    onApplied();
    return `Watermarked ${describePageCount(pages.length)} with "${form.text}". Save the document to keep it.`;
  });
}

interface FieldsProps {
  form: WatermarkState;
  pageCount: number;
  range: PageRangeResult;
  onChange: Change;
}

function WatermarkFields({ form, pageCount, range, onChange }: FieldsProps) {
  return (
    <>
      <PanelSection>
        <Presets text={form.text} onPick={(text) => onChange({ text })} />
        <TextField label="Wording" value={form.text} onChange={(text) => onChange({ text })} />
      </PanelSection>
      <AppearanceFields form={form} onChange={onChange} />
      <PanelSection>
        <RangeField
          pageCount={pageCount}
          value={form.range}
          error={range.error}
          note={`${describePageCount(range.pages.length)} will be watermarked.`}
          onChange={(next) => onChange({ range: next })}
        />
        <Hint>
          The watermark is drawn into the page with real transparency, so the text underneath stays
          readable on screen and in print.
        </Hint>
      </PanelSection>
    </>
  );
}

export function WatermarkSection({
  session,
  runner,
}: {
  session: DocumentSession;
  runner: StampRunner;
}) {
  const api = useViewerApi();
  const [form, setForm] = useState<WatermarkState>(DEFAULTS);
  // The applied watermark IS the page now; leaving the preview up over it is
  // what made one watermark look like two.
  const [previewShown, setPreviewShown] = usePreviewShown(session.id);
  const range = parsePageRange(form.range, session.pageCount);
  const change: Change = (patch) => {
    setPreviewShown(true);
    setForm((current) => ({ ...current, ...patch }));
  };

  useMarkOverlay(
    api,
    OVERLAY_ID,
    useWatermarkOverlay(form, range.pages, !previewShown || range.error !== null)
  );

  const apply = (): void =>
    void applyWatermark({
      session,
      runner,
      form,
      pages: range.pages,
      onApplied: () => setPreviewShown(false),
    });

  return (
    <PanelBody
      actions={
        <StampActions runner={runner}>
          <ActionButton
            label={`Watermark ${describePageCount(range.pages.length)}`}
            disabled={range.error !== null || form.text.trim().length === 0 || runner.busy !== null}
            onClick={apply}
          />
        </StampActions>
      }
    >
      <WatermarkFields form={form} pageCount={session.pageCount} range={range} onChange={change} />
    </PanelBody>
  );
}
