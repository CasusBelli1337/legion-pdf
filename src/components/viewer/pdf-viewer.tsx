/**
 * The document viewer: find bar, page and zoom controls (drawn in the right
 * strip's slot), and the virtualized page run. It owns
 * no document state of its own — the bytes come from the store, the geometry
 * goes into the controller behind ViewerApi.
 */

import { useAnchoredScroll } from './use-anchored-scroll';
import { useRef, useState } from 'react';
import type { DocumentSession } from '@shared/types';
import { useLayoutStore } from '../../app/shell/layout-store';
import { FindBar } from '../../features/find';
import { CoordinateHarness } from './coordinate-harness';
import { PageList } from './page-list';
import { PrintSheet } from './print-sheet';
import { SelectionMenuHost } from './selection-menu-host';
import { useDocumentSelection } from './use-document-selection';
import { useSmartCopy } from './use-smart-copy';
import { useViewKeys } from './use-view-keys';
import { useViewerState } from './use-viewer-state';
import { ViewNav } from './view-nav';
import { ViewerNotice } from './viewer-notice';

interface PdfViewerProps {
  session: DocumentSession;
}

/**
 * The scrolling page run. The gutter is reserved whether or not the run is
 * currently long enough to scroll: without that, a document whose height sits
 * right on the boundary adds a scrollbar, which narrows fit-width, which
 * shortens the run, which removes the scrollbar — and the page oscillates,
 * restarting its render every time.
 */
function ViewerBody({
  view,
  fileName,
  scrollRef,
}: {
  fileName: string;
  view: ReturnType<typeof useViewerState>;
  scrollRef: React.RefObject<HTMLDivElement | null>;
}) {
  return (
    <div
      ref={scrollRef}
      // Focusable from code only, so Esc in the find box can hand the keyboard
      // back to the pages (arrows and Page Down then scroll them).
      tabIndex={-1}
      // A drag past a page\'s edge is still a drag over the pages (./text-layer-selecting).
      data-page-run=""
      className="relative min-h-0 flex-1 overflow-auto focus:outline-none"
      style={{ scrollbarGutter: 'stable' }}
    >
      {view.error !== null && <ViewerNotice message={view.error} isError />}
      {view.error === null && !view.isReady && (
        <ViewerNotice message={`Opening ${fileName}…`} isError={false} />
      )}
      {view.isReady && (
        <PageList
          document={view.document}
          docId={view.docId}
          virtualizer={view.virtualizer}
          sizes={view.sizes}
          zoom={view.zoom}
          controller={view.controller}
          roles={view.roles}
        />
      )}
    </div>
  );
}

export function PdfViewer({ session }: PdfViewerProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const view = useViewerState(session, scrollRef);
  const isFindOpen = useLayoutStore((state) => state.isFindOpen);
  const setFindOpen = useLayoutStore((state) => state.setFindOpen);
  const [isHarnessOpen, setHarnessOpen] = useState(false);

  useViewKeys(view, session.pageCount, scrollRef);
  // Ctrl+C over the pages copies the paragraph, not the transcript (F-3).
  useSmartCopy(view.document, session.id, scrollRef);
  // The selection outlives the pages it runs through leaving the DOM.
  useDocumentSelection(scrollRef, session.id, session.pageCount, view.document);
  // A banner or the find strip opening above the page must not move the line being read.
  useAnchoredScroll(scrollRef);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-armory-canvas">
      <ViewNav
        currentPage={view.currentPage}
        pageCount={session.pageCount}
        fitMode={view.fitMode}
        showHarness={import.meta.env.DEV}
        onGoToPage={view.goToPage}
        onZoomBy={view.zoomBy}
        onFit={view.setFitMode}
        onToggleHarness={() => setHarnessOpen((open) => !open)}
      />
      {isFindOpen && <FindBar onClose={() => setFindOpen(false)} />}
      {isHarnessOpen && <CoordinateHarness onClose={() => setHarnessOpen(false)} />}
      {/* No padding here: the page list adds the gutter itself, so a fitted
          page never overflows into a horizontal scrollbar. */}
      <ViewerBody view={view} fileName={session.fileName} scrollRef={scrollRef} />
      <SelectionMenuHost scrollRef={scrollRef} />
      <PrintSheet />
    </div>
  );
}
