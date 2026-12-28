// #seam:ipc-contract
/**
 * file:* handlers — open dialog, read, save, save as, recent list, close,
 * undo/redo. No handler here takes a path the renderer typed: a file is named
 * by the token of a grant main made (`services/path-grants.ts`), and there is
 * deliberately no "save to this path" channel. The dialogs themselves live in
 * services/native-dialogs so the unsaved-work guard raises the very same Save As.
 */

import { IPC } from '@shared/ipc';
import type { SignatureStatus } from '@shared/signed-pdf';
import type { RecentFile, UndoResult, UndoState } from '@shared/types';
import { forWindow, readPart } from '../services/document-parts';
import { documentTurns } from '../services/document-turns';
import { DropClaims, NODE_CLAIM_DEPS } from '../services/drop-claims';
import {
  askYesNo,
  chooseFolderDialog,
  openPdfDialog,
  saveAsWithDialog,
} from '../services/native-dialogs';
import { pathGrants } from '../services/path-grants';
import { openFilePlainly } from '../services/plain-open';
import { signatureStatus } from '../services/signed-docs';
import type { IpcContext } from './context';
import { handle } from './guard';

export function registerFileHandlers(context: IpcContext): void {
  registerOpenHandlers(context);
  registerSaveHandlers(context);
  registerRecentHandlers(context);
  registerHistoryHandlers(context);
}

/**
 * The history lives in the doc store, alongside the bytes it steps between, so
 * these three are pass-throughs. `applied: false` is an honest no-op answer —
 * the end of the history is not a failure — and the state fields always
 * describe the document as it stands AFTER the call. An applied step also
 * carries the `tag` of the change it stepped over, straight from the store, so
 * the renderer can roll its own state back with the bytes.
 */
function registerHistoryHandlers({ store }: IpcContext): void {
  handle(IPC.file.undo, (_event, docId): Promise<UndoResult> => {
    return store.undo(docId);
  });

  handle(IPC.file.redo, (_event, docId): Promise<UndoResult> => {
    return store.redo(docId);
  });

  handle(IPC.file.undoState, (_event, docId): UndoState => {
    return store.undoState(docId);
  });
}

/** Asked by main, in a native prompt, before a dropped network file is touched at all. */
function confirmShare(context: IpcContext, share: string): Promise<boolean> {
  return askYesNo(context.getWindow(), {
    title: 'Open from the network',
    message: `Open the files you dropped from ${share}?`,
    detail:
      'They are on a network location. Choose Open only if you dropped them yourself ' +
      'and you know this server.',
    yes: 'Open',
    no: 'Do not open',
  });
}

function registerOpenHandlers(context: IpcContext): void {
  const { store, getWindow } = context;
  // Made once, when the handlers are: its guessing budget belongs to the run,
  // not to a page, so a reload or a new window starts with what is left of it.
  const drops = new DropClaims({
    ...NODE_CLAIM_DEPS,
    confirmShare: (share) => confirmShare(context, share),
    grant: (path, sha256) => pathGrants.grantDropped(path, sha256),
  });

  handle(IPC.file.openDialog, () => openPdfDialog(getWindow()));
  handle(IPC.file.claimDrops, (_event, claims) => drops.accept(claims));
  handle(IPC.file.open, async (_event, filePath, options) =>
    forWindow(await openFilePlainly(store, filePath, options))
  );
  handle(IPC.file.read, (_event, docId) => forWindow(store.session(docId)));
  handle(IPC.file.readPart, (_event, docId, version, offset) =>
    readPart(store.versions(docId), version, offset)
  );
  handle(IPC.file.signatures, (_event, docId): Promise<SignatureStatus> =>
    signatureStatus(store.bytes(docId))
  );
  handle(IPC.file.close, (_event, docId) => store.close(docId));
  handle(IPC.file.underway, (_event, docId) => documentTurns.underway(docId));
  // The guard has already waited (turn-table.ts): there is nothing left to do.
  handle(IPC.file.settled, (): void => undefined);
}

function registerSaveHandlers({ store, getWindow }: IpcContext): void {
  handle(IPC.file.save, (_event, docId) => store.save(docId));
  handle(IPC.file.saveAs, (_event, docId, suggestedName) =>
    saveAsWithDialog(store, getWindow(), docId, suggestedName)
  );
  handle(IPC.file.chooseFolder, () => chooseFolderDialog(getWindow()));
}

/** The list is main's own record of what the attorney opened, so each entry may be opened again. */
function granted(recent: RecentFile[]): RecentFile[] {
  for (const entry of recent) pathGrants.grantListed(entry.filePath);
  return recent;
}

function registerRecentHandlers({ store }: IpcContext): void {
  handle(IPC.file.recent, () => granted(store.recent()));
  handle(IPC.file.recentClear, () => store.clearRecent());
  handle(IPC.file.recentForget, (_event, filePath) => granted(store.forgetRecent(filePath)));
}
