/**
 * A digitally signed PDF in the doc store: untouched bytes are written
 * untouched (so the signature still verifies), and bytes an op changed never
 * carry the old signature.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument, PDFName } from 'pdf-lib';
import { detectSignatures } from '@core/esign';
import { buildSignedPdf } from '@core/esign/signed-pdf.testkit';
import { QPDF_INPUT, QPDF_OUTPUT, runQpdf } from '@core/decrypt/qpdf';
import { DocStore } from './doc-store';
import { signatureStatus } from './signed-docs';

const require = createRequire(import.meta.url);

let workDir = '';
let store: DocStore;
let signed: Uint8Array;
let signedPath = '';

/** What any op does: parse, change something, write the whole file again. */
async function edited(bytes: Uint8Array): Promise<Uint8Array> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  document.catalog.set(PDFName.of('EditedAfterSigning'), PDFName.of('Yes'));
  return document.save({ updateFieldAppearances: false });
}

beforeEach(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'librarius-signed-'));
  store = new DocStore({ recentFilePath: join(workDir, 'state', 'recent.json') });
  signed = await buildSignedPdf({
    signatures: [{ signer: 'Daniel R. Ashford', signedAt: "D:20261201153000-08'00'" }],
  });
  signedPath = join(workDir, 'Settlement - signed.pdf');
  await writeFile(signedPath, signed);
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

describe('a signed PDF that is not changed', () => {
  it('saves byte for byte, under its own name or a new one', async () => {
    const session = await store.openFile(signedPath);
    const copyPath = join(workDir, 'Settlement - copy.pdf');
    await store.saveTo(session.id, copyPath);
    await store.saveTo(session.id, signedPath);

    expect(Buffer.compare(await readFile(copyPath), Buffer.from(signed))).toBe(0);
    expect(Buffer.compare(await readFile(signedPath), Buffer.from(signed))).toBe(0);
    const [signature] = await detectSignatures(new Uint8Array(await readFile(copyPath)));
    expect(signature?.intact).toBe(true);
  });

  it('reports its signature', async () => {
    const session = await store.openFile(signedPath);
    const status = await signatureStatus(store.bytes(session.id));
    expect(status.signatures.map((signature) => signature.signer)).toEqual(['Daniel R. Ashford']);
    expect(status.removed).toBeNull();
  });
});

describe('a signed PDF that an op changed', () => {
  it('is stored, and saved, without the stale signature', async () => {
    const session = await store.openFile(signedPath);
    const stale = await edited(store.bytes(session.id));
    expect((await detectSignatures(stale)).length).toBe(1);

    const after = await store.setBytes(session.id, stale);
    expect(after.pageCount).toBe(session.pageCount);
    expect(await detectSignatures(after.bytes)).toEqual([]);
    const status = await signatureStatus(store.bytes(session.id));
    expect(status.signatures).toEqual([]);
    expect(status.removed?.signatures[0]?.signer).toBe('Daniel R. Ashford');
    expect(status.removed?.picturesRemoved).toBe(1);

    await store.save(session.id);
    const onDisk = await PDFDocument.load(await readFile(signedPath));
    const plain = Buffer.from(await onDisk.save({ useObjectStreams: false })).toString('latin1');
    expect(plain).not.toContain('/ByteRange');
    expect(plain).toContain('/EditedAfterSigning');
  });

  it('remembers the removal through later edits', async () => {
    const session = await store.openFile(signedPath);
    await store.setBytes(session.id, await edited(store.bytes(session.id)));
    await store.setBytes(session.id, await edited(store.bytes(session.id)));
    const status = await signatureStatus(store.bytes(session.id));
    expect(status.removed?.signatures[0]?.signer).toBe('Daniel R. Ashford');
  });

  it('is signed again after Undo, and saves byte for byte', async () => {
    const session = await store.openFile(signedPath);
    await store.setBytes(session.id, await edited(store.bytes(session.id)));
    await store.undo(session.id);

    const status = await signatureStatus(store.bytes(session.id));
    expect(status.signatures.length).toBe(1);
    expect(status.removed).toBeNull();
    expect(store.session(session.id).dirty).toBe(false);
    await store.save(session.id);
    expect(Buffer.compare(await readFile(signedPath), Buffer.from(signed))).toBe(0);

    await store.redo(session.id);
    expect((await signatureStatus(store.bytes(session.id))).removed).not.toBeNull();
  });

  it('a new document made from signed pages does not carry the signature', async () => {
    const adopted = await store.adopt(await edited(signed), 'Settlement - pages.pdf');
    expect(await detectSignatures(adopted.bytes)).toEqual([]);
    const status = await signatureStatus(store.bytes(adopted.id));
    expect(status.removed?.signatures[0]?.signer).toBe('Daniel R. Ashford');
  });

  it('leaves an unsigned document exactly as the op wrote it', async () => {
    const plain = await PDFDocument.create();
    plain.addPage([612, 792]);
    const path = join(workDir, 'plain.pdf');
    await writeFile(path, await plain.save());
    const session = await store.openFile(path);
    const next = await edited(store.bytes(session.id));
    expect((await store.setBytes(session.id, next)).bytes).toBe(next);
  });
});

/** The way an owner-password court form is locked: no password to open, encrypted all the same. */
async function locked(bytes: Uint8Array): Promise<Uint8Array> {
  const wasm = new Uint8Array(await readFile(require.resolve('@jspawn/qpdf-wasm/qpdf.wasm')));
  const args = ['--encrypt', '', 'owner-secret', '256', '--', QPDF_INPUT, QPDF_OUTPUT];
  const { output } = await runQpdf(wasm, args, bytes);
  if (output === null) throw new Error('Encrypting the fixture produced no output.');
  return output;
}

describe('a signed PDF that is also password-protected', () => {
  it('opens without the signature it can no longer hold, and says it went on unlocking', async () => {
    const lockedPath = join(workDir, 'Settlement - locked.pdf');
    await writeFile(lockedPath, await locked(signed));

    const session = await store.openFile(lockedPath);

    expect(session.dirty).toBe(false);
    expect(await detectSignatures(store.bytes(session.id))).toEqual([]);
    const status = await signatureStatus(store.bytes(session.id));
    expect(status.removed?.signatures[0]?.signer).toBe('Daniel R. Ashford');
    expect(status.removed?.unlocked).toBe(true);
  });

  it('never writes a stale signature on an unchanged save', async () => {
    const lockedPath = join(workDir, 'Settlement - locked.pdf');
    await writeFile(lockedPath, await locked(signed));
    const session = await store.openFile(lockedPath);

    await store.save(session.id);

    expect(await detectSignatures(new Uint8Array(await readFile(lockedPath)))).toEqual([]);
  });

  it('asks nothing about an unsigned file that was only unlocked', async () => {
    const plain = await PDFDocument.create();
    plain.addPage([612, 792]);
    const path = join(workDir, 'Form - locked.pdf');
    await writeFile(path, await locked(await plain.save()));

    const session = await store.openFile(path);

    expect((await signatureStatus(store.bytes(session.id))).removed).toBeNull();
  });
});

it('names the page an edit rewrote, and no more, when a signature comes off another page', async () => {
  const news: unknown[] = [];
  const watched = new DocStore({
    recentFilePath: join(workDir, 'state', 'recent.json'),
    onPagesMoved: (_docId, what) => news.push(what),
  });
  const { id } = await watched.openFile(signedPath);
  await watched.setBytes(id, await edited(signed), undefined, undefined, undefined, [1]);
  await watched.setBytes(id, await edited(watched.bytes(id)), undefined, undefined, undefined, [1]);
  expect(news).toEqual([{ changed: [1] }, { changed: [1] }]);
});
