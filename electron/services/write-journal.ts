/**
 * The list of temp files a save has in flight (`atomic-write.ts`).
 *
 * A save writes the whole document to a temp file beside the target and renames
 * it over. A power cut or a kill between those two steps leaves that temp file,
 * a full copy of a confidential document, in the attorney's folder. Nothing
 * about a PDF's bytes says "Legion PDF wrote this", so the only safe way to
 * clean up is to remember, on disk, exactly which paths were ours: the path is
 * written here before the temp file is created and struck out once it is gone.
 * `orphaned-writes.ts` reads what is left at start-up.
 *
 * The journal is a convenience, never a gate: a save must not fail because the
 * journal could not be written, so every disk error here is swallowed.
 */

import { randomBytes } from 'node:crypto';
import { open, readFile, rename, unlink } from 'node:fs/promises';
import { basename } from 'node:path';

/** `.lpdf-<24 hex>.tmp`: 96 random bits, and nothing of the document's name. */
const TEMP_NAME = /^\.lpdf-[0-9a-f]{24}\.tmp$/;

/** Far more saves than can be in flight at once; a bigger file is not ours. */
const MAX_ENTRIES = 256;
const MAX_JOURNAL_BYTES = 1024 * 1024;

export function newTempName(): string {
  return `.lpdf-${randomBytes(12).toString('hex')}.tmp`;
}

/** True only for a path whose file name is exactly one this app generates. */
export function isOurTempPath(path: string): boolean {
  return TEMP_NAME.test(basename(path));
}

function parseEntries(text: string): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((entry): entry is string => typeof entry === 'string' && isOurTempPath(entry))
    .slice(0, MAX_ENTRIES);
}

export class WriteJournal {
  /** Temp paths left by an earlier run, read once before this run adds its own. */
  private stale: string[] | null = null;
  private readonly inFlight = new Set<string>();
  /** One write at a time, so two saves cannot interleave their journal files. */
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly journalPath: string) {}

  /** What an earlier run left in flight. A missing or corrupt journal is an empty one. */
  async staleEntries(): Promise<string[]> {
    if (this.stale === null) {
      const text = await readFile(this.journalPath, 'utf8').catch(() => '');
      this.stale = text.length > MAX_JOURNAL_BYTES ? [] : parseEntries(text);
    }
    return [...this.stale];
  }

  /** Recorded (and flushed to disk) BEFORE the temp file exists. */
  add(tempPath: string): Promise<void> {
    return this.change(() => this.inFlight.add(tempPath));
  }

  remove(tempPath: string): Promise<void> {
    return this.change(() => this.inFlight.delete(tempPath));
  }

  /** The clean-up has dealt with these; `kept` could not be removed and stay listed. */
  settleStale(kept: readonly string[]): Promise<void> {
    return this.change(() => {
      this.stale = [...kept];
    });
  }

  private change(apply: () => void): Promise<void> {
    this.queue = this.queue.then(async () => {
      // Loaded first, or the first save of a run would overwrite what the last run left.
      await this.staleEntries();
      apply();
      await this.persist().catch(() => undefined);
    });
    return this.queue;
  }

  private async persist(): Promise<void> {
    const entries = [...(this.stale ?? []), ...this.inFlight];
    if (entries.length === 0) {
      await unlink(this.journalPath).catch(() => undefined);
      return;
    }
    const next = `${this.journalPath}.next`;
    const handle = await open(next, 'w', 0o600);
    try {
      await handle.writeFile(JSON.stringify(entries));
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(next, this.journalPath);
  }
}

let active: WriteJournal | null = null;

/** Main names the journal file (in userData) at start-up; tests leave it off. */
export function configureWriteJournal(journalPath: string | null): WriteJournal | null {
  active = journalPath === null ? null : new WriteJournal(journalPath);
  return active;
}

export function activeWriteJournal(): WriteJournal | null {
  return active;
}
