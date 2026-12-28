/**
 * A saved file's full path is said in several panels, and a Windows path is one
 * unbreakable word: without a break rule it runs out of its card and a sideways
 * scroll bar appears (seen on a file saved inside OneDrive).
 */

import { createElement } from 'react';
import type { ReactNode } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { FileText } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { HelpText, Notice, PanelState, PanelText } from '.';

const PATH = `C:\\Users\\attorney\\OneDrive\\${'DiscoveryResponses'.repeat(6)}\\report.pdf`;
const BREAKS = /class="[^"]*\bbreak-words\b[^"]*">[^<]*C:\\/;

const PLACES: readonly [string, ReactNode][] = [
  ['PanelText', createElement(PanelText, null, PATH)],
  ['HelpText', createElement(HelpText, null, PATH)],
  ['Notice', createElement(Notice, { tone: 'success' }, PATH)],
  ['PanelState', createElement(PanelState, { icon: FileText, title: 'x', children: PATH })],
];

describe('a long path in a panel', () => {
  it.each(PLACES)('wraps inside %s', (_name, place) => {
    expect(renderToStaticMarkup(place)).toMatch(BREAKS);
  });

  it('wraps in the redaction report, in its lines and in the saved-report receipt', () => {
    const source = readFileSync(
      resolve(import.meta.dirname, '../../features/redact/redact-report.tsx'),
      'utf8'
    );
    for (const text of ['{line.text}', '{outcome}']) {
      const before = source.slice(0, source.indexOf(`>${text}`) + 1 || source.indexOf(text));
      expect(before.slice(before.lastIndexOf('<'))).toContain('break-words');
    }
  });
});
