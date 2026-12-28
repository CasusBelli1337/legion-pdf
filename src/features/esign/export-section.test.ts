/**
 * A fillable copy is written from the document in main. Answers typed on the
 * page live in the renderer until they are written in, so the copy must commit
 * them first – the e-sign upload once went out without them (red team round 6).
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Export for Acrobat', () => {
  it('writes typed form answers into the document before the copy is made', () => {
    const source = readFileSync(resolve(__dirname, 'export-section.tsx'), 'utf8');
    const commit = source.indexOf('await commitFormValuesFor(docId)');
    const write = source.indexOf('window.librarius.esign.exportFillable(');
    expect(commit).toBeGreaterThan(-1);
    expect(write).toBeGreaterThan(commit);
  });
});
