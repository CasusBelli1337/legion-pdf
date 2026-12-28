/**
 * F-4 exhibit stamps and slip sheets.
 *
 * The label advances itself after every stamp (A, B, ... Z, AA), so a stack of
 * exhibits can be worked through without retyping — and the same label can be
 * dropped on a divider page around the page on screen in one more click.
 *
 * What stamps is what the box says: the preview stands down the moment a stamp
 * lands, so the advanced label is never painted back over the ink just applied
 * (see ./exhibit-form, which owns that rule and is tested on it).
 */

import { useEffect, useMemo, useState } from 'react';
import type { DocumentSession } from '@shared/types';
import { useViewerApi, type PageOverlayRenderer } from '@renderer/components/viewer';
import { exhibitActions } from './exhibit-actions';
import {
  BookmarkFields,
  LabelFields,
  PlacementFields,
  SlipSheetFields,
  type Change,
} from './exhibit-fields';
import {
  afterExhibitStamp,
  editExhibit,
  slipSheetIndex,
  type ExhibitForm,
  type ExhibitPanelState,
} from './exhibit-form';
import { StampMark } from './mark-preview';
import { parsePageRange } from './page-range';
import { rememberExhibit, startingExhibitState } from './stamp-settings';
import { PanelBody } from '@renderer/components/panel';
import { ActionButton, StampActions } from './stamp-views';
import { useLabelHistory } from './use-label-history';
import { useMarkOverlay } from './use-mark-overlay';
import type { StampRunner } from './use-stamp-runner';

const OVERLAY_ID = 'exhibit-preview';

function useExhibitOverlay(form: ExhibitForm, pages: readonly number[], blocked: boolean) {
  return useMemo<PageOverlayRenderer | null>(() => {
    if (blocked || pages.length === 0) return null;
    const marked = new Set(pages);
    return (context) =>
      marked.has(context.page) ? (
        <StampMark
          context={context}
          position={form.position}
          margin={form.margin}
          mark={{ text: form.label, fontSize: form.fontSize, bordered: form.bordered }}
        />
      ) : null;
  }, [blocked, form, pages]);
}

interface ExhibitSectionProps {
  session: DocumentSession;
  runner: StampRunner;
}

export function ExhibitSection({ session, runner }: ExhibitSectionProps) {
  const api = useViewerApi();
  const [state, setState] = useState<ExhibitPanelState>(startingExhibitState);
  const { form } = state;
  const range = parsePageRange(form.range, session.pageCount);
  const currentPage = api?.currentPage ?? 1;
  const change: Change = (patch) => setState((current) => editExhibit(current, patch));

  // Every route to a new form — typing, a stamp advancing the label, an undo
  // walking it back — is remembered from the one place they all end up.
  useEffect(() => rememberExhibit(form), [form]);
  useLabelHistory(session.id, setState);

  const hidePreview = !state.showPreview || range.error !== null;
  useMarkOverlay(api, OVERLAY_ID, useExhibitOverlay(form, range.pages, hidePreview));

  const actions = exhibitActions({
    session,
    runner,
    form,
    pages: range.pages,
    slipSheetAt: slipSheetIndex(form, currentPage, session.pageCount),
    onStamped: (label) => setState((current) => afterExhibitStamp(current, label)),
  });

  const stampButton = (
    <ActionButton
      label="Stamp the exhibit"
      disabled={range.error !== null || runner.busy !== null}
      onClick={actions.stamp}
    />
  );
  return (
    <PanelBody actions={<StampActions runner={runner}>{stampButton}</StampActions>}>
      <LabelFields
        form={form}
        pageCount={session.pageCount}
        currentPage={currentPage}
        range={range}
        onChange={change}
      />
      <PlacementFields form={form} onChange={change} />
      <BookmarkFields form={form} onChange={change} />
      <SlipSheetFields
        form={form}
        currentPage={currentPage}
        pageCount={session.pageCount}
        busy={runner.busy !== null}
        onChange={change}
        onInsert={actions.slipSheet}
      />
    </PanelBody>
  );
}
