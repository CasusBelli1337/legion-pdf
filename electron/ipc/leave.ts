// #seam:ipc-contract
/**
 * leave:* handlers – the page's half of the "before it leaves" gate
 * (`../services/leave-gate.ts`). Both read the document's bytes from the store
 * by id: the page never hands over what is surveyed or what is allowed.
 */

import { IPC } from '@shared/ipc';
import { leaveGate } from '../services/leave-gate';
import type { IpcContext } from './context';
import { handle } from './guard';

export function registerLeaveHandlers({ store }: IpcContext): void {
  handle(IPC.leave.survey, (_event, docId, exit) =>
    leaveGate.survey(docId, exit, store.bytes(docId), store.session(docId).dirty)
  );

  handle(IPC.leave.allow, (_event, docId, exit, remember) =>
    leaveGate.allow(docId, exit, store.bytes(docId), remember)
  );
}
