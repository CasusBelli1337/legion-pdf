import { PDFDocument, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { scrubMetadata } from './scrub';

/**
 * Lane 13's note: Remove hidden information on a file with nothing to remove
 * marked the unchanged document as changed (tab dot, Undo offered). The very
 * same bytes now go back, and the store only marks a document changed when it
 * is handed different bytes.
 */

async function cleanPage(): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const font = await document.embedFont(StandardFonts.Helvetica);
  document.addPage([300, 300]).drawText('Ashford v. Perrin Vale', { x: 20, y: 200, font });
  return document.save();
}

const OPTIONS = {
  clearInfoDict: true,
  clearXmp: true,
  removeAttachments: true,
  removeComments: true,
};

describe('Remove hidden information on a file with nothing to remove', () => {
  it('hands back the very same bytes, so nothing is marked as changed', async () => {
    const bytes = await cleanPage();
    const result = await scrubMetadata(bytes, OPTIONS);
    expect(result.detail.clearedFields).toEqual([]);
    expect(result.bytes).toBe(bytes);
  });

  it('still writes a new file when something was removed', async () => {
    const document = await PDFDocument.load(await cleanPage());
    document.setTitle('Ashford settlement draft');
    const bytes = await document.save();
    const result = await scrubMetadata(bytes, OPTIONS);
    expect(result.detail.clearedFields.join(' ')).toContain('Document properties');
    expect(result.bytes).not.toBe(bytes);
  });
});
