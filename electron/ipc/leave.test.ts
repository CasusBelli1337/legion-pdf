import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument, PDFHexString, PDFName, StandardFonts } from 'pdf-lib';
import type { BrowserWindow } from 'electron';
import type { LeaveSurvey } from '@shared/carried';
import { IPC } from '@shared/ipc';
import type { IpcContext } from './context';

/**
 * R6-M2, at the handlers: a document that still carries comments, an
 * attachment or an author cannot be uploaded for signature – or printed with
 * its comments – by a call that skipped the question. What is captured is the
 * GUARDED handler, called the way an IPC message arrives, so this is also what
 * a taken-over page meets when it calls the upload channel directly.
 */

type Handler = (...args: unknown[]) => Promise<unknown>;
const handlers = new Map<string, Handler>();
const prompts: { message: string; detail: string }[] = [];
let answer = 0;
let whilePrompted: () => void = () => undefined;
const userData = mkdtempSync(join(tmpdir(), 'legion-pdf-leave-'));

vi.mock('electron', () => ({
  app: { getVersion: () => '0.1.0', getPath: () => userData, isPackaged: true },
  shell: {},
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (plain: string) => Buffer.from(plain, 'utf8'),
    decryptString: (stored: Buffer) => stored.toString('utf8'),
  },
  dialog: {
    showMessageBox: (...args: { message?: string; detail?: string }[]) => {
      const options = args.find((arg) => typeof arg.message === 'string');
      prompts.push({ message: options?.message ?? '', detail: options?.detail ?? '' });
      whilePrompted();
      return Promise.resolve({ response: answer });
    },
  },
  ipcMain: {
    handle: (channel: string, handler: Handler) => handlers.set(channel, handler),
    on: (channel: string, handler: Handler) => handlers.set(channel, handler),
  },
}));

const { registerAppHandlers } = await import('./app');
const { registerEsignHandlers } = await import('./esign');
const { registerLeaveHandlers } = await import('./leave');
const { trustSender } = await import('./guard');
const { valueOf } = await import('./guard.testkit');
const { NOT_ANSWERED } = await import('../services/leave-gate');

trustSender(() => true);
afterAll(() => rmSync(userData, { recursive: true, force: true }));

interface Held {
  bytes: Uint8Array;
  dirty: boolean;
}
const documents = new Map<string, Held>();
const printed: string[] = [];
const uploads: { pdfBase64: string }[] = [];

const context = {
  getWindow: () =>
    ({
      webContents: {
        print: (_options: unknown, done: (success: boolean, reason: string) => void) => {
          printed.push('printed');
          done(true, '');
        },
      },
    }) as unknown as BrowserWindow,
  store: {
    has: (docId: string) => documents.has(docId),
    bytes: (docId: string) => documents.get(docId)?.bytes ?? new Uint8Array(),
    session: (docId: string) => ({
      id: docId,
      fileName: 'Engagement letter.pdf',
      pageCount: 1,
      dirty: documents.get(docId)?.dirty ?? false,
    }),
  },
} as unknown as IpcContext;

registerAppHandlers(context);
registerLeaveHandlers(context);

function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const handler = handlers.get(channel);
  if (handler === undefined) throw new Error(`${channel} was never registered`);
  return valueOf<T>(handler(null, ...args));
}

async function pdf(carrying: 'comment' | 'attachment' | 'nothing'): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const font = await document.embedFont(StandardFonts.Helvetica);
  const page = document.addPage([612, 792]);
  page.drawText('Daniel R. Ashford retains Whitfield & Lowe LLP.', {
    x: 72,
    y: 700,
    size: 12,
    font,
  });
  if (carrying === 'comment') {
    const note = document.context.register(
      document.context.obj({
        Type: 'Annot',
        Subtype: 'Text',
        Rect: [400, 690, 420, 710],
        Contents: PDFHexString.fromText('ask about the retainer cap'),
      })
    );
    page.node.set(PDFName.of('Annots'), document.context.obj([note]));
    document.setAuthor('Dana Whitfield');
  }
  if (carrying === 'attachment') await document.attach(new Uint8Array([1, 2, 3]), 'notes.txt');
  return document.save({ useObjectStreams: false });
}

let nextId = 0;
async function open(carrying: 'comment' | 'attachment' | 'nothing', dirty = false) {
  nextId += 1;
  const docId = `doc-${nextId}`;
  documents.set(docId, { bytes: await pdf(carrying), dirty });
  return docId;
}

const REQUEST = {
  title: 'Engagement letter',
  message: 'Please sign.',
  requesterName: 'Dana Whitfield',
  requesterEmail: 'dana@example.com',
  signers: [{ id: 's1', name: 'Daniel R. Ashford', email: 'dashford@example.com' }],
  fields: [
    {
      id: 'f1',
      kind: 'signature',
      signerId: 's1',
      page: 1,
      rect: { x: 100, y: 100, width: 180, height: 40 },
      required: true,
    },
  ],
  delivery: 'links',
};

function send(docId: string): Promise<unknown> {
  return call(IPC.esign.createRequest, docId, REQUEST);
}

beforeEach(async () => {
  prompts.length = 0;
  uploads.length = 0;
  printed.length = 0;
  answer = 0;
  whilePrompted = () => undefined;
  // Registered afresh so each test has its own allowance of requests a minute.
  registerEsignHandlers(context);
  vi.stubGlobal('fetch', (_url: string, init: { body: string }) => {
    const sent = JSON.parse(init.body) as { pdfBase64: string };
    uploads.push(sent);
    const receipt = {
      envelopeId: 'env-1',
      title: 'Engagement letter',
      signers: [{ ...REQUEST.signers[0], url: 'https://sign.example.com/s/s1' }],
      expiresAt: '2027-01-01T00:00:00.000Z',
      emailed: false,
    };
    return Promise.resolve(new Response(JSON.stringify(receipt), { status: 200 }));
  });
  await call(IPC.esign.setService, 'https://sign.example.com', 'key-0123456789');
  prompts.length = 0;
});

describe('sending for signature (R6-M2)', () => {
  it('refuses the upload when the file carries something and nobody was asked', async () => {
    const docId = await open('comment');
    await expect(send(docId)).rejects.toThrow(NOT_ANSWERED.esign);
    expect(uploads).toHaveLength(0);
    // Refused before the native prompt: a page cannot reach it by skipping the strip.
    expect(prompts).toHaveLength(0);
  });

  it('uploads once the attorney chose to send it as it is, and the native prompt lists what it carries', async () => {
    const docId = await open('comment', true);
    const survey = await call<LeaveSurvey>(IPC.leave.survey, docId, 'esign');
    expect(survey.ask).toBe(true);
    expect(survey.unsaved).toBe(true);
    expect(survey.items.map((item) => item.kind)).toEqual(['comments', 'properties']);
    await call(IPC.leave.allow, docId, 'esign', false);
    await send(docId);
    expect(uploads).toHaveLength(1);
    expect(prompts[0]?.detail).toContain(
      'as it is open now, with your unsaved changes – not the file on your disk'
    );
    expect(prompts[0]?.detail).toContain('    1 comment or markup');
    expect(prompts[0]?.detail).toContain('    Document properties: author “Dana Whitfield”');
  });

  it('uploads the very bytes that were surveyed, even when the document changes during the prompt', async () => {
    const docId = await open('comment');
    const surveyed = documents.get(docId)?.bytes ?? new Uint8Array();
    await call(IPC.leave.survey, docId, 'esign');
    await call(IPC.leave.allow, docId, 'esign', false);
    const other = await pdf('attachment');
    whilePrompted = () => documents.set(docId, { bytes: other, dirty: true });
    await send(docId);
    expect(Buffer.from(uploads[0]?.pdfBase64 ?? '', 'base64').equals(Buffer.from(surveyed))).toBe(
      true
    );
  });

  it('asks again once the document has changed', async () => {
    const docId = await open('comment');
    await call(IPC.leave.survey, docId, 'esign');
    await call(IPC.leave.allow, docId, 'esign', false);
    documents.set(docId, { bytes: await pdf('attachment'), dirty: true });
    await expect(send(docId)).rejects.toThrow(NOT_ANSWERED.esign);
    expect((await call<LeaveSurvey>(IPC.leave.survey, docId, 'esign')).ask).toBe(true);
  });

  it('“do not ask again” covers later versions of that document, and the prompt still lists what goes', async () => {
    const docId = await open('comment');
    await call(IPC.leave.survey, docId, 'esign');
    await call(IPC.leave.allow, docId, 'esign', true);
    documents.set(docId, { bytes: await pdf('attachment'), dirty: true });
    expect((await call<LeaveSurvey>(IPC.leave.survey, docId, 'esign')).ask).toBe(false);
    await send(docId);
    expect(uploads).toHaveLength(1);
    expect(prompts[0]?.detail).toContain('    1 attached file');
    // It is one document's answer: another document is still asked.
    await expect(send(await open('comment'))).rejects.toThrow(NOT_ANSWERED.esign);
  });

  it('says nothing and asks nothing for a clean document', async () => {
    const docId = await open('nothing');
    const survey = await call<LeaveSurvey>(IPC.leave.survey, docId, 'esign');
    expect(survey).toEqual({ items: [], unsaved: false, ask: false });
    await send(docId);
    expect(uploads).toHaveLength(1);
    expect(prompts[0]?.detail).not.toContain('carries');
  });

  it('takes no answer for bytes it never surveyed', async () => {
    const docId = await open('comment');
    await expect(call(IPC.leave.allow, docId, 'esign', true)).rejects.toThrow(NOT_ANSWERED.esign);
    await expect(send(docId)).rejects.toThrow(NOT_ANSWERED.esign);
    // The refused upload surveyed the bytes for itself; that is not the question being put.
    await expect(call(IPC.leave.allow, docId, 'esign', true)).rejects.toThrow(NOT_ANSWERED.esign);
    // Nor is the question about printing the question about sending.
    await call(IPC.leave.survey, docId, 'print');
    await expect(call(IPC.leave.allow, docId, 'esign', true)).rejects.toThrow(NOT_ANSWERED.esign);
  });

  it('still uploads nothing when the attorney says no at the native prompt', async () => {
    const docId = await open('comment');
    await call(IPC.leave.survey, docId, 'esign');
    await call(IPC.leave.allow, docId, 'esign', false);
    answer = 1;
    await expect(send(docId)).rejects.toThrow('You chose not to send it');
    expect(uploads).toHaveLength(0);
  });
});

describe('printing (R6-M2)', () => {
  it('does not print a document with comments until the attorney has answered', async () => {
    const docId = await open('comment');
    await expect(call(IPC.app.print, docId)).rejects.toThrow(NOT_ANSWERED.print);
    expect(printed).toHaveLength(0);
    const survey = await call<LeaveSurvey>(IPC.leave.survey, docId, 'print');
    // Paper shows the comments' marks; the author in the properties is not on it.
    expect(survey.items.map((item) => item.kind)).toEqual(['comments']);
    await call(IPC.leave.allow, docId, 'print', false);
    await call(IPC.app.print, docId);
    expect(printed).toHaveLength(1);
  });

  it('prints without a question when nothing in the file shows on paper', async () => {
    const docId = await open('attachment');
    expect((await call<LeaveSurvey>(IPC.leave.survey, docId, 'print')).ask).toBe(false);
    await call(IPC.app.print, docId);
    expect(printed).toHaveLength(1);
  });

  it('an answer about printing is not an answer about sending', async () => {
    const docId = await open('comment');
    await call(IPC.leave.survey, docId, 'print');
    await call(IPC.leave.allow, docId, 'print', true);
    await expect(send(docId)).rejects.toThrow(NOT_ANSWERED.esign);
  });
});
