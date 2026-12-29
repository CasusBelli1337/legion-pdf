/// <reference types="node" />
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PDFDict, PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import type { PDFFont } from 'pdf-lib';
import type { AiAskRequest, DocumentSession, RedactionBox } from '@shared/types';
import { useAppStore } from '@renderer/app/store';
import { useRedactionStore } from '@renderer/features/redact/redaction-store';
import { openBytes } from '@renderer/lib/layout/node-pipeline.testkit';
import { encodeRgbPng } from '@renderer/lib/layout/test-png';
import { askCenturion } from './centurion-actions';
import { threadOf, useCenturionStore } from './centurion-store';

vi.mock('pdfjs-dist', () => import('pdfjs-dist/legacy/build/pdf.mjs'));
vi.mock('@renderer/features/esign/anchor-placement', () => ({ applySignatureFields: vi.fn() }));
vi.mock('./redaction-handshake', () => ({ markSuggestedTerms: vi.fn() }));
vi.mock('@renderer/lib/pdfjs', () => ({
  loadDocument: async (bytes: Uint8Array) => {
    const document = await openBytes(bytes);
    duringRead?.();
    return document;
  },
}));

const DOC = 'fictional-violet';
const QUESTION = 'What else does the document say?';
const onWire = vi.fn(async (_payload: AiAskRequest) => ({ text: 'It has a date.' }));
let duringRead: (() => void) | undefined;

function history(question: string, answer: string): void {
  const store = useCenturionStore.getState();
  store.startAsk(DOC, question);
  store.finishAsk(answer);
}

async function fixture(
  lines: string[],
  extra?: 'scan' | 'unmapped-font'
): Promise<DocumentSession> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const first = pdf.addPage();
  first.drawText('The hearing is in April.', { x: 60, y: 700, font, size: 12 });
  const second = pdf.addPage();
  if (extra === 'scan') {
    const png = encodeRgbPng({ widthPx: 1, heightPx: 1, rgb: new Uint8Array(3) });
    const image = await pdf.embedPng(png);
    second.drawImage(image, { x: 60, y: 660, width: 220, height: 25 });
  }
  const markedFont = extra === 'unmapped-font' ? await pdf.embedFont(StandardFonts.Courier) : font;
  lines.forEach((line, index) => {
    second.drawText(line, { x: 60, y: 700 - index * 30, font: markedFont, size: 12 });
  });
  if (extra === 'unmapped-font') await hideFontLetters(pdf, markedFont);
  const session = {
    id: DOC,
    fileName: 'Violet.pdf',
    filePath: null,
    bytes: await pdf.save(),
    pageCount: 2,
    dirty: false,
  };
  useAppStore.setState({ sessions: [session], activeId: DOC });
  return session;
}

async function hideFontLetters(pdf: PDFDocument, font: PDFFont): Promise<void> {
  await pdf.flush();
  // The page draws letters, but the font maps them to private-use codes.
  const cmap = pdf.context.flateStream(
    'begincmap\n1 begincodespacerange\n<00> <FF>\nendcodespacerange\n' +
      '1 beginbfrange\n<41> <5A> <E041>\nendbfrange\nendcmap'
  );
  pdf.context.lookup(font.ref, PDFDict).set(PDFName.of('ToUnicode'), pdf.context.register(cmap));
}

function mark(index: number, text?: string, page = 2): RedactionBox {
  const rect = { x: 59, y: 696 - index * 30, width: 220, height: 17 };
  const sourceMatch = text === undefined ? undefined : { page, index, text, quads: [rect] };
  return { id: `mark-${index}`, page, rect, sourceMatch };
}

function request(): AiAskRequest {
  expect(onWire).toHaveBeenCalledTimes(1);
  const payload = onWire.mock.calls[0]?.[0];
  if (payload === undefined) throw new Error('Centurion did not send a request.');
  return payload;
}

beforeEach(() => {
  useCenturionStore.setState({ threads: {}, askingDocId: null, stopping: false });
  useRedactionStore.setState({ docId: DOC, marks: [], shelf: {} });
  onWire.mockClear();
  duringRead = undefined;
  vi.stubGlobal('window', {
    librarius: { ops: { unseenText: async () => [] }, ai: { ask: onWire } },
  });
});

afterEach(() => vi.unstubAllGlobals());

it('withholds quotes in both roles, even for marks outside the selected context', async () => {
  const session = await fixture(['Code AZUL-PEAR', 'VIOLET DUNE', '12-3456', 'XZ92-KL67', 'mark']);
  useCenturionStore.getState().setContextMode(DOC, 'current');
  const asked = 'Is azulpear related to Violet.Dune? How about marketing?';
  history(asked, 'The last four digits are 3-4 5.6. I saw Z92K and **mark**, too.');
  useRedactionStore.setState({
    docId: 'different-tab',
    marks: [],
    shelf: { [DOC]: [mark(0, 'Code AZUL-PEAR'), mark(1), mark(2), mark(3), mark(4)] },
  });
  await askCenturion(session, 1, QUESTION);
  expect(request().messages).toEqual([
    { role: 'user', content: 'Is [withheld] related to [withheld]? How about marketing?' },
    {
      role: 'assistant',
      content: 'The last four digits are [withheld]. I saw [withheld] and **[withheld]**, too.',
    },
    { role: 'user', content: QUESTION },
  ]);
  expect(request().contextPages).toEqual([1]);
  expect(threadOf(DOC).entries[0]).toMatchObject({ content: asked });
});

it('honors a mark made while the selected page text is being extracted', async () => {
  const session = await fixture(['VIOLET DUNE']);
  history('Can you find the caption?', 'It says VIOLETDUNE.');
  duringRead = () => {
    duringRead = undefined;
    useRedactionStore.setState({ marks: [mark(0)] });
  };
  await askCenturion(session, 1, QUESTION);
  const payload = request();
  expect(payload.documentText).toContain('[marked for redaction');
  expect(payload.documentText).not.toContain('VIOLET DUNE');
  expect(payload.messages[1]).toEqual({ role: 'assistant', content: 'It says [withheld].' });
});

it('sends only the question and explains why when one mark covers a picture', async () => {
  const session = await fixture(['VIOLET DUNE'], 'scan');
  history('Can you find the caption?', 'It says VIOLETDUNE.');
  useRedactionStore.setState({ marks: [mark(0), mark(1)] });
  await askCenturion(session, 1, QUESTION);
  expect(request().messages).toEqual([{ role: 'user', content: QUESTION }]);
  expect(threadOf(DOC)).toMatchObject({
    historyNotice: expect.stringMatching(/earlier messages.*could not read/i),
  });
});

it('leaves out the history when the marked font yields private-use codes', async () => {
  const session = await fixture(['VIOLET DUNE'], 'unmapped-font');
  history('Can you find the caption?', 'It says VIOLETDUNE.');
  useRedactionStore.setState({ marks: [mark(0)] });
  await askCenturion(session, 1, QUESTION);
  expect(request().messages).toEqual([{ role: 'user', content: QUESTION }]);
  expect(threadOf(DOC)).toMatchObject({
    historyNotice: expect.stringMatching(/earlier messages.*could not read/i),
  });
});

it('checks the word inside a drawn box without withholding its neighbors', async () => {
  const session = await fixture(['NOTE VIOLET stay here']);
  history('Is Violet named in the note?', 'The note says VIOLET.');
  useRedactionStore.setState({
    marks: [{ ...mark(0), rect: { x: 95, y: 696, width: 42, height: 17 } }],
  });
  await askCenturion(session, 1, QUESTION);
  expect(request().messages).toEqual([
    { role: 'user', content: 'Is [withheld] named in the note?' },
    { role: 'assistant', content: 'The note says [withheld].' },
    { role: 'user', content: QUESTION },
  ]);
});

it('keeps the entire conversation when there are no pending marks', async () => {
  const session = await fixture(['VIOLET DUNE']);
  history('Can you find the caption?', 'It says VIOLETDUNE.');
  await askCenturion(session, 1, QUESTION);
  expect(request().messages).toEqual([
    { role: 'user', content: 'Can you find the caption?' },
    { role: 'assistant', content: 'It says VIOLETDUNE.' },
    { role: 'user', content: QUESTION },
  ]);
});

it('leaves the words every sentence has, and takes a marked name in the plural too', async () => {
  const session = await fixture(['the name of the ELLERY trust is in May']);
  history('Who is the owner of it?', 'It is one of the Ellerys, and the trust. In May?');
  useRedactionStore.setState({
    marks: [{ ...mark(0), rect: { x: 59, y: 696, width: 300, height: 17 } }],
  });
  await askCenturion(session, 1, QUESTION);
  expect(request().messages.slice(0, 2)).toEqual([
    { role: 'user', content: 'Who is the owner of it?' },
    {
      role: 'assistant',
      content: 'It is one [withheld], and the [withheld]. [withheld]?',
    },
  ]);
});

it('takes an everyday word for a name when the marked text writes it as one', async () => {
  const session = await fixture(['Will Ellery', 'she will pay']);
  history('Who went home?', 'Will went home; he will be back.');
  useRedactionStore.setState({ marks: [mark(0)] });
  await askCenturion(session, 1, QUESTION);
  expect(request().messages[1]?.content).toBe('[withheld] went home; he [withheld] be back.');
  onWire.mockClear();
  useRedactionStore.setState({ marks: [mark(1)] });
  await askCenturion(session, 1, QUESTION);
  expect(request().messages[1]?.content).toBe('Will went home; he will be back.');
});
