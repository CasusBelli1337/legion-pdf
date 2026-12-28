// #seam:ipc-contract
/**
 * The registration seam. Every handler module in this directory is wired up
 * here and nowhere else — one entry per build lane, so a lane owns its file
 * outright and never edits another's.
 */

import { tmpdir } from 'node:os';
import { app } from 'electron';
import { pathGrants } from '../services/path-grants';
import { registerAiHandlers } from './ai';
import { registerAppHandlers } from './app';
import { registerCommentHandlers } from './comments';
import { registerConvertHandlers } from './convert';
import { registerEditHandlers } from './edit';
import { registerEsignHandlers } from './esign';
import { registerExportHandlers } from './export';
import { registerFeedbackHandlers } from './feedback';
import { registerFileHandlers } from './file';
import { registerLeaveHandlers } from './leave';
import { registerOcrHandlers } from './ocr';
import { registerOpsHandlers } from './ops';
import { registerRedactHandlers } from './redact';
import { registerStampHandlers } from './stamp';
import { registerUpdateHandlers } from './update';
import type { IpcContext } from './context';
import { nameDocumentsWith, trustSender } from './guard';

export type { IpcContext } from './context';

/**
 * A request counts only when it comes from the top frame of the app's own
 * window. A conversion window, a sub-frame or a stray web contents is ignored.
 */
function fromAppWindow(context: IpcContext): Parameters<typeof trustSender>[0] {
  return (event) => {
    const contents = context.getWindow()?.webContents;
    return (
      contents !== undefined &&
      event.sender === contents &&
      event.senderFrame === contents.mainFrame
    );
  };
}

export function registerIpcHandlers(context: IpcContext): void {
  trustSender(fromAppWindow(context));
  nameDocumentsWith((docId) =>
    context.store.has(docId) ? context.store.session(docId).fileName : null
  );
  // From here on the disk doors refuse any path the ledger does not hold. The
  // app's own folders (settings, working files) are the only standing allowance.
  pathGrants.enforce([app.getPath('userData'), app.getPath('temp'), tmpdir()]);
  registerFileHandlers(context);
  registerOpsHandlers(context);
  registerStampHandlers(context);
  registerOcrHandlers(context);
  registerRedactHandlers(context);
  registerAiHandlers(context);
  registerEsignHandlers(context);
  registerAppHandlers(context);
  registerConvertHandlers(context);
  registerExportHandlers(context);
  registerEditHandlers(context);
  registerCommentHandlers(context);
  registerUpdateHandlers(context);
  registerFeedbackHandlers();
  registerLeaveHandlers(context);
}
