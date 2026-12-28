/**
 * #seam:document-exits drift guards. A channel that reaches the network or
 * writes a file is a way out of the app until someone says otherwise: it must
 * be a row of DOCUMENT_EXITS or be listed, with its reason, in NOT_AN_EXIT.
 * And every exit the shared gate stands before must really call the gate – in
 * its main-process handler, where a taken-over page cannot skip it, and in the
 * renderer before the call that starts it.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CARRIED_KINDS, carriedLine, carriedPromptDetail, printNotice } from './carried';
import type { CarriedItem } from './carried';
import { DOCUMENT_EXITS, GATED_EXITS, NOT_AN_EXIT, isGatedExit } from './document-exits';
import type { ExitId } from './document-exits';
import { IPC } from './ipc';
import { IPC_POLICY } from './ipc-policy';
import type { ChannelPolicy } from './ipc-policy';

const ROOT = resolve(import.meta.dirname, '..');

/** Reaches the network, or writes somewhere the attorney picked or the printer. */
function couldCarryADocumentOut(policy: ChannelPolicy): boolean {
  if (policy.network !== 'none') return true;
  if (policy.writes === 'nothing') return false;
  const toDisk = policy.paths.some((path) => path.use === 'output');
  return toDisk || /print dialog|save dialog|own path/.test(`${policy.writes} ${policy.pathsFrom}`);
}

const EXIT_CHANNELS = new Map(
  (Object.keys(DOCUMENT_EXITS) as ExitId[]).map((id) => [DOCUMENT_EXITS[id].channel, id])
);

function sources(directory: string): Map<string, string> {
  const files = (folder: string): string[] =>
    readdirSync(folder).flatMap((name) => {
      const path = join(folder, name);
      if (statSync(path).isDirectory()) return files(path);
      return /\.tsx?$/.test(name) && !/\.test\.tsx?$|testkit/.test(name) ? [path] : [];
    });
  return new Map(
    files(resolve(ROOT, directory)).map((path) => [
      relative(ROOT, path).split('\\').join('/'),
      readFileSync(path, 'utf8'),
    ])
  );
}

/** `IPC.esign.createRequest` for 'esign:createRequest': how a handler names its channel. */
function constantOf(channel: string): string {
  for (const [group, names] of Object.entries(IPC)) {
    const name = Object.entries(names).find(([, value]) => value === channel)?.[0];
    if (name !== undefined) return `IPC.${group}.${name}`;
  }
  throw new Error(`${channel} is not a channel`);
}

describe('the exits table (#seam:document-exits)', () => {
  it('classifies every channel that could carry a document out of the app', () => {
    const unclassified = Object.entries(IPC_POLICY)
      .filter(([, policy]) => couldCarryADocumentOut(policy))
      .map(([channel]) => channel)
      .filter((channel) => !EXIT_CHANNELS.has(channel as never) && !(channel in NOT_AN_EXIT));
    expect(unclassified).toEqual([]);
  });

  it('would catch a new upload channel nobody classified', () => {
    const upload = { ...IPC_POLICY['file:read'], network: 'a document service (https)' };
    expect(couldCarryADocumentOut(upload)).toBe(true);
    expect(couldCarryADocumentOut(IPC_POLICY['file:read'])).toBe(false);
    // Save a copy is local: it is seen, and listed as not an exit.
    expect(couldCarryADocumentOut(IPC_POLICY['file:saveAs'])).toBe(true);
    expect(NOT_AN_EXIT['file:saveAs']).toMatch(/^local/);
  });

  it('names only real channels, and no channel twice', () => {
    const listed = [...EXIT_CHANNELS.keys(), ...Object.keys(NOT_AN_EXIT)];
    for (const channel of listed) expect(IPC_POLICY, channel).toHaveProperty([channel]);
    expect(new Set(listed).size).toBe(listed.length);
  });

  it('gates the upload and the paper, and gives each findings to show', () => {
    expect(GATED_EXITS).toEqual(['esign', 'print']);
    expect(DOCUMENT_EXITS.esign.shows).toEqual(CARRIED_KINDS);
    expect(DOCUMENT_EXITS.print.shows).toEqual(['comments', 'print-layers', 'unchecked']);
    expect(isGatedExit('export')).toBe(false);
  });
});

describe('the gate is called where each gated exit starts (#seam:document-exits)', () => {
  const main = sources('electron/ipc');
  const renderer = sources('src');

  it.each(GATED_EXITS)('main refuses %s until the attorney has answered', (exit) => {
    const call = `leaveGate.answered(docId, '${exit}'`;
    const handlers = [...main].filter(([, text]) => text.includes(call)).map(([file]) => file);
    expect(handlers).toHaveLength(1);
    expect(main.get(handlers[0] ?? '')).toContain(constantOf(DOCUMENT_EXITS[exit].channel));
  });

  /** The renderer call that sets each gated exit going, and what must come before it. */
  const STARTS: Record<(typeof GATED_EXITS)[number], { file: string; start: string }> = {
    esign: { file: 'src/features/esign/use-send-form.ts', start: 'sendRequest(' },
    print: { file: 'src/app/document-actions.ts', start: 'window.librarius.app.print(' },
  };

  it.each(GATED_EXITS)('the renderer asks before it starts %s', (exit) => {
    const text = renderer.get(STARTS[exit].file) ?? '';
    const asks = text.indexOf(`clearedToCarry(docId, '${exit}')`);
    expect(asks).toBeGreaterThan(-1);
    expect(text.indexOf(`await ${STARTS[exit].start}`)).toBeGreaterThan(asks);
    // Answers typed into a form are written into the document before it is surveyed.
    const commits = text.indexOf('commitFormValuesFor(docId)', text.indexOf(`'${exit}'`));
    expect(commits).toBeGreaterThan(-1);
    expect(commits).toBeLessThan(asks);
  });

  it('has no other place in the renderer that starts a gated exit', () => {
    const starters = [...renderer]
      .filter(([, text]) => /\.createRequest\(|librarius\.app\.print\(/.test(text))
      .map(([file]) => file)
      .sort();
    expect(starters).toEqual(['src/app/document-actions.ts', 'src/features/esign/send-actions.ts']);
    // send-actions' one caller is the gated form.
    const callers = [...renderer]
      .filter(([file, text]) => /\bsendRequest\(/.test(text) && !file.endsWith('send-actions.ts'))
      .map(([file]) => file);
    expect(callers).toEqual([STARTS.esign.file]);
  });
});

describe('the words for what a file carries', () => {
  it('has a line for every kind', () => {
    for (const kind of CARRIED_KINDS) {
      const line = carriedLine({ kind, count: 2, pages: [3], author: 'A', title: 'T' });
      expect(line.length, kind).toBeGreaterThan(5);
      expect(line, kind).not.toMatch(/\.$/);
    }
  });

  it('agrees in number', () => {
    const one = (kind: CarriedItem['kind']): string => carriedLine({ kind, count: 1, pages: [] });
    expect(one('comments')).toBe('1 comment or markup');
    expect(one('form-values')).toBe('1 form field with an answer filled in');
    expect(one('hidden-layers')).toBe('1 hidden layer');
    expect(carriedLine({ kind: 'hidden-text', count: 4, pages: [2, 5] })).toBe(
      'Text nobody can see on pages 2 and 5'
    );
  });

  it('adds nothing to the native prompt for a clean file', () => {
    expect(carriedPromptDetail([], true)).toBe('');
    expect(carriedPromptDetail([{ kind: 'bookmarks', count: 6, pages: [] }], false)).toBe(
      '\n\nThe PDF is uploaded as it is open now. It still carries:\n    6 bookmarks'
    );
  });

  it('tells Print’s truth: marks print, a note’s icon if it has one, its words never', () => {
    expect(printNotice([{ kind: 'comments', count: 1, pages: [1] }])).toEqual({
      message: 'This document has 1 comment or markup.',
      detail:
        'Highlights print where they show on the page. A note’s icon prints only if the PDF carries a picture of it, as notes added in Legion PDF do. The words inside a note are not printed.',
    });
    expect(printNotice([{ kind: 'unchecked', count: 1, pages: [] }]).message).toBe(
      'Legion PDF could not check this document for comments.'
    );
  });

  it('says before printing that a print-only layer will be on the paper (R6-H1)', () => {
    const layers: CarriedItem = { kind: 'print-layers', count: 1, pages: [15] };
    expect(DOCUMENT_EXITS.print.shows).toContain('print-layers');
    // A passage whose visibility is in doubt is about the file, not the paper: Print does not ask about it.
    expect(DOCUMENT_EXITS.print.shows).not.toContain('unchecked-text');
    expect(DOCUMENT_EXITS.esign.shows).toContain('unchecked-text');
    expect(printNotice([layers])).toEqual({
      message:
        '1 layer on page 15 that you do not see on screen is set to print: what it holds will be on the paper.',
      detail: '',
    });
    expect(carriedLine(layers)).toBe(
      '1 layer on page 15 that does not show on screen but will show when printed'
    );
    const both = printNotice([{ kind: 'comments', count: 2, pages: [1] }, layers]);
    expect(both.message).toMatch(/set to print.*This document has 2 comments and markups\./);
  });
});
