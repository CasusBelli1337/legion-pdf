/**
 * The anonymous id a piece of feedback carries: 32 random hex characters, made
 * once per install and kept in userData. It exists so the server can limit one
 * install's pieces and the owner can see "the same person wrote these two". It
 * comes from the random generator alone – never from hardware, the Windows
 * account, the machine name or a licence.
 */

import { randomBytes } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { writeFileAtomic } from '../atomic-write';

const SHAPE = /^[0-9a-f]{32}$/;

export async function readOrCreateInstallId(filePath: string): Promise<string> {
  try {
    const kept = (await readFile(filePath, 'utf8')).trim();
    if (SHAPE.test(kept)) return kept;
  } catch {
    // Missing or unreadable: a new one is made below.
  }
  const made = randomBytes(16).toString('hex');
  await mkdir(dirname(filePath), { recursive: true });
  await writeFileAtomic(filePath, Buffer.from(`${made}\n`, 'utf8'));
  return made;
}
