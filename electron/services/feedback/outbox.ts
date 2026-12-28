/**
 * The feedback outbox: `<userData>/feedback/outbox.json`. A piece is written
 * here BEFORE anything is sent and leaves only when the server says it is
 * stored, so a dropped connection, a crash or a closed laptop never loses what
 * the attorney typed.
 *
 * No silent loss, in either direction: a file that cannot be read is moved
 * aside (`outbox.json.unreadable-<time>`), never overwritten; a piece the
 * server refuses for good is kept in `setAside` with the reason, never sent
 * again and never dropped; a full outbox refuses the new piece out loud.
 */

import { mkdir, readFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { platformWords } from '@shared/platform';
import { ESIGN_INTEREST_TOPIC } from '@shared/options-feedback';
import type { FeedbackPayload } from '@shared/options-feedback';
import { writeFileAtomic } from '../atomic-write';

/** More than this many waiting means something is wrong; the next piece is refused. */
export const OUTBOX_WAITING_MAX = 50;

export interface WaitingPiece {
  payload: FeedbackPayload;
  /** Sends tried so far. */
  tries: number;
}

export interface AsidePiece {
  payload: FeedbackPayload;
  why: string;
  at: string;
}

interface OutboxFile {
  version: 1;
  waiting: WaitingPiece[];
  setAside: AsidePiece[];
}

const EMPTY: OutboxFile = { version: 1, waiting: [], setAside: [] };

function isPayload(value: unknown): value is FeedbackPayload {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate['id'] === 'string' && typeof candidate['words'] === 'string';
}

function hasPayload(value: unknown): value is { payload: FeedbackPayload } {
  return (
    typeof value === 'object' &&
    value !== null &&
    isPayload((value as Record<string, unknown>)['payload'])
  );
}

function parse(text: string): OutboxFile | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null) return null;
  const file = raw as Record<string, unknown>;
  const waiting = file['waiting'];
  const setAside = file['setAside'];
  if (file['version'] !== 1 || !Array.isArray(waiting) || !Array.isArray(setAside)) return null;
  if (![...waiting, ...setAside].every(hasPayload)) return null;
  return { version: 1, waiting: waiting as WaitingPiece[], setAside: setAside as AsidePiece[] };
}

/**
 * What stays when `next` is added. An e-signatures answer takes the place of an
 * earlier one that has not gone yet: the attorney changed it, so the old one is
 * no longer their answer. Nothing else is ever replaced.
 */
function keptBeside(waiting: readonly WaitingPiece[], next: FeedbackPayload): WaitingPiece[] {
  if (next.topic !== ESIGN_INTEREST_TOPIC.id) return [...waiting];
  return waiting.filter((piece) => piece.payload.topic !== ESIGN_INTEREST_TOPIC.id);
}

export class OutboxFullError extends Error {
  constructor() {
    super(
      `${OUTBOX_WAITING_MAX} pieces of feedback are already waiting on ${platformWords().thisComputer} to be sent, so this one was not saved. Your words are still here.`
    );
  }
}

export class FeedbackOutbox {
  private readonly filePath: string;
  private readonly now: () => Date;
  /** Every change runs after the one before it, so two never interleave. */
  private queue: Promise<unknown> = Promise.resolve();
  private movedAside: string | null = null;

  constructor(filePath: string, now: () => Date = () => new Date()) {
    this.filePath = filePath;
    this.now = now;
  }

  /** The name of a damaged outbox that was moved aside in this run, if any. */
  get problem(): string | null {
    return this.movedAside === null
      ? null
      : `The file of waiting feedback could not be read. It was kept aside as ${this.movedAside}, and a new one was started.`;
  }

  waiting(): Promise<WaitingPiece[]> {
    return this.run(async (file) => ({ file: null, value: file.waiting }));
  }

  /** Saves a piece. A piece with the same id is not added twice. */
  add(payload: FeedbackPayload): Promise<void> {
    return this.run(async (file) => {
      if (file.waiting.some((piece) => piece.payload.id === payload.id)) {
        return { file: null, value: undefined };
      }
      const kept = keptBeside(file.waiting, payload);
      if (kept.length >= OUTBOX_WAITING_MAX) throw new OutboxFullError();
      return {
        file: { ...file, waiting: [...kept, { payload, tries: 0 }] },
        value: undefined,
      };
    });
  }

  /** The server has it: the piece leaves the PC. */
  remove(id: string): Promise<void> {
    return this.change((file) => ({
      ...file,
      waiting: file.waiting.filter((piece) => piece.payload.id !== id),
    }));
  }

  countTry(id: string): Promise<void> {
    return this.change((file) => ({
      ...file,
      waiting: file.waiting.map((piece) =>
        piece.payload.id === id ? { ...piece, tries: piece.tries + 1 } : piece
      ),
    }));
  }

  /** The server will never take it: kept with the reason, out of the send list. */
  setAside(id: string, why: string): Promise<void> {
    return this.change((file) => {
      const piece = file.waiting.find((candidate) => candidate.payload.id === id);
      if (piece === undefined) return file;
      return {
        ...file,
        waiting: file.waiting.filter((candidate) => candidate !== piece),
        setAside: [...file.setAside, { payload: piece.payload, why, at: this.now().toISOString() }],
      };
    });
  }

  private change(next: (file: OutboxFile) => OutboxFile): Promise<void> {
    return this.run(async (file) => ({ file: next(file), value: undefined }));
  }

  private run<T>(
    work: (file: OutboxFile) => Promise<{ file: OutboxFile | null; value: T }>
  ): Promise<T> {
    const step = this.queue.then(async () => {
      const result = await work(await this.load());
      if (result.file !== null) await this.save(result.file);
      return result.value;
    });
    this.queue = step.catch(() => undefined);
    return step;
  }

  private async load(): Promise<OutboxFile> {
    let text: string;
    try {
      text = await readFile(this.filePath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return EMPTY;
      throw error;
    }
    const file = parse(text);
    if (file !== null) return file;
    const aside = `${this.filePath}.unreadable-${this.now().toISOString().replace(/[:.]/g, '-')}`;
    await rename(this.filePath, aside);
    this.movedAside = aside;
    return EMPTY;
  }

  private async save(file: OutboxFile): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    await writeFileAtomic(this.filePath, Buffer.from(`${JSON.stringify(file, null, 2)}\n`, 'utf8'));
  }
}
