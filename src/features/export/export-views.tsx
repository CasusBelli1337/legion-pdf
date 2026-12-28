/**
 * The Export panel's pieces. Armory tokens only, no hardcoded colours, no
 * emojis — and every control labelled the way an attorney would say it, not the
 * way an image format would.
 *
 * The format list is DATA (`EXPORT_FORMATS`): adding a format adds a row here
 * with no code change, which is the same seam the main-process registry uses.
 */

import { useEffect, useRef } from 'react';
import { INPUT, LINK_IN_ROW, Notice, TYPE } from '@renderer/components/panel';
import { EXPORT_FORMATS } from '@shared/export-formats';
import type { ExportColorMode, ExportFormat, ExportResult, ScanPictureMode } from '@shared/types';
import {
  ActionButton,
  Caution,
  ChoiceField,
  Field,
  Hint,
  NumberField,
  Problem,
  Section,
  Working,
} from '@renderer/features/stamps';
import {
  PLAN_LOADING,
  RECEIPT_DROPPED_LABEL,
  RECEIPT_KEPT_LABEL,
  SCAN_PICTURE_HINTS,
  SCAN_PICTURE_OPTIONS,
  extraNotes,
  lastFolderLine,
  receiptText,
  showInFolderTarget,
} from './export-messages';
import { DPI_CHOICES } from './export-settings';
import type { ExportController, ExportForm } from './use-export';
import type { PlanState } from './use-export-plan';

const DPI_OPTIONS = DPI_CHOICES.map((dpi) => ({ value: String(dpi), label: `${dpi} dpi` }));

const COLOR_OPTIONS: readonly { value: ExportColorMode; label: string }[] = [
  { value: 'color', label: 'Color' },
  { value: 'grayscale', label: 'Grayscale' },
  { value: 'bw', label: 'Black and white' },
];

const COLOR_HINTS: Record<ExportColorMode, string> = {
  color: 'The page exactly as it looks on screen.',
  grayscale: 'Shades of gray. Roughly a third the file size.',
  bw: 'Black and white (smallest, like a fax). Right for scanned text, poor for photographs.',
};

export function FormatPicker({
  value,
  onChange,
}: {
  value: ExportFormat;
  onChange(format: ExportFormat): void;
}) {
  return (
    <div role="radiogroup" aria-label="Export format" className="flex flex-col gap-1">
      {EXPORT_FORMATS.map((info) => {
        const chosen = info.format === value;
        return (
          <button
            key={info.format}
            type="button"
            role="radio"
            aria-checked={chosen}
            title={info.label}
            onClick={() => onChange(info.format)}
            className={`rounded-md border px-2 py-2 text-left transition-colors duration-150 ${
              chosen
                ? 'border-brand-600 bg-armory-elevated'
                : 'border-armory-border hover:bg-armory-interactive'
            }`}
          >
            <span className="flex items-center gap-2">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${chosen ? 'bg-brand-600' : 'border border-text-muted'}`}
              />
              <span className="text-ui font-medium text-text-primary">{info.label}</span>
            </span>
            {chosen && (
              <span className="mt-1 block pl-4 text-xs leading-relaxed text-text-secondary">
                {info.description}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

interface RangeRowProps {
  pageCount: number;
  value: string;
  error: string | null;
  note: string;
  onChange(value: string): void;
}

export function RangeRow({ pageCount, value, error, note, onChange }: RangeRowProps) {
  return (
    <>
      <Field label={`Pages (of ${pageCount})`}>
        <input
          value={value}
          placeholder="all, or 1-30, 45"
          onChange={(event) => onChange(event.target.value)}
          className={INPUT}
        />
      </Field>
      <p className={`text-xs ${error === null ? 'text-text-muted' : 'text-danger'}`}>
        {error ?? note}
      </p>
    </>
  );
}

interface SettingsProps {
  form: ExportForm;
  update(patch: Partial<ExportForm>): void;
}

export function PictureSettings({ form, update }: SettingsProps) {
  return (
    <>
      <ChoiceField
        label="Detail"
        value={String(form.dpi)}
        options={DPI_OPTIONS}
        onChange={(dpi) => update({ dpi: Number(dpi) })}
      />
      <Hint>Higher numbers mean sharper images and bigger files. 200 suits most work.</Hint>
      <ChoiceField
        label="Color"
        value={form.color}
        options={COLOR_OPTIONS}
        onChange={(color) => update({ color })}
      />
      <Hint>{COLOR_HINTS[form.color]}</Hint>
      {form.format === 'jpeg' && (
        <NumberField
          label="JPEG quality (1-100)"
          value={form.quality}
          min={1}
          max={100}
          onChange={(quality) => update({ quality })}
        />
      )}
    </>
  );
}

interface DestinationProps {
  /** Null until a place is chosen. */
  summary: string | null;
  /** The folder this kind of export went to last, or null the first time. */
  lastFolder: string | null;
  onChoose(): void;
}

/** The step that turns Export on; once taken, the place chosen and a way to change it. */
export function Destination({ summary, lastFolder, onChoose }: DestinationProps) {
  if (summary === null) {
    return (
      <>
        <ActionButton label="Choose where to save…" variant="quiet" onClick={onChoose} />
        {lastFolder !== null && (
          <p className={`${TYPE.help} break-words`} title={lastFolder}>
            {lastFolderLine(lastFolder)}
          </p>
        )}
      </>
    );
  }
  return (
    <p className={`${TYPE.help} break-all`}>
      {summary}{' '}
      <button type="button" className={LINK_IN_ROW} onClick={onChoose}>
        Change…
      </button>
    </p>
  );
}

/** What the export kept and what it could not, each under its own heading. */
function ReceiptLines({ label, lines }: { label: string; lines: readonly string[] }) {
  if (lines.length === 0) return null;
  return (
    <>
      <p className={TYPE.label}>{label}</p>
      {lines.map((line) => (
        <Hint key={line}>{line}</Hint>
      ))}
    </>
  );
}

/**
 * The account of the export, at the top of the pane, which scrolls to it. In
 * the action bar it grew a second scroll box that cut "Show in folder" off.
 */
export function ResultNotes({ result }: { result: ExportResult }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'start' });
  }, [result]);
  const kept = result.receipt?.kept ?? [];
  const dropped = result.receipt?.dropped ?? [];
  const extra = extraNotes(result);
  if (kept.length + dropped.length + extra.length === 0) return null;
  return (
    <div ref={ref} className="scroll-mt-4">
      <Section title="About the exported file">
        <ReceiptLines label={RECEIPT_KEPT_LABEL} lines={kept} />
        <ReceiptLines label={RECEIPT_DROPPED_LABEL} lines={dropped} />
        {extra.map((note) => (
          <Hint key={note}>{note}</Hint>
        ))}
      </Section>
    </div>
  );
}

/** The result, with the way to it in the same box, so the two are never apart. */
function DoneReceipt({ result }: { result: ExportResult }) {
  return (
    <Notice
      tone="success"
      action={
        <ActionButton
          label="Show in folder"
          variant="quiet"
          onClick={() => void window.librarius.app.showInFolder(showInFolderTarget(result))}
        />
      }
    >
      {receiptText(result)}
    </Notice>
  );
}

interface RunControlsProps {
  controller: ExportController;
  pages: readonly number[];
  disabled: boolean;
  label: string;
}

export function RunControls({ controller, pages, disabled, label }: RunControlsProps) {
  const { state } = controller;
  if (state.phase === 'running') {
    return (
      <>
        <Working label="Exporting" progress={state.progress} />
        <ActionButton label="Stop" variant="quiet" onClick={() => controller.cancel()} />
      </>
    );
  }
  return (
    <>
      <ActionButton label={label} disabled={disabled} onClick={() => controller.start(pages)} />
      {state.phase === 'failed' && state.error !== null && <Problem message={state.error} />}
      {state.phase === 'stopped' && state.error !== null && <Caution>{state.error}</Caution>}
      {state.phase === 'done' && state.result !== null && <DoneReceipt result={state.result} />}
    </>
  );
}

/** The plan's sentences, or a sign that the panel is still working it out. */
export function PlanLines({ state }: { state: PlanState }) {
  if (state.loading) return <Hint>{PLAN_LOADING}</Hint>;
  return (
    <>
      {(state.plan?.lines ?? []).map((line) => (
        <Hint key={line}>{line}</Hint>
      ))}
    </>
  );
}

interface ScanPicturesProps {
  value: ScanPictureMode;
  onChange(mode: ScanPictureMode): void;
}

export function ScanPictures({ value, onChange }: ScanPicturesProps) {
  return (
    <>
      <ChoiceField
        label="What the Word file gets"
        value={value}
        options={SCAN_PICTURE_OPTIONS}
        onChange={onChange}
      />
      <Hint>{SCAN_PICTURE_HINTS[value]}</Hint>
    </>
  );
}
