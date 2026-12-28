import { describe, expect, it, vi } from 'vitest';
import type { RendererWork } from '@shared/exit-work';
import { resolveQuit } from './close-guard';
import type { ConfirmPrompt, OpenDocument, QuitGuardDeps } from './close-guard';

/**
 * Quitting (and closing the window, which quits) with work open. Every branch
 * decides whether an attorney's work survives – or whether text they meant to
 * destroy leaves the building – so each one is pinned here.
 */

const SAVED: OpenDocument = {
  id: 'doc-1',
  fileName: 'Deposition.pdf',
  filePath: 'C:\\D.pdf',
  dirty: true,
};
const NEVER_SAVED: OpenDocument = {
  id: 'doc-2',
  fileName: 'Combined.pdf',
  filePath: null,
  dirty: true,
};
const OTHER: OpenDocument = { id: 'doc-3', fileName: 'B.pdf', filePath: 'C:\\B.pdf', dirty: true };

interface Setup {
  open: OpenDocument[];
  /** null = the window could not answer. */
  renderer?: RendererWork[] | null;
  button: number;
  saveAsOk?: boolean;
  /** What the renderer's own Save answers, per document. */
  rendererSaves?: (docId: string) => boolean;
}

interface Harness {
  deps: QuitGuardDeps;
  /** Every write, in order: `renderer:<id>`, `main:<id>`, `saveAs:<id>`. */
  writes: string[];
  ask: ReturnType<typeof vi.fn<(prompt: ConfirmPrompt) => Promise<number>>>;
}

function harness(setup: Setup): Harness {
  const writes: string[] = [];
  const ask = vi.fn(async (_prompt: ConfirmPrompt) => setup.button);
  const deps: QuitGuardDeps = {
    openDocuments: () => setup.open,
    rendererWork: async () => (setup.renderer === undefined ? null : setup.renderer),
    ask,
    saveInRenderer: async (docId) => {
      writes.push(`renderer:${docId}`);
      return setup.rendererSaves?.(docId) ?? true;
    },
    save: async (docId) => {
      writes.push(`main:${docId}`);
    },
    saveAs: async (docId) => {
      writes.push(`saveAs:${docId}`);
      return setup.saveAsOk ?? true;
    },
  };
  return { deps, writes, ask };
}

/** The renderer's view: every open tab, with marks on one of them. */
function rendererWith(marked: string, marks: number, ...others: string[]): RendererWork[] {
  return [
    { docId: marked, edits: false, pendingMarks: marks },
    ...others.map((docId) => ({ docId, edits: false, pendingMarks: 0 })),
  ];
}

function askedMessage(ask: Harness['ask']): string | undefined {
  return ask.mock.calls[0]?.[0].message;
}

describe('quitting with unsaved work', () => {
  it('quits without asking when nothing is dirty', async () => {
    const { deps, ask } = harness({ open: [{ ...SAVED, dirty: false }], button: 0 });
    expect(await resolveQuit(deps)).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it('stays open and saves nothing when the attorney cancels', async () => {
    const { deps, writes } = harness({ open: [SAVED], button: 2 });
    expect(await resolveQuit(deps)).toBe(false);
    expect(writes).toEqual([]);
  });

  it('quits and saves nothing when the attorney chooses to discard', async () => {
    const { deps, writes } = harness({ open: [SAVED], button: 1 });
    expect(await resolveQuit(deps)).toBe(true);
    expect(writes).toEqual([]);
  });

  it('saves every dirty document before quitting', async () => {
    const { deps, writes } = harness({ open: [SAVED, OTHER], button: 0 });
    expect(await resolveQuit(deps)).toBe(true);
    expect(writes).toEqual(['main:doc-1', 'main:doc-3']);
  });

  it('asks where to put a document that has never been saved', async () => {
    const { deps, writes } = harness({ open: [NEVER_SAVED], button: 0 });
    expect(await resolveQuit(deps)).toBe(true);
    expect(writes).toEqual(['saveAs:doc-2']);
  });

  // The whole point: backing out of the location dialog must back out of the
  // quit too, or the document is closed with the work still not on disk.
  it('cancels the quit when the Save As dialog is cancelled', async () => {
    const { deps } = harness({ open: [NEVER_SAVED, SAVED], button: 0, saveAsOk: false });
    expect(await resolveQuit(deps)).toBe(false);
  });

  it('leaves the documents behind a cancelled Save As alone, never half-saved', async () => {
    const { deps, writes } = harness({ open: [NEVER_SAVED, SAVED], button: 0, saveAsOk: false });
    await resolveQuit(deps);
    expect(writes).toEqual(['saveAs:doc-2']);
  });

  it('saves every document the renderer has open through the renderer, gates and all', async () => {
    const renderer = rendererWith('doc-1', 0, 'doc-3');
    const { deps, writes } = harness({ open: [SAVED, OTHER], renderer, button: 0 });
    expect(await resolveQuit(deps)).toBe(true);
    expect(writes).toEqual(['renderer:doc-1', 'renderer:doc-3']);
  });

  it('saves a document the renderer does not have open itself', async () => {
    const renderer = rendererWith('doc-1', 0);
    const { deps, writes } = harness({ open: [SAVED, OTHER], renderer, button: 0 });
    expect(await resolveQuit(deps)).toBe(true);
    expect(writes).toEqual(['renderer:doc-1', 'main:doc-3']);
  });
});

/**
 * Marks live only in the renderer. Before this, a clean document carrying
 * marks quit without a word, and "Save and quit" wrote a marked document
 * without the redaction question File > Save asks.
 */
describe('quitting with redaction marks pending', () => {
  const clean = { ...SAVED, dirty: false };

  it('asks about a clean document whose only unsaved work is marks', async () => {
    const { deps, ask } = harness({ open: [clean], renderer: rendererWith('doc-1', 3), button: 2 });
    expect(await resolveQuit(deps)).toBe(false);
    expect(askedMessage(ask)).toBe('3 redaction marks on Deposition.pdf have not been applied.');
  });

  it('quits and writes nothing when the attorney quits without applying', async () => {
    const renderer = rendererWith('doc-1', 3);
    const { deps, writes } = harness({ open: [clean], renderer, button: 1 });
    expect(await resolveQuit(deps)).toBe(true);
    expect(writes).toEqual([]);
  });

  // The redaction question lives in the renderer's Save, so the marked
  // document is saved there – and first, before any other file is written.
  it('puts the redaction question before any save', async () => {
    const renderer = rendererWith('doc-1', 3, 'doc-3');
    const { deps, writes } = harness({ open: [OTHER, SAVED], renderer, button: 0 });
    expect(await resolveQuit(deps)).toBe(true);
    expect(writes).toEqual(['renderer:doc-1', 'renderer:doc-3']);
  });

  it('stays open, writing nothing more, when the redaction question is cancelled', async () => {
    const renderer = rendererWith('doc-1', 3, 'doc-3');
    const rendererSaves = (docId: string): boolean => docId !== 'doc-1';
    const { deps, writes } = harness({ open: [OTHER, SAVED], renderer, button: 0, rendererSaves });
    expect(await resolveQuit(deps)).toBe(false);
    expect(writes).toEqual(['renderer:doc-1']);
  });

  // "Apply redactions now" saves the redacted COPY and answers false: the
  // source stays open and unwritten, so the quit must stop and main must never
  // write the source behind the renderer's back.
  it('never writes the source itself once the marks were applied to a copy', async () => {
    const renderer = rendererWith('doc-1', 3);
    const rendererSaves = (): boolean => false;
    const { deps, writes } = harness({ open: [SAVED], renderer, button: 0, rendererSaves });
    expect(await resolveQuit(deps)).toBe(false);
    expect(writes).toEqual(['renderer:doc-1']);
    expect(writes).not.toContain('main:doc-1');
  });

  it('asks about the byte store alone when the window cannot answer', async () => {
    const cleanOther = { ...OTHER, dirty: false };
    const { deps, ask, writes } = harness({ open: [SAVED, cleanOther], renderer: null, button: 0 });
    expect(await resolveQuit(deps)).toBe(true);
    expect(askedMessage(ask)).toBe('Save your changes to Deposition.pdf?');
    expect(writes).toEqual(['main:doc-1']);
  });
});
