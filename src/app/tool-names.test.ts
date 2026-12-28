/**
 * One name and one icon per tool (`#seam:tool-catalog`). The All tools catalog
 * is the source; the pane header, the quick-tools bar, the toolbar, the home
 * screen and the stamps tabs read it. A place too narrow for the full name uses
 * the catalog's `short` name, which may only leave words out – "Exhibit" for
 * "Exhibit stamps", never "Numbers" for "Page numbers" beside "Page numbers".
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
// What the entries DO reaches the viewer and pdf.js, which need a browser.
vi.mock('./tool-actions', () => ({
  armComment: vi.fn(),
  armHighlight: vi.fn(),
  armText: vi.fn(),
  backToSelect: vi.fn(),
  flattenMarkups: vi.fn(),
  openPageAction: vi.fn(),
  openStamps: vi.fn(),
  removeHiddenInformation: vi.fn(),
  toggleTool: vi.fn(),
}));
vi.mock('./document-actions', () => ({
  combineFiles: vi.fn(),
  createPdfFromFiles: vi.fn(),
  openDialog: vi.fn(),
}));

import { RAIL_ENTRIES } from '../components/thumbnails/rail-entries';
import { HOME_JOBS } from './shell/home-jobs';
import { QUICK_TOOLS } from './shell/quick-tools-config';
import { TOOL_CATALOG, catalogEntry } from './tool-catalog';

const words = (name: string): string[] =>
  name
    .toLowerCase()
    .replace(/[()]/g, '')
    .split(/\s+/)
    .filter((word) => word !== '');

/** True when `short` is `full` with some words left out, the rest in order. */
function isShortening(short: string, full: string): boolean {
  const remaining = words(full);
  return words(short).every((word) => {
    const at = remaining.indexOf(word);
    if (at < 0) return false;
    remaining.splice(0, at + 1);
    return true;
  });
}

const source = (path: string): string => readFileSync(resolve(import.meta.dirname, path), 'utf8');

describe('one name per tool', () => {
  it('shortens a name only by leaving words out', () => {
    for (const tool of TOOL_CATALOG) {
      if (tool.short !== undefined)
        expect(isShortening(tool.short, tool.title), tool.id).toBe(true);
    }
    expect(isShortening('Exhibit', 'Exhibit stamps')).toBe(true);
    expect(isShortening('OCR', 'Recognize text (OCR)')).toBe(true);
    expect(isShortening('Numbers', 'Bates numbering')).toBe(false);
    expect(isShortening('Exhibit stamp', 'Exhibit stamps')).toBe(false);
    expect(isShortening('Text add', 'Add or cover text')).toBe(false);
  });

  it('gives the quick-tools bar the catalog name and icon of every job it carries', () => {
    for (const tool of QUICK_TOOLS.filter((entry) => entry.id !== 'select')) {
      const entry = catalogEntry(tool.id);
      expect(tool.label, tool.id).toBe(entry.title);
      expect(tool.icon, tool.id).toBe(entry.icon);
    }
  });

  it('names the home screen jobs as All tools does', () => {
    for (const job of HOME_JOBS) expect(job.title, job.id).toBe(catalogEntry(job.id).title);
  });

  it('builds every job panel header from the catalog, not from words of its own', () => {
    const registry = source('tool-registry.ts');
    const handNamed = [...registry.matchAll(/\{ id: '([a-z-]+)', title:/g)].map((m) => m[1]);
    const catalogIds = new Set(TOOL_CATALOG.map((tool) => tool.id));
    expect(handNamed.filter((id) => catalogIds.has(id ?? ''))).toEqual([]);
  });

  it('writes no tool name into the toolbar by hand', () => {
    const toolbar = source('shell/toolbar/main-toolbar.tsx');
    expect([...toolbar.matchAll(/(?<![-\w])label="([^"]+)"/g)].map((m) => m[1])).toEqual([
      'All tools',
    ]);
  });
});

describe('one icon per tool', () => {
  it('never gives two tools, or a tool and a side panel, the same icon', () => {
    const owners = new Map<unknown, string>();
    const clashes: string[] = [];
    const claim = (icon: unknown, name: string): void => {
      const owner = owners.get(icon);
      if (owner !== undefined) clashes.push(`${name} and ${owner}`);
      owners.set(icon, name);
    };
    for (const tool of TOOL_CATALOG) claim(tool.icon, tool.title);
    for (const panel of RAIL_ENTRIES) claim(panel.icon, `the ${panel.title} side panel`);
    expect(clashes).toEqual([]);
  });

  it('keeps the All tools grid icon for All tools alone', () => {
    expect(source('shell/toolbar/main-toolbar.tsx')).toMatch(/icon=\{Grip\}/);
    for (const tool of TOOL_CATALOG) expect(tool.icon.displayName ?? '', tool.id).not.toBe('Grip');
  });
});
