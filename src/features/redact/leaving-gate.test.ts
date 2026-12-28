/**
 * What the redaction question says on each path that saves a marked document.
 * Marks live in the window's memory only, so the promise that they "stay where
 * they are" is true of File > Save and false of a restart, a quit or a close.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./disclosure-view', () => ({ DisclosureView: () => null }));

import { departureCopy } from './exit-messages';
import type { Departure } from './exit-messages';
import { LeavingGate, RedactSaveGate } from './redact-confirm';

const answers = { count: 2, pages: 2, onChoice: () => undefined };
const leavingHtml = (leaving: Departure) =>
  renderToStaticMarkup(createElement(LeavingGate, { ...answers, leaving }));
const buttons = (html: string) =>
  [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((match) =>
    (match[1] ?? '').replace(/<[^>]+>/g, '')
  );

describe('the redaction question before the marks are lost', () => {
  it('says, before an update restart, that restarting removes the marks', () => {
    const html = leavingHtml('restart');
    expect(html).toContain(
      'Your redaction marks are not saved with the file. Restarting removes them, and nothing ' +
        'will have been redacted. Apply them first, or restart and mark again later.'
    );
    expect(buttons(html)).toEqual(['Apply first', 'Restart without them', 'Cancel']);
  });

  it.each([
    ['quit', 'Closing Legion PDF removes them'],
    ['close', 'Closing this document removes them'],
  ] as const)('says the same before a %s', (leaving, sentence) => {
    const html = leavingHtml(leaving);
    expect(html).toContain(sentence);
    expect(buttons(html)).toEqual(['Apply first', 'Close without them', 'Cancel']);
  });

  it.each(['restart', 'quit', 'close'] as const)(
    'never promises marks for later: %s',
    (leaving) => {
      expect(leavingHtml(leaving)).not.toContain('ready to apply later');
      expect(JSON.stringify(departureCopy(leaving))).not.toContain('—');
    }
  );

  it('keeps that promise at a plain save, where the document stays open', () => {
    const html = renderToStaticMarkup(createElement(RedactSaveGate, answers));
    expect(html).toContain('ready to apply later');
    expect(buttons(html)).toEqual(['Apply redactions now', 'Save without redacting', 'Cancel']);
  });
});
