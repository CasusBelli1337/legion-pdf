/**
 * The Stamps panel (F-4, F-5, F-6, F-10) — one dock panel, five All tools
 * jobs, one tab each, each tab named by its job (`stamps-title.ts`). Only the
 * open section registers its preview overlay, so the page never carries a
 * watermark preview while the attorney is placing a signature.
 *
 * Each section lays itself out with the panel kit: its fields in a
 * `PanelBody`, its button and the run's status in `StampActions` at the foot.
 * The body is keyed by document id, so switching tabs starts clean.
 */

import { useEffect, useState } from 'react';
import type { ComponentType } from 'react';
import type { DocumentSession } from '@shared/types';
import { useActiveSession } from '@renderer/app/store';
import { NoDocumentState } from '@renderer/app/shell/no-document-state';
import { SignatureSection } from '@renderer/features/signature';
import { ExhibitSection } from './exhibit-section';
import { PageNumberSection } from './page-number-section';
import { tabLabel } from './stamps-title';
import { StampTab } from './stamps-tabs';
import { TAB_SHAPE, useTabsFit } from './stamps-tabs-fit';
import { useStampsTabRequest, type StampsTabId } from './tab-request';
import { TextSection } from './text-section';
import { useStampRunner, type StampRunner } from './use-stamp-runner';
import { WatermarkSection } from './watermark-section';

export interface StampSectionProps {
  session: DocumentSession;
  runner: StampRunner;
}

interface StampTab {
  id: StampsTabId;
  section: ComponentType<StampSectionProps>;
}

const TABS: readonly StampTab[] = [
  { id: 'exhibit', section: ExhibitSection },
  { id: 'watermark', section: WatermarkSection },
  { id: 'numbers', section: PageNumberSection },
  { id: 'signature', section: SignatureSection },
  { id: 'text', section: TextSection },
];

interface TabBarProps {
  active: StampsTabId;
  onSelect(id: StampsTabId): void;
}

/**
 * Pinned to the top of the pane, so another job is one click away however far
 * down the form is. Always ONE row: when the five names do not fit the pane,
 * the tab on screen keeps its name and the others show their icon, named in a
 * tooltip (`useTabsFit` decides from the real widths, live as the pane resizes).
 */
function TabBar({ active, onSelect }: TabBarProps) {
  const { barRef, probeRef, fits } = useTabsFit();
  return (
    <div
      ref={barRef}
      role="tablist"
      aria-label="Stamps"
      className="sticky top-0 z-10 flex shrink-0 flex-nowrap gap-1 overflow-hidden border-b border-armory-border bg-armory-surface px-3 py-2"
    >
      {TABS.map((tab) => (
        <StampTab
          key={tab.id}
          tab={tab.id}
          on={tab.id === active}
          named={fits || tab.id === active}
          onSelect={() => onSelect(tab.id)}
        />
      ))}
      {/* Every name written out, never seen: what the row would need to show them all. */}
      <div ref={probeRef} aria-hidden className="invisible absolute flex gap-1 whitespace-nowrap">
        {TABS.map((tab) => (
          <span key={tab.id} className={TAB_SHAPE}>
            {tabLabel(tab.id)}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * Which tab is showing. A request from outside (the All tools list, the
 * quick-tools bar) lands on the tab it names, and a tab the attorney picks
 * afterwards wins until the next request. Derived during render from the
 * request number, so no effect has to set state; the one effect only REPORTS
 * the tab, for pressed states elsewhere.
 */
function useRequestedTab(): [StampsTabId, (id: StampsTabId) => void] {
  const tabSeq = useStampsTabRequest((state) => state.seq);
  const tabAsked = useStampsTabRequest((state) => state.tab);
  const noteShowing = useStampsTabRequest((state) => state.noteShowing);
  const [chosen, setChosen] = useState<{ seq: number; id: StampsTabId }>({ seq: 0, id: 'exhibit' });
  const activeId = chosen.seq < tabSeq ? tabAsked : chosen.id;
  useEffect(() => {
    noteShowing(activeId);
    return () => noteShowing(null);
  }, [activeId, noteShowing]);
  return [activeId, (id) => setChosen({ seq: tabSeq, id })];
}

/**
 * One tab's section with its own runner, keyed by the tab: a receipt belongs to
 * the job that earned it, so "Numbered 40 pages" is not left showing under the
 * Watermark tab.
 */
function SectionHost({
  section: Section,
  session,
}: {
  section: ComponentType<StampSectionProps>;
  session: DocumentSession;
}) {
  const runner = useStampRunner(session.id);
  return (
    <div className="panel-enter flex flex-1 flex-col">
      <Section session={session} runner={runner} />
    </div>
  );
}

function StampsBody({ session }: { session: DocumentSession }) {
  const [activeId, setActiveId] = useRequestedTab();
  const active = TABS.find((tab) => tab.id === activeId) ?? TABS[0];

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <TabBar active={activeId} onSelect={setActiveId} />
      <SectionHost key={activeId} section={active?.section ?? ExhibitSection} session={session} />
    </div>
  );
}

export function StampsPanel() {
  const session = useActiveSession();
  if (session === null) {
    return (
      <NoDocumentState job="add exhibit stamps, watermarks, page numbers, signatures or text" />
    );
  }
  return <StampsBody key={session.id} session={session} />;
}
