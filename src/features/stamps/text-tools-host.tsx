/**
 * Where the text tools live: mounted once by the shell for as long as the app
 * is open, drawing nothing of its own. Edit text, Add text and Cover and retype
 * all happen ON the page, so they need the viewer and the document — not a side
 * panel. Keeping them here is what lets the toolbar's Edit button work with the
 * dock shut and the document at full width.
 *
 * The body is keyed by document id, so a half-typed box never follows the
 * attorney to another tab. The armed tool itself is app-wide and stays armed.
 *
 * With no panel to carry instructions, the footer does: arming a tool says what
 * to do next, and a click that opened nothing says why.
 */

import { useEffect, useMemo, useRef } from 'react';
import {
  acquireDocument,
  releaseDocument,
  useViewerApi,
  type PageOverlayRenderer,
  type ViewerApi,
} from '@renderer/components/viewer';
import type { DocumentSession } from '@shared/types';
import { useTextPresenceCheck, type DocumentLender } from '@renderer/features/text';
import { useActiveSession, useAppStore } from '@renderer/app/store';
import { disarmTextTool, usePanelRequest } from './panel-request';
import { useTextEditing, type TextEditing } from './text-actions';
import { TextOverlay } from './text-overlay';
import { useMarkOverlay } from './use-mark-overlay';
import { useStampRunner } from './use-stamp-runner';
import { isShortcut } from '@renderer/lib/keys';

const OVERLAY_ID = 'text-whiteout-placement';

/** Edit text asks whether the document has words from the copy the viewer already opened. */
const VIEWER_COPY: DocumentLender = { acquire: acquireDocument, release: releaseDocument };

/** Rebuilt on every change, because registering an overlay does not re-render. */
function useTextOverlay(api: ViewerApi | null, editing: TextEditing): PageOverlayRenderer | null {
  const idle =
    editing.tool === 'off' && editing.editing === null && editing.blockEditing.block === null;
  return useMemo<PageOverlayRenderer | null>(
    () =>
      idle ? null : (context) => <TextOverlay api={api} context={context} editing={editing} />,
    [api, editing, idle]
  );
}

function typingOf(editing: TextEditing): 'none' | 'block' | 'box' {
  if (editing.blockEditing.block !== null) return 'block';
  return editing.editing === null ? 'none' : 'box';
}

/**
 * Tells the footer, and the Text tab if it is open, what a click came to. The
 * "which tool is armed" line is the shell's (app/shell/armed-tool.ts), one line
 * for every tool rather than a notice per lane.
 */
function useAnnouncements(docId: string, editing: TextEditing): void {
  const { blockEditing } = editing;
  const typing = typingOf(editing);
  const refusal = blockEditing.phase === 'idle' ? blockEditing.note : null;

  useEffect(() => {
    usePanelRequest.getState().setStatus({ typing, note: refusal?.text ?? null });
    if (refusal === null) return;
    const store = useAppStore.getState();
    if (refusal.kind === 'error') store.setError(refusal.text, docId);
    else store.setNotice(refusal.text, docId);
  }, [docId, refusal, typing]);
}

/**
 * Esc puts the armed tool away. An open editor handles its own Esc first (and
 * marks the event handled), so the first press leaves the text and the second
 * leaves the tool.
 */
function useEscapeToDisarm(isArmed: boolean): void {
  useEffect(() => {
    if (!isArmed) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (isShortcut(event, 'Escape') && !event.defaultPrevented) disarmTextTool();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isArmed]);
}

/**
 * Lets a save reach the paragraph that is open: while one is, the store holds
 * the way to write it into the document. Without this, Ctrl+S with a box open
 * saved the file without the words on screen and said "Saved".
 */
function useCommitOnSave(blockEditing: TextEditing['blockEditing']): void {
  const isOpen = blockEditing.block !== null;
  const latest = useRef(blockEditing.commit);
  useEffect(() => {
    latest.current = blockEditing.commit;
  });
  useEffect(() => {
    if (!isOpen) return;
    const { setCommitOpen } = usePanelRequest.getState();
    setCommitOpen(() => latest.current());
    return () => setCommitOpen(null);
  }, [isOpen]);
}

function TextTools({ session }: { session: DocumentSession }) {
  const api = useViewerApi();
  const runner = useStampRunner(session.id);
  const editing = useTextEditing(session, runner);

  useMarkOverlay(api, OVERLAY_ID, useTextOverlay(api, editing));
  useTextPresenceCheck(session.bytes, VIEWER_COPY);
  useAnnouncements(session.id, editing);
  useEscapeToDisarm(editing.tool !== 'off');
  useCommitOnSave(editing.blockEditing);
  return null;
}

export function TextToolsHost() {
  const session = useActiveSession();
  const hasDocument = session !== null;
  // A tool armed over nothing would spring to life on the next file opened.
  useEffect(() => {
    if (!hasDocument) disarmTextTool();
  }, [hasDocument]);
  return session === null ? null : <TextTools key={session.id} session={session} />;
}
