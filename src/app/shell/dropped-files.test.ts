/**
 * A drop must never lose files without a word: 201 dropped PDFs used to be
 * refused whole by main's schema and swallowed by an empty catch.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { CLAIM_BATCH, claimDroppedPdfs } from './dropped-files';

const names = (count: number): string[] =>
  Array.from({ length: count }, (_unused, index) => `exhibit-${index + 1}.pdf`);

describe('claiming dropped PDFs', () => {
  it('claims a drop larger than one batch in batches and opens all of it', async () => {
    const claim = vi.fn((files: string[]) => Promise.resolve(files.map((file) => `/in/${file}`)));
    const dropped = names(CLAIM_BATCH + 1);
    const result = await claimDroppedPdfs(dropped, claim);
    expect(claim.mock.calls.map(([files]) => files.length)).toEqual([CLAIM_BATCH, 1]);
    expect(result.paths).toHaveLength(CLAIM_BATCH + 1);
    expect(result.notice).toBeNull();
  });

  it('says how many files main did not grant', async () => {
    const result = await claimDroppedPdfs(names(3), (files) =>
      Promise.resolve(files.slice(0, 1).map((file) => `/in/${file}`))
    );
    expect(result.paths).toEqual(['/in/exhibit-1.pdf']);
    expect(result.notice).toBe(
      '2 of the 3 dropped files could not be opened – use Open for those.'
    );
  });

  it('says so when the claim itself fails, instead of doing nothing', async () => {
    const result = await claimDroppedPdfs(names(1), () => Promise.reject(new Error('refused')));
    expect(result).toEqual({
      paths: [],
      notice: 'The dropped file could not be opened – use Open instead.',
    });
  });

  it('matches the limit main enforces', () => {
    const schema = readFileSync(
      resolve(__dirname, '../../../electron/ipc/schemas/file.ts'),
      'utf8'
    );
    expect(schema).toContain(
      `'file:claimDrops': z.tuple([z.array(dropClaim).max(${CLAIM_BATCH})])`
    );
  });
});
