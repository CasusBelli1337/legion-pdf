/**
 * The Centurion dock panel: the keys form until there is a key, then the chat –
 * one row of settings, the conversation, one box to type in.
 * It only ever learns whether a key exists - the key itself lives in the main
 * process and is never sent here (engineering rule 4).
 */

import { useEffect } from 'react';
import type { AiSettings } from '@shared/centurion-models';
import type { DocumentSession } from '@shared/types';
import { useActiveSession, useAppStore } from '@renderer/app/store';
import { NoDocumentState } from '@renderer/app/shell/no-document-state';
import { ScanNotice } from '@renderer/app/shell/scan-notice';
import { Working } from '@renderer/components/panel';
import { useViewerApi } from '@renderer/components/viewer';
import { askCenturion, decideTool, subscribeToChunks } from './centurion-actions';
import { hasAnyKey } from './centurion-setup';
import { refreshSettings } from './centurion-setup-actions';
import { EMPTY_THREAD, useCenturionStore } from './centurion-store';
import { ChatHeader } from './chat-header';
import { Composer } from './composer';
import { FirstRun } from './keys-form';
import { MessageList } from './message-list';

interface ChatProps {
  settings: AiSettings;
  session: DocumentSession;
  currentPage: number;
}

function Chat({ settings, session, currentPage }: ChatProps) {
  const api = useViewerApi();
  const busy = useCenturionStore((state) => state.askingDocId !== null);
  // EMPTY_THREAD, never blankThread(): a fresh object here would make the
  // snapshot unstable and React would re-render this panel forever.
  const thread = useCenturionStore((state) => state.threads[session.id] ?? EMPTY_THREAD);
  const { setToolsEnabled } = useCenturionStore.getState();
  const selection = {
    mode: thread.contextMode,
    from: thread.rangeFrom,
    to: thread.rangeTo,
    currentPage,
    pageCount: session.pageCount,
  };
  const ask = (question: string): void => void askCenturion(session, currentPage, question);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ChatHeader settings={settings} document={{ session, selection, busy }} />
      <MessageList
        // Each document's conversation keeps its own place.
        key={`list-${session.id}`}
        thread={thread}
        docId={session.id}
        lead={<ScanNotice session={session} effect="Centurion has no words to read on them" />}
        onAsk={ask}
        onDecide={(card, approved) => void decideTool(card, approved, api)}
      />
      {/* Keyed by document: a half-typed question belongs to the tab it was
          typed in, and must not follow the attorney to the next document. */}
      <Composer
        key={`composer-${session.id}`}
        busy={busy}
        toolsEnabled={thread.toolsEnabled}
        onToolsChange={(enabled) => setToolsEnabled(session.id, enabled)}
        onSend={ask}
      />
    </div>
  );
}

export function CenturionPanel() {
  const session = useActiveSession();
  const currentPage = useAppStore((state) => state.currentPage);
  const settings = useCenturionStore((state) => state.settings);

  useEffect(() => subscribeToChunks(), []);
  useEffect(() => {
    void refreshSettings();
  }, []);

  if (settings === null) {
    return (
      <div className="p-4">
        <Working phase="Checking for a saved API key…" percent={null} />
      </div>
    );
  }
  if (!hasAnyKey(settings)) return <FirstRun settings={settings} />;
  if (session === null) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <ChatHeader settings={settings} document={null} />
        <NoDocumentState job="ask Centurion about it" />
      </div>
    );
  }
  return <Chat settings={settings} session={session} currentPage={currentPage} />;
}
