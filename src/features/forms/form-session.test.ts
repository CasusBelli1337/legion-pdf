import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentSession } from '@shared/types';
import { useAppStore } from '@renderer/app/store';
import { acquireDocument, releaseDocument } from '@renderer/components/viewer/pdf-document-cache';
import { loadDocument } from '@renderer/lib/pdfjs';
import type { PDFDocumentProxy } from '@renderer/lib/pdfjs';
import type { RawFieldObject } from './field-map';
import { formSessionFor, syncStorageIntoStore } from './form-session';
import { editsFor, useFormStore } from './form-store';
import { writeTypedAnswers } from './save-filling';

vi.mock('@renderer/lib/pdfjs', () => ({ loadDocument: vi.fn() }));

const DOC: DocumentSession = {
  id: 'form',
  filePath: '/matters/form.pdf',
  fileName: 'form.pdf',
  bytes: new Uint8Array([1]),
  pageCount: 1,
  dirty: false,
};

type Fields = Record<string, RawFieldObject[]>;
const fields = (value: string): Fields => ({ amount: [{ id: '1R', type: 'text', value }] });

function fakeDocument(fieldObjects: Promise<Fields | null>) {
  const storage = new Map<string, { value: string | boolean }>();
  const document = {
    getFieldObjects: () => fieldObjects,
    loadingTask: { destroy: vi.fn() },
    annotationStorage: {
      getRawValue: storage.get.bind(storage),
      setValue: storage.set.bind(storage),
    },
  } as unknown as PDFDocumentProxy;
  vi.mocked(loadDocument).mockResolvedValueOnce(document);
  return { storage };
}

function useBytes(byte: number): Uint8Array {
  const bytes = new Uint8Array([byte]);
  useAppStore.getState().replaceSession({ ...DOC, bytes });
  return bytes;
}

beforeEach(() => {
  releaseDocument(DOC.bytes);
  useAppStore.setState({ sessions: [DOC], activeId: DOC.id, notice: null });
  useFormStore.setState({ edits: {}, fieldCounts: {} });
});

afterEach(() => vi.unstubAllGlobals());

describe('typed answers across form redraws', () => {
  it('ignores events from the outgoing page as soon as new bytes arrive', async () => {
    const old = fakeDocument(Promise.resolve(fields('')));
    const outgoing = await acquireDocument(DOC.bytes);
    const oldSession = await formSessionFor(outgoing, DOC.id);
    old.storage.set('1R', { value: '5' });
    syncStorageIntoStore(oldSession, outgoing, DOC.id);
    expect(editsFor(DOC.id)).toEqual({ amount: '5' });

    useFormStore.getState().replaceEdits(DOC.id, { amount: '50' });
    const bytes = useBytes(2);
    old.storage.set('1R', { value: '5' });
    syncStorageIntoStore(oldSession, outgoing, DOC.id);
    expect(editsFor(DOC.id)).toEqual({ amount: '50' });

    const fresh = fakeDocument(Promise.resolve(fields('5')));
    const current = await acquireDocument(bytes);
    const session = await formSessionFor(current, DOC.id);
    expect(fresh.storage.get('1R')).toEqual({ value: '50' });
    fresh.storage.set('1R', { value: '500' });
    syncStorageIntoStore(session, current, DOC.id);
    expect(editsFor(DOC.id)).toEqual({ amount: '500' });
    releaseDocument(bytes);
  });

  it('ignores an older field list that arrives after the new page is typed in', async () => {
    let returnFields = (_fields: Fields | null): void => undefined;
    const late = new Promise<Fields | null>((resolve) => (returnFields = resolve));
    fakeDocument(late);
    const outgoing = await acquireDocument(DOC.bytes);
    const oldList = formSessionFor(outgoing, DOC.id);

    const bytes = useBytes(2);
    const fresh = fakeDocument(Promise.resolve(fields('5')));
    const current = await acquireDocument(bytes);
    const session = await formSessionFor(current, DOC.id);
    fresh.storage.set('1R', { value: '50' });
    syncStorageIntoStore(session, current, DOC.id);
    returnFields(null);
    await oldList;

    expect(editsFor(DOC.id)).toEqual({ amount: '50' });
    expect(useFormStore.getState().fieldCounts[DOC.id]).toBe(1);
    expect(useAppStore.getState().notice).toBeNull();
    releaseDocument(bytes);
  });

  it('keeps a field cleared back to its original value while the bytes are read back', async () => {
    const { storage } = fakeDocument(
      Promise.resolve({
        ...fields(''),
        approved: [{ id: '2R', type: 'checkbox', value: 'Off', exportValues: 'Yes' }],
      })
    );
    const document = await acquireDocument(DOC.bytes);
    const session = await formSessionFor(document, DOC.id);
    let returnSession = (_session: DocumentSession): void => undefined;
    const reply = new Promise<DocumentSession>((resolve) => (returnSession = resolve));
    const read = vi.fn(() => reply);
    vi.stubGlobal('window', {
      librarius: {
        ops: { fillForm: vi.fn().mockResolvedValue(undefined) },
        file: { read },
      },
    });
    storage.set('1R', { value: '5' });
    storage.set('2R', { value: true });
    syncStorageIntoStore(session, document, DOC.id);
    const save = writeTypedAnswers(DOC.id, true);
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    storage.set('1R', { value: '' });
    storage.set('2R', { value: false });
    syncStorageIntoStore(session, document, DOC.id);
    returnSession({ ...DOC, bytes: new Uint8Array([2]), dirty: true });

    await save;
    expect(editsFor(DOC.id)).toEqual({ amount: '', approved: false });
  });

  describe('the old page, still up after a save', () => {
    /** Answers `first` saved; the page they were typed into is still on screen. */
    async function saved(first: string) {
      const { storage } = fakeDocument(Promise.resolve(fields('')));
      const page = await acquireDocument(DOC.bytes);
      const session = await formSessionFor(page, DOC.id);
      const replies: ((session: DocumentSession) => void)[] = [];
      const read = () => new Promise<DocumentSession>((resolve) => replies.push(resolve));
      vi.stubGlobal('window', {
        librarius: { ops: { fillForm: async () => undefined }, file: { read } },
      });
      const type = (value: string) => {
        storage.set('1R', { value });
        syncStorageIntoStore(session, page, DOC.id, '1R');
      };
      const save = async () => {
        const asked = replies.length;
        const written = writeTypedAnswers(DOC.id, true);
        await vi.waitFor(() => expect(replies.length).toBe(asked + 1));
        return {
          written,
          arrive: (byte: number) => replies.at(-1)?.({ ...DOC, bytes: new Uint8Array([byte]) }),
        };
      };
      type(first);
      const { written, arrive } = await save();
      arrive(2);
      await written;
      return { type, save };
    }

    it('reports the saved answer again without making it a new one', async () => {
      const { type } = await saved('q60');
      type('q60');
      expect(editsFor(DOC.id)).toEqual({});
    });

    it('takes a correction back to it while a second save writes something else', async () => {
      const { type, save } = await saved('q60');
      type('q609');
      const second = await save();
      type('q60');
      second.arrive(3);
      await second.written;
      expect(editsFor(DOC.id)).toEqual({ amount: 'q60' });
    });

    it('takes the same words as an answer once anything else changed the file', async () => {
      const { type } = await saved('q60');
      useBytes(9);
      type('q60');
      expect(editsFor(DOC.id)).toEqual({ amount: 'q60' });
    });
  });
});
