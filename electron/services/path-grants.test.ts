import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NOT_GRANTED_MESSAGE } from '@shared/path-grants';
import { writeFileAtomic } from './atomic-write';
import { PathGrants, pathGrants } from './path-grants';
import { readPdfFile } from './pdf-intake';

function tokenOf(grants: PathGrants, use: string, path: string): string {
  const grant = grants.drainOutbox().find((item) => item.use === use && item.path === path);
  if (grant === undefined) throw new Error(`no ${use} grant was announced for ${path}`);
  return grant.token;
}

describe('the ledger', () => {
  it('hands a path back only for the use its token was issued for', () => {
    const grants = new PathGrants();
    grants.grantSource('/matters/a.pdf');
    const token = tokenOf(grants, 'source', '/matters/a.pdf');

    expect(grants.redeem(token, 'source')).toBe('/matters/a.pdf');
    expect(() => grants.redeem(token, 'output')).toThrow(NOT_GRANTED_MESSAGE);
    expect(() => grants.redeem(token, 'open')).toThrow(NOT_GRANTED_MESSAGE);
  });

  it('refuses a path, a made-up token and anything that is not a string', () => {
    const grants = new PathGrants();
    grants.grantSource('/matters/a.pdf');

    expect(() => grants.redeem('/matters/a.pdf', 'source')).toThrow(NOT_GRANTED_MESSAGE);
    expect(() => grants.redeem(`pt_${'A'.repeat(32)}`, 'source')).toThrow(NOT_GRANTED_MESSAGE);
    expect(() => grants.redeem({ path: '/matters/a.pdf' }, 'source')).toThrow(NOT_GRANTED_MESSAGE);
  });

  it('announces each grant once, and gives the same path the same token', () => {
    const grants = new PathGrants();
    grants.grantSource('/matters/a.pdf');
    grants.grantSource('/matters/a.pdf');

    expect(grants.drainOutbox()).toHaveLength(1);
    expect(grants.drainOutbox()).toEqual([]);
  });

  it('spends a save-dialog grant, and only that kind', () => {
    const grants = new PathGrants();
    grants.grantSaveFile('/out/Brief.docx');
    grants.grantFolder('/out/pages');
    const wire = grants.drainOutbox();
    const file = wire.find((item) => item.path === '/out/Brief.docx')?.token;
    const folder = wire.find((item) => item.path === '/out/pages' && item.use === 'output')?.token;

    grants.spend(file);
    grants.spend(folder);

    expect(() => grants.redeem(file, 'output')).toThrow(NOT_GRANTED_MESSAGE);
    expect(grants.redeem(folder, 'output')).toBe('/out/pages');
  });

  it('never makes a file the OS would run openable, whoever wrote it (R5-C1)', () => {
    const grants = new PathGrants();
    grants.noteWritten('/out/x.bat');
    grants.noteWritten('/out/page.hta');
    grants.grantShipped('/app/tool.exe');
    grants.noteWritten('/out/Brief.docx');

    const openable = grants.drainOutbox().filter((item) => item.use === 'open');
    expect(openable.map((item) => item.path)).toEqual(['/out/Brief.docx']);
  });

  it('lets an open document be shown in its folder (Document properties), never a type the OS runs', () => {
    const grants = new PathGrants();
    grants.noteDocumentFile('/matters/Ashford Opposition.pdf');
    grants.noteDocumentFile('/matters/run-me.bat');

    expect(grants.kindsOf('/matters/Ashford Opposition.pdf')).toEqual(['source', 'open']);
    expect(grants.kindsOf('/matters/run-me.bat')).toEqual(['source']);
  });

  it('takes a network path main was handed, and no device path from anyone', () => {
    const grants = new PathGrants();
    grants.grantSource('\\\\fileserver\\matters\\Ashford\\a.pdf');

    expect(grants.kindsOf('\\\\fileserver\\matters\\Ashford\\a.pdf')).toEqual(['source']);
    expect(() => grants.grantSource('\\\\.\\pipe\\secrets')).toThrow(NOT_GRANTED_MESSAGE);
  });
});

describe('the disk doors, once the ledger enforces', () => {
  let work: string;
  let own: string;

  beforeEach(async () => {
    work = await mkdtemp(join(tmpdir(), 'grants-work-'));
    own = await mkdtemp(join(tmpdir(), 'grants-own-'));
    pathGrants.reset();
    // Only `own` stands in for userData: the temp folder itself is NOT an own root here.
    pathGrants.enforce([own]);
  });

  afterEach(async () => {
    pathGrants.reset();
    await rm(work, { recursive: true, force: true });
    await rm(own, { recursive: true, force: true });
  });

  const bytes = new TextEncoder().encode('%PDF-1.4 not really');

  it('writes nowhere the attorney did not choose (R5-C1)', async () => {
    const target = join(work, 'Brief.pdf');

    await expect(writeFileAtomic(target, bytes)).rejects.toThrow(NOT_GRANTED_MESSAGE);
    await expect(readFile(target)).rejects.toThrow();
  });

  it('writes the file a save dialog returned, a document’s own file, and into a chosen folder', async () => {
    pathGrants.grantSaveFile(join(work, 'Saved.pdf'));
    pathGrants.noteDocumentFile(join(work, 'Opened.pdf'));
    pathGrants.grantFolder(join(work, 'pages'));

    await expect(writeFileAtomic(join(work, 'Saved.pdf'), bytes)).resolves.toBe(bytes.byteLength);
    await expect(writeFileAtomic(join(work, 'Opened.pdf'), bytes)).resolves.toBe(bytes.byteLength);
    await mkdir(join(work, 'pages'));
    await expect(writeFileAtomic(join(work, 'pages', 'p1.png'), bytes)).resolves.toBe(
      bytes.byteLength
    );
    await expect(writeFileAtomic(join(work, 'elsewhere', 'p1.png'), bytes)).rejects.toThrow(
      NOT_GRANTED_MESSAGE
    );
  });

  it('does not make a file openable just because it was written (R5-C1)', async () => {
    const target = join(work, 'Export.txt');
    pathGrants.grantSaveFile(target);

    await writeFileAtomic(target, bytes);

    // Only a handler that knows the attorney confirmed the save calls noteWritten.
    expect(pathGrants.kindsOf(target)).not.toContain('open');
  });

  it('holds even a chosen folder to the types the app produces', async () => {
    pathGrants.grantFolder(work);

    await expect(writeFileAtomic(join(work, 'page-1.png'), bytes)).resolves.toBe(bytes.byteLength);
    await expect(writeFileAtomic(join(work, 'x.bat'), bytes)).rejects.toThrow(/does not save/);
    await expect(writeFileAtomic(join(work, 'x.html'), bytes)).rejects.toThrow(/can be saved here/);
  });

  it('lets bulk OCR put a searchable PDF beside a source, and nothing else there', async () => {
    pathGrants.grantSource(join(work, 'Scan.pdf'));

    await expect(writeFileAtomic(join(work, 'Scan (searchable).pdf'), bytes)).resolves.toBe(
      bytes.byteLength
    );
    await expect(writeFileAtomic(join(work, 'Scan.txt'), bytes)).rejects.toThrow(
      NOT_GRANTED_MESSAGE
    );
  });

  it('keeps the app’s own folder writable, except for a type the OS runs', async () => {
    await expect(writeFileAtomic(join(own, 'outbox.json'), bytes)).resolves.toBe(bytes.byteLength);
    await expect(writeFileAtomic(join(own, 'x.cmd'), bytes)).rejects.toThrow(/does not save/);
  });

  it('reads only a granted source (R5-H4)', async () => {
    const secret = join(work, 'Privileged.pdf');
    await writeFile(secret, bytes);

    await expect(readPdfFile(secret)).rejects.toThrow(NOT_GRANTED_MESSAGE);
    pathGrants.grantSource(secret);
    await expect(readPdfFile(secret)).resolves.toBeInstanceOf(Uint8Array);
  });
});

describe('a path that came from a drop', () => {
  const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);
  const hashOf = (text: string): string => createHash('sha256').update(text).digest('hex');
  const path = '/matters/Exhibit A.pdf';

  it('may be read only as the content the page proved it held', () => {
    const grants = new PathGrants();
    grants.grantDropped(path, hashOf('dropped'));

    expect(() => grants.assertDroppedContent(path, bytesOf('dropped'))).not.toThrow();
    expect(() => grants.assertDroppedContent(path, bytesOf('swapped'))).toThrow(
      '"Exhibit A.pdf" changed after it was dropped here'
    );
  });

  it('is an ordinary source token like any other', () => {
    const grants = new PathGrants();
    grants.grantDropped(path, hashOf('dropped'));

    expect(grants.redeem(tokenOf(grants, 'source', path), 'source')).toBe(path);
  });

  it('is never anything but a PDF', () => {
    const grants = new PathGrants();
    expect(() => grants.grantDropped('/matters/page.html', hashOf('x'))).toThrow(
      NOT_GRANTED_MESSAGE
    );
    expect(grants.kindsOf('/matters/page.html')).toEqual([]);
  });

  it('does not put a tie on a file the attorney had already chosen', () => {
    const grants = new PathGrants();
    grants.grantSource(path);
    grants.grantDropped(path, hashOf('dropped'));

    expect(() => grants.assertDroppedContent(path, bytesOf('later version'))).not.toThrow();
  });

  it('is released by a choice main saw, not by the recent list', () => {
    const grants = new PathGrants();
    grants.grantDropped(path, hashOf('dropped'));

    grants.grantListed(path);
    expect(() => grants.assertDroppedContent(path, bytesOf('swapped'))).toThrow();

    grants.grantSource(path);
    expect(() => grants.assertDroppedContent(path, bytesOf('swapped'))).not.toThrow();
  });

  it('follows the app’s own save, and only for a path that has a tie', () => {
    const grants = new PathGrants();
    grants.grantDropped(path, hashOf('dropped'));
    grants.noteSavedContent(path, bytesOf('saved'));
    grants.noteSavedContent('/matters/Other.pdf', bytesOf('saved'));

    expect(() => grants.assertDroppedContent(path, bytesOf('saved'))).not.toThrow();
    expect(() => grants.assertDroppedContent(path, bytesOf('dropped'))).toThrow();
    expect(() => grants.assertDroppedContent('/matters/Other.pdf', bytesOf('x'))).not.toThrow();
  });

  it('is forgotten with the rest of the ledger', () => {
    const grants = new PathGrants();
    grants.grantDropped(path, hashOf('dropped'));
    grants.reset();

    expect(() => grants.assertDroppedContent(path, bytesOf('swapped'))).not.toThrow();
  });
});
