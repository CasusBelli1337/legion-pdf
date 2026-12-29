/**
 * The rule for a change that is made of several steps, and for everything that
 * has to wait until it is whole.
 *
 * The main process runs one request at a time on a document
 * (`electron/services/document-turns.ts`), but it cannot know that eight
 * highlight requests are one highlight. The window does: a change made here
 * runs inside `whileChanging`, which holds the document from its first step
 * until the new bytes are on screen, and whatever takes the document away –
 * Save, Save As, Close, Print, a redaction, an export – first awaits
 * `whenSettled`, which also says in the footer what it is waiting for.
 *
 * A change must not start another change on the same document inside its own
 * work: the second would wait for the first for ever.
 */

import { useAppStore } from './store';

interface Work {
  label: string;
  done: Promise<void>;
}

const queues = new Map<string, Work[]>();

/** True while a change made in this window is not whole yet. */
export function isBeingChanged(docId: string): boolean {
  return queues.has(docId);
}

/** Runs one change, however many steps it has, after any change already under way. */
export async function whileChanging<T>(
  docId: string,
  label: string,
  work: () => Promise<T>
): Promise<T> {
  const queue = queues.get(docId) ?? [];
  queues.set(docId, queue);
  const before = queue.at(-1)?.done;
  let finish = (): void => undefined;
  const mine: Work = { label, done: new Promise((resolve) => (finish = resolve)) };
  queue.push(mine);
  try {
    await before;
    return await work();
  } finally {
    queue.splice(queue.indexOf(mine), 1);
    if (queue.length === 0) queues.delete(docId);
    finish();
  }
}

/** "Highlighting the selection – saving as soon as it is done". */
export function waitingLine(label: string, next: string): string {
  return `${label} – ${next} as soon as it is done`;
}

function say(line: string | null): void {
  useAppStore.getState().setBusy(line);
}

/** The bytes a change made in the main process left: the tab must show and count them. */
export async function refresh(docId: string): Promise<void> {
  const { sessions, replaceSession } = useAppStore.getState();
  if (!sessions.some((session) => session.id === docId)) return;
  replaceSession(await window.librarius.file.read(docId));
}

/**
 * Resolves once every change on the document is whole – this window's and any
 * the main process is making (Centurion's). `next` is what the attorney asked
 * for and is waiting on: 'saving', 'closing', 'printing'.
 */
export async function whenSettled(docId: string, next: string): Promise<void> {
  const { file } = window.librarius;
  let waited = false;
  for (;;) {
    const mine = queues.get(docId)?.[0];
    const theirs = mine === undefined ? await file.underway(docId) : null;
    if (mine === undefined && theirs === null) break;
    waited = true;
    say(waitingLine(mine?.label ?? `Finishing ${theirs}`, next));
    if (mine !== undefined) await mine.done;
    else await file.settled(docId).then(() => refresh(docId));
  }
  if (waited) say(null);
}
