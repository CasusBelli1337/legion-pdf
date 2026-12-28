/**
 * Working folders this app makes in the temp folder, and how it knows a
 * leftover is its own (red team round 4: the start-up sweep removed a person's
 * own "legion-pdf-exports-for-client" folder, the QA driver's folder, and would
 * have taken a second running copy's live work).
 *
 * Every folder is made with an exact prefix and mkdtemp's six-character tail,
 * and gets an owner file at creation: the process id and when that process
 * started. temp-sweep.ts removes only a folder of exactly that shape, with that
 * file in it, whose owner is no longer running.
 */

import { mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const OWNER_FILE = '.legion-pdf-owner.json';

/** Every prefix the app makes folders with; each name is the prefix plus mkdtemp's six characters. */
export const OWNED_PREFIXES: readonly string[] = [
  'librarius-ocr-',
  'legion-pdf-html-',
  'legion-pdf-word-',
  'legion-pdf-excel-',
  'legion-pdf-powerpoint-',
];

const TAIL = /^[A-Za-z0-9]{6}$/;

/** True for a name this app could have made, and nothing else. */
export function isOwnedName(name: string): boolean {
  const prefix = OWNED_PREFIXES.find((candidate) => name.startsWith(candidate));
  return prefix !== undefined && TAIL.test(name.slice(prefix.length));
}

export interface Owner {
  pid: number;
  /** When the owning process started, ms since the epoch, rounded to the second. */
  startedAt: number;
}

/** This process, as an owner file records it. */
export function thisProcess(): Owner {
  return {
    pid: process.pid,
    startedAt: Math.round((Date.now() - process.uptime() * 1000) / 1000) * 1000,
  };
}

/** Makes `<root>/<prefix>XXXXXX` with its owner file. `prefix` must be one of OWNED_PREFIXES. */
export async function makeOwnedTempDir(root: string, prefix: string): Promise<string> {
  if (!OWNED_PREFIXES.includes(prefix)) {
    throw new Error(`"${prefix}" is not a working-folder prefix this app sweeps.`);
  }
  const directory = await mkdtemp(join(root, prefix));
  await writeFile(join(directory, OWNER_FILE), JSON.stringify(thisProcess()), 'utf8');
  return directory;
}

/** The owner an owner file names, or null when the file is not one this app wrote. */
export function readOwner(text: string): Owner | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { pid, startedAt } = parsed as Record<string, unknown>;
    return typeof pid === 'number' && typeof startedAt === 'number' ? { pid, startedAt } : null;
  } catch {
    return null;
  }
}
