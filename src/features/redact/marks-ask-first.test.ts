/**
 * #seam:marks-ask-first drift guard. A redaction mark is only a note in this window:
 * until it is applied, the words under it are in the document's bytes. So every way
 * those bytes leave – to a file, a printer, a service, or another document – asks
 * about the marks first, or refuses, or cannot be reached with marks, and the table
 * says which. A call added anywhere else in the renderer fails here.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DOCUMENT_EXITS, NOT_AN_EXIT } from '@shared/document-exits';

const SRC = resolve(import.meta.dirname, '../..');

interface WayOut {
  /** The renderer file that makes the call. */
  file: string;
  /** What stands before it there; the first call after this text is the one it guards. */
  asks: string;
  /** Files whose own gate stands before a call into `file`, when the question is asked there. */
  via?: string;
}

/** Every bridge call that takes a document's bytes out of it, and where each is made. */
const WAYS_OUT: Record<string, WayOut[]> = {
  'file.save': [
    { file: 'app/document-actions.ts', asks: 'await readyToSave(docId)' },
    { file: 'app/exit-actions.ts', asks: 'await readyToSave(docId, leaving)' },
  ],
  'file.saveAs': [
    { file: 'app/document-actions.ts', asks: 'await readyToSave(docId)' },
    { file: 'app/exit-actions.ts', asks: 'await readyToSave(docId, leaving)' },
    { file: 'features/combine/combine-actions.ts', asks: 'await readyToSave(docId)' },
    { file: 'features/signed/signed-gate.ts', asks: 'await redactionGate(docId)' },
    // The redacted copy itself, which was made a moment ago and carries no marks.
    { file: 'features/redact/save-redaction-gate.ts', asks: 'async function saveRedactedCopy' },
  ],
  'app.print': [{ file: 'app/document-actions.ts', asks: "await clearedToLeave(docId, 'print')" }],
  'export.run': [
    {
      file: 'features/export/use-export.ts',
      asks: 'clearedToStart(',
      via: 'features/export/start-gate.ts',
    },
  ],
  'esign.createRequest': [
    {
      file: 'features/esign/send-actions.ts',
      asks: 'function sendRequest(',
      via: 'features/esign/use-send-form.ts',
    },
  ],
  'esign.exportFillable': [
    { file: 'features/esign/export-section.tsx', asks: "await clearedToLeave(docId, 'export')" },
  ],
  'ops.merge': [
    {
      file: 'features/combine/combine-actions.ts',
      asks: "refuseMarkedSources(sources, 'combine')",
    },
    {
      file: 'features/organize/organize-actions.ts',
      asks: "refuseMarkedSources(sources, 'combine')",
    },
  ],
  'ops.insertFrom': [
    { file: 'features/organize/organize-actions.ts', asks: 'refuseMarkedSources([{ filePath' },
  ],
  'ops.extract': [
    {
      file: 'features/organize/organize-actions.ts',
      asks: "await clearedToLeave(docId, 'extract')",
    },
  ],
  'ops.split': [
    { file: 'features/organize/organize-actions.ts', asks: "await clearedToLeave(docId, 'split')" },
  ],
  // Not asked: the text under the marks is left out of what is sent (centurion-reads.test.ts).
  'ai.ask': [{ file: 'features/centurion/centurion-actions.ts', asks: 'await filtersFor(' }],
};

/** Channels that write or send, and take nothing from under a mark. */
const CARRIES_NO_PAGE: Record<string, string> = {
  'ocr:bulk': 'reads files on disk, never an open document',
  'redact:saveReport': 'the report of a redaction that was applied',
  'comments:exportSummary': 'the words of the comments, not of the page',
  'esign:emailRequests': 'links',
  'esign:status': 'a request number',
  'app:openExternal': 'a web address',
  'update:check': 'nothing from a document',
  'update:download': 'nothing from a document',
  'feedback:send': 'nothing from a document',
};

function sources(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !/\.test\.|testkit/.test(name) ? [path] : [];
  });
}
const FILES = new Map(
  sources(SRC).map((path) => [
    relative(SRC, path).split('\\').join('/'),
    readFileSync(path, 'utf8'),
  ])
);

/** `window.librarius.file.saveAs(`, `bridge.saveAs(` and the like: the call, however it is reached. */
const calls = (way: string): RegExp => {
  const [group = '', name = ''] = way.split('.');
  return new RegExp(`(?:\\b${group}|\\bbridge(?:\\.${group})?)\\s*\\.${name}\\(`, 'g');
};

describe('every way a document’s bytes leave it (#seam:marks-ask-first)', () => {
  it.each(Object.entries(WAYS_OUT))('%s is called only where the table says', (way, places) => {
    const found = [...FILES].filter(([, text]) => calls(way).test(text)).map(([file]) => file);
    expect(found.sort()).toEqual([...new Set(places.map(({ file }) => file))].sort());
  });

  const rows = Object.entries(WAYS_OUT).flatMap(([way, places]) =>
    places.map((place) => ({ way, ...place }))
  );
  it.each(rows)('$way in $file asks before the call', ({ way, file, asks, via }) => {
    const text = FILES.get(file) ?? '';
    for (const call of text.matchAll(calls(way))) {
      // The gate is in the same function: no other function begins between the two.
      const before = text.slice(0, call.index);
      const gate = before.lastIndexOf(asks);
      expect(gate, `${way} at ${call.index}`).toBeGreaterThan(-1);
      if (via === undefined)
        expect(before.slice(gate)).not.toMatch(/\n(?:export )?(?:async )?function /);
    }
    if (via !== undefined) expect(FILES.get(via)).toContain('await clearedToLeave(docId, ');
  });

  it('knows every channel that can carry a document out', () => {
    const asked = Object.keys(WAYS_OUT).map((way) => way.replace('.', ':'));
    const all = [
      ...Object.values(DOCUMENT_EXITS).map(({ channel }) => channel),
      ...Object.keys(NOT_AN_EXIT),
    ];
    expect(all.filter((each) => !asked.includes(each) && !(each in CARRIES_NO_PAGE))).toEqual([]);
  });
});
