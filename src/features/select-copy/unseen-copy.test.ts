/**
 * R3-H2 (red team round 3): Copy, Copy with cite and Select all read the page
 * through the same engine, which took every piece of text pdf.js handed it –
 * white on white and invisible text included. Text nobody can see now becomes
 * a placeholder, so it is never copied and every later index stays put.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { wholeDocument } from '../../lib/document-range';
import { UncheckedCopyError } from './copy-check';
import { createSelectCopyEngine } from './engine';
import { copySelection, copySelectionWithCite, liveActionDeps } from './menu-actions';
import { createPdfjsSource, withoutUnseen } from './pdfjs-source';

const HIDDEN_BOX = { x: 72, y: 648, width: 200, height: 14 };

function item(str: string, y: number) {
  return { str, transform: [12, 0, 0, 12, 72, y], width: str.length * 6, height: 12 };
}

describe('Copy leaves out text nobody can see', () => {
  it('turns the unseen item into a placeholder and keeps every index', () => {
    const items = [item('Visible line', 700), item('ZQXWHITEASHFORD', 650), item('Next line', 600)];
    const kept = withoutUnseen(items, [HIDDEN_BOX]);
    expect(kept.map((entry) => entry.str)).toEqual(['Visible line', '', 'Next line']);
    expect(kept).toHaveLength(3);
  });

  it('changes nothing when no glyph on the page is unseen', () => {
    const items = [item('Visible line', 700)];
    expect(withoutUnseen(items, [])).toEqual(items);
  });

  it('asks main once per page, for that page alone, and reads the page without the unseen item', async () => {
    const unseenText = vi.fn(async () => [{ page: 1, boxes: [HIDDEN_BOX], unreadable: false }]);
    vi.stubGlobal('window', { librarius: { ops: { unseenText } } });
    const page = {
      view: [0, 0, 612, 792],
      getViewport: () => ({ width: 612, height: 792 }),
      getTextContent: async () => ({
        items: [item('Visible line', 700), item('ZQXWHITEASHFORD', 650)],
      }),
    };
    const document = { numPages: 1, getPage: async () => page };
    const source = createPdfjsSource(document as never, 'doc-1');
    const first = await source.loadPage(1);
    await source.loadPage(1);
    expect(first.items.map((entry) => entry.str)).toEqual(['Visible line', '']);
    expect(unseenText.mock.calls).toEqual([['doc-1', [1]]]);
    vi.unstubAllGlobals();
  });
});

describe('a page that could not be checked', () => {
  const page = {
    view: [0, 0, 612, 792],
    getViewport: () => ({ width: 612, height: 792 }),
    getTextContent: async () => ({
      items: [item('Visible line', 700), item('ZQXWHITEASHFORD', 650)],
    }),
  };
  const engineFor = (unseenText: () => Promise<unknown>) => {
    vi.stubGlobal('window', { librarius: { ops: { unseenText: vi.fn(unseenText) } } });
    const document = { numPages: 1, getPage: async () => page };
    return createSelectCopyEngine(createPdfjsSource(document as never, 'doc-1'));
  };
  const ALL = wholeDocument(1);
  afterEach(() => vi.unstubAllGlobals());

  it.each<[string, () => Promise<unknown>]>([
    ['main does not answer', () => Promise.reject(new Error('gone'))],
    ['main answers for another page', async () => [{ page: 2, boxes: [], unreadable: false }]],
    ['main could not judge it', async () => [{ page: 1, boxes: [], unreadable: true }]],
  ])('is never copied: %s', async (_name, unseenText) => {
    const engine = engineFor(unseenText);
    await expect(engine.copyText(ALL)).rejects.toThrow(UncheckedCopyError);
    await expect(engine.smartText(ALL)).rejects.toThrow(UncheckedCopyError);
    const payload = await engine.selectionPayload(ALL);
    expect(payload?.uncheckedPages).toEqual([1]);
    const writeText = vi.fn(async () => undefined);
    const deps = { ...liveActionDeps(), writeText };
    if (payload == null) throw new Error('No payload.');
    await expect(copySelection(payload, deps)).rejects.toThrow(/^Nothing was copied\. Page 1 /);
    await expect(copySelectionWithCite(payload, deps)).rejects.toThrow(UncheckedCopyError);
    expect(writeText).not.toHaveBeenCalled();
  });

  it('is asked about again, and copied without the hidden words once it can be checked', async () => {
    let fails = true;
    const engine = engineFor(async () => {
      if (fails) throw new Error('busy');
      return [{ page: 1, boxes: [HIDDEN_BOX], unreadable: false }];
    });
    await engine.classifyPage(1);
    fails = false;
    expect((await engine.copyText(ALL))?.text).toBe('Visible line');
  });
});
