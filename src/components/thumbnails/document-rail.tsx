/**
 * The right side: a slim strip of icons against the window edge, and beside it
 * the one panel that is open – page thumbnails, bookmarks, or comments. With no
 * panel open only the strip remains, which is how a two-page letter gets the
 * whole window. The panel shares the viewer's pdfjs document, so opening it
 * costs nothing beyond drawing the thumbnails that are actually on screen.
 *
 * The panel's inner border is a splitter. Widening it makes the thumbnails
 * themselves bigger – the point of dragging it out is to read the page, not to
 * get more white space around a stamp-sized picture.
 *
 * The Pages panel is keyed by document id: switching tabs starts a clean
 * selection rather than carrying page numbers over from another file.
 */

import { NoDocumentState } from '../../app/shell/no-document-state';
import { TYPE } from '../panel';
import { tipProps } from '../../app/shortcuts';
import { X } from 'lucide-react';
import type { DocumentSession } from '@shared/types';
import { useLayoutStore, type RailPanel } from '../../app/shell/layout-store';
import {
  COMMENTS_RAIL_SIZE,
  RAIL_SIZE,
  ResizeHandle,
  useFocusReturn,
  usePanelWidth,
} from '../../app/shell/panels';
import type { PanelSize } from '../../app/shell/panels';
import { TOOLBAR_BUTTON } from '../../app/shell/toolbar';
import { useActiveSession, useAppStore } from '../../app/store';
import { CommentsPanel } from '../../features/comments';
import { usePdfDocument, useViewerApi } from '../viewer';
import { BookmarkTree } from './bookmark-tree';
import { RailPagesTab } from './rail-pages-tab';
import { RAIL_ENTRIES } from './rail-entries';
import { RailStrip } from './rail-strip';
import { useBookmarkEditor } from './use-bookmark-editing';
import { useBookmarks } from './use-bookmarks';

/** Panel width minus its padding and border: how wide a thumbnail may be drawn. */
function thumbnailWidth(panelWidth: number): number {
  return Math.max(96, panelWidth - 36);
}

function PanelHeader({ panel }: { panel: RailPanel }) {
  const close = useLayoutStore((state) => state.closeRail);
  const title = RAIL_ENTRIES.find((entry) => entry.id === panel)?.title ?? '';
  return (
    <div className="flex h-11 shrink-0 items-center justify-between border-b border-armory-border pl-3 pr-1.5">
      <h2 className={TYPE.title}>{title}</h2>
      <button
        type="button"
        className={TOOLBAR_BUTTON}
        onClick={close}
        aria-label={`Hide ${title.toLowerCase()}`}
        {...tipProps('Hide this panel')}
      >
        <X size={15} aria-hidden />
      </button>
    </div>
  );
}

function BookmarksBody({ session }: { session: DocumentSession }) {
  const currentPage = useAppStore((state) => state.currentPage);
  const api = useViewerApi();
  const { document } = usePdfDocument(session.bytes, session.id);
  const { bookmarks, isLoading, reload } = useBookmarks(session.id, document);
  const editor = useBookmarkEditor(session.id, reload);
  return (
    <BookmarkTree
      bookmarks={bookmarks}
      isLoading={isLoading}
      currentPage={currentPage}
      busy={editor.busy}
      error={editor.error}
      onSelect={(page) => api?.goToPage(page)}
      onCommit={(tree, receipt) => void editor.save(tree, receipt)}
    />
  );
}

function PagesBody({ session, width }: { session: DocumentSession; width: number }) {
  const currentPage = useAppStore((state) => state.currentPage);
  const { document } = usePdfDocument(session.bytes, session.id);
  return (
    <RailPagesTab
      key={session.id}
      session={session}
      document={document}
      currentPage={currentPage}
      width={thumbnailWidth(width)}
    />
  );
}

function PanelBody({ panel, width }: { panel: RailPanel; width: number }) {
  const session = useActiveSession();
  if (session === null) return <NoDocumentState job={NO_DOCUMENT_JOB[panel]} />;
  if (panel === 'pages') return <PagesBody session={session} width={width} />;
  if (panel === 'bookmarks') return <BookmarksBody session={session} />;
  return <CommentsPanel />;
}

const NO_DOCUMENT_JOB: Record<RailPanel, string> = {
  pages: 'see its pages',
  bookmarks: 'see and edit its bookmarks',
  comments: 'read and add comments',
};

/** Comments keeps its own, wider width; Pages and Bookmarks share one. */
function sizeOf(panel: RailPanel): PanelSize {
  return panel === 'comments' ? COMMENTS_RAIL_SIZE : RAIL_SIZE;
}

function RailPanelView({ panel }: { panel: RailPanel }) {
  const rail = usePanelWidth(sizeOf(panel), 'left');
  const panelRef = useFocusReturn<HTMLElement>(panel);
  return (
    <>
      <ResizeHandle control={rail} label="Side panel width" />
      <aside
        ref={panelRef}
        className="flex min-w-0 shrink-0 flex-col bg-armory-surface"
        style={{ width: `${rail.width}px` }}
        aria-label={RAIL_ENTRIES.find((entry) => entry.id === panel)?.title ?? panel}
      >
        <PanelHeader panel={panel} />
        <div key={panel} className="panel-enter flex min-h-0 flex-1 flex-col">
          <PanelBody panel={panel} width={rail.width} />
        </div>
      </aside>
    </>
  );
}

export function DocumentRail() {
  const panel = useLayoutStore((state) => state.railPanel);
  return (
    <>
      {panel !== null && <RailPanelView key={sizeOf(panel).storageKey} panel={panel} />}
      <RailStrip />
    </>
  );
}
