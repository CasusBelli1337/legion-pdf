/// <reference types="node" />
/**
 * Word renders one document at a time and takes ten seconds or more, so a
 * battery of real filings renders each distinct .docx once: the PDF is kept
 * under the hash of the .docx bytes, and a lock file keeps several battery
 * processes from asking the Word VM for two renders at once.
 */

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import JSZip from 'jszip';
import { RENDER_SCRIPT } from './word-render';

const run = promisify(execFile);

/**
 * A .docx's identity: its parts' names and contents, not the zip's bytes — the
 * packer stamps the time into the archive and the properties, so two exports
 * of the same document differ byte for byte and render the same.
 */
export async function docxIdentity(bytes: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  const hash = createHash('sha256');
  const names = Object.keys(zip.files)
    .filter((name) => !name.startsWith('docProps/') && zip.files[name]?.dir !== true)
    .sort();
  for (const name of names) {
    hash.update(name);
    hash.update(await (zip.file(name) as JSZip.JSZipObject).async('uint8array'));
  }
  return hash.digest('hex');
}

/** Word's PDF of this .docx, from the cache when the same bytes were rendered before. */
export async function renderCached(docxPath: string, cacheDir: string): Promise<string> {
  await mkdir(cacheDir, { recursive: true });
  const cached = path.join(cacheDir, `${await docxIdentity(await readFile(docxPath))}.pdf`);
  if (existsSync(cached)) return cached;
  const scratch = await mkdtemp(path.join(tmpdir(), 'wb-'));
  const shortDocx = path.join(scratch, 'd.docx');
  await copyFile(docxPath, shortDocx);
  const lock = path.join(cacheDir, '.word.lock');
  const { stdout, stderr } = await run('flock', [lock, 'bash', RENDER_SCRIPT, shortDocx, scratch], {
    timeout: 900_000,
    maxBuffer: 1 << 24,
  });
  if (!/Rendered \(real Word\)/.test(`${stdout}\n${stderr}`)) {
    throw new Error(`Word did not render ${path.basename(docxPath)}: ${stderr.slice(-400)}`);
  }
  await copyFile(path.join(scratch, 'd.pdf'), cached);
  return cached;
}
