/**
 * The exhibit panel's form: the label and pages, where the stamp sits, the
 * exhibit's bookmark, and the slip sheet. Plain controls over ExhibitForm; the
 * section (./exhibit-section) owns the state, the preview and the buttons' work.
 */

import type { ExhibitPosition, SlipSheetPosition } from '@shared/types';
import {
  HelpText,
  LINK,
  PanelSection,
  PositionPicker,
  type PositionOption,
} from '@renderer/components/panel';
import {
  EXHIBIT_POSITIONS,
  SLIP_SHEET_POSITIONS,
  exhibitBookmarkTitle,
  slipSheetIndex,
  type ExhibitForm,
  type SlipSheetPlacement,
} from './exhibit-form';
import { describePageCount } from './page-range';
import {
  ActionButton,
  ChoiceField,
  Hint,
  NumberField,
  RangeField,
  TextField,
  Toggle,
} from './stamp-views';

/** Every placement core can stamp, each with the words an attorney would use. */
const POSITION_LABELS: Record<SlipSheetPosition, string> = {
  center: 'Middle of the sheet',
  'top-left': 'Top left',
  'top-right': 'Top right',
  'bottom-left': 'Bottom left',
  'bottom-right': 'Bottom right',
  'bottom-center': 'Bottom center',
};

/** Every placement is also its spot on the drawn page: the names are the same. */
function choices<T extends SlipSheetPosition>(values: readonly T[]): PositionOption<T>[] {
  return values.map((value) => ({ value, spot: value, label: POSITION_LABELS[value] }));
}

const POSITIONS = choices<ExhibitPosition>(EXHIBIT_POSITIONS);
const SHEET_POSITIONS = choices<SlipSheetPosition>(SLIP_SHEET_POSITIONS);

const SLIP_SHEET_PLACEMENTS: readonly { value: SlipSheetPlacement; label: string }[] = [
  { value: 'before', label: 'Before this page' },
  { value: 'after', label: 'After this page' },
  { value: 'at', label: 'At a page number' },
];

export type Change = (patch: Partial<ExhibitForm>) => void;

export function LabelFields({
  form,
  pageCount,
  currentPage,
  range,
  onChange,
}: {
  form: ExhibitForm;
  pageCount: number;
  currentPage: number;
  range: { pages: number[]; error: string | null };
  onChange: Change;
}) {
  const onScreen = String(currentPage);
  return (
    <PanelSection>
      <TextField
        label="Exhibit label"
        value={form.label}
        placeholder="EXHIBIT A"
        onChange={(label) => onChange({ label })}
      />
      <HelpText>The label moves on to the next letter after each stamp.</HelpText>
      <RangeField
        pageCount={pageCount}
        value={form.range}
        error={range.error}
        note={`${describePageCount(range.pages.length)} will carry the stamp.`}
        onChange={(next) => onChange({ range: next })}
      />
      {/* Working down a combined exhibit set, the next exhibit starts on the page
          he has scrolled to; typing its number each time is the slow part. */}
      {form.range.trim() !== onScreen && (
        <button type="button" onClick={() => onChange({ range: onScreen })} className={LINK}>
          Stamp page {currentPage} instead (the page on screen)
        </button>
      )}
    </PanelSection>
  );
}

export function PlacementFields({ form, onChange }: { form: ExhibitForm; onChange: Change }) {
  return (
    <PanelSection title="Where the stamp goes">
      <PositionPicker
        label="Position"
        value={form.position}
        options={POSITIONS}
        onChange={(position) => onChange({ position })}
      />
      <div className="grid grid-cols-2 gap-2">
        <NumberField
          label="Text size"
          value={form.fontSize}
          min={6}
          max={72}
          onChange={(fontSize) => onChange({ fontSize })}
        />
        <NumberField
          label="Margin"
          value={form.margin}
          min={0}
          max={200}
          onChange={(margin) => onChange({ margin })}
        />
      </div>
      <Toggle
        label="Bordered stamp box"
        checked={form.bordered}
        onChange={(bordered) => onChange({ bordered })}
      />
    </PanelSection>
  );
}

/**
 * The exhibit's bookmark, filed with the stamp or slip sheet. The title it will
 * get is spelled out, so nothing lands in the outline that was not on screen.
 */
export function BookmarkFields({ form, onChange }: { form: ExhibitForm; onChange: Change }) {
  const title = exhibitBookmarkTitle(form, form.label);
  return (
    <PanelSection title="Bookmark">
      <Toggle
        label="Add a bookmark for this exhibit"
        checked={form.bookmark}
        onChange={(bookmark) => onChange({ bookmark })}
      />
      {title !== undefined && (
        <>
          <TextField
            label="Bookmark description (optional)"
            value={form.bookmarkNote}
            placeholder="Purchase agreement"
            onChange={(bookmarkNote) => onChange({ bookmarkNote })}
          />
          <Hint>
            Bookmark: <span className="text-text-primary">{title}</span>. Cal. Rules of Court, rule
            3.1110(f) asks for one at the first page of each electronic exhibit.
          </Hint>
        </>
      )}
    </PanelSection>
  );
}

interface SlipSheetFieldsProps {
  form: ExhibitForm;
  currentPage: number;
  pageCount: number;
  busy: boolean;
  onChange: Change;
  onInsert(): void;
}

export function SlipSheetFields({
  form,
  currentPage,
  pageCount,
  busy,
  onChange,
  onInsert,
}: SlipSheetFieldsProps) {
  const index = slipSheetIndex(form, currentPage, pageCount);
  return (
    <PanelSection title="Slip sheet">
      <ChoiceField
        label="Slip sheet placement"
        value={form.slipSheetPlacement}
        options={SLIP_SHEET_PLACEMENTS}
        onChange={(slipSheetPlacement) => onChange({ slipSheetPlacement })}
      />
      {form.slipSheetPlacement === 'at' && (
        <NumberField
          label="Slip sheet goes in front of page"
          value={form.slipSheetAt}
          min={1}
          max={pageCount + 1}
          onChange={(slipSheetAt) => onChange({ slipSheetAt })}
        />
      )}
      <PositionPicker
        label="Label on the sheet"
        value={form.slipSheetPosition}
        options={SHEET_POSITIONS}
        onChange={(slipSheetPosition) => onChange({ slipSheetPosition })}
      />
      <NumberField
        label="Label size on the sheet"
        value={form.slipSheetFontSize}
        min={4}
        max={72}
        onChange={(slipSheetFontSize) => onChange({ slipSheetFontSize })}
      />
      <ActionButton label="Insert slip sheet" variant="quiet" disabled={busy} onClick={onInsert} />
      <Hint>
        A divider page carrying the label above at its own size, added to this document as page{' '}
        {index}. The label then moves on, just as it does after a stamp.
      </Hint>
    </PanelSection>
  );
}
