/**
 * Round 3: a drag let go below the viewer, over the status footer, selected to
 * the end of everything in the DOM – two pages past the window that nobody had
 * seen – and highlight mode marked them ("303 areas on 11 pages" for a drag
 * that ended on page 8).
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { broughtInside, pageAtEdge, pageBeside } from './drag-edges';

const VIEWER = { left: 64, top: 100, right: 1340, bottom: 870 };

function element(parts: { inRun?: boolean; onPage?: boolean; isRun?: boolean } = {}) {
  const self = {
    closest: (selector: string) => {
      if (selector === '[data-page-run]')
        return parts.inRun === true || parts.isRun === true ? run : null;
      return parts.onPage === true ? self : null;
    },
  };
  return self as unknown as Element;
}

function layerAt(top: number, bottom: number) {
  return { getBoundingClientRect: () => ({ top, bottom }) } as unknown as HTMLElement;
}

const pages = [layerAt(-900, 280), layerAt(304, 1492), layerAt(1516, 2704)];
const inside = new Set<unknown>();
const run = {
  contains: (node: unknown) => pages.includes(node as HTMLElement) || inside.has(node),
  getBoundingClientRect: () => VIEWER,
  closest: () => run,
} as unknown as Element;

function pointer(target: Element, x: number, y: number): MouseEvent {
  return { target, clientX: x, clientY: y } as unknown as MouseEvent;
}

// The suite runs in Node: `instanceof Element` needs something to test against.
beforeEach(() => {
  (globalThis as { Element?: unknown }).Element ??= Object;
  inside.clear();
});

describe('a drag let go off the viewer', () => {
  it('comes back to the bottom edge of the screen, on the page that is there', () => {
    const footer = element();
    const paper = pageAtEdge(pages, run, pointer(footer, 500, 940));

    expect(paper).toEqual({ layer: pages[1], x: 500, y: 869 });
  });

  it('comes back to the top edge when it leaves over the toolbar', () => {
    expect(pageAtEdge(pages, run, pointer(element(), 500, 40))).toEqual({
      layer: pages[0],
      x: 500,
      y: 101,
    });
  });

  it('is left alone while the pointer is still over the pages', () => {
    const onPage = element({ inRun: true, onPage: true });
    inside.add(onPage);

    expect(pageAtEdge(pages, run, pointer(onPage, 500, 400))).toBeNull();
  });

  it('brings a point inside a box a pixel in from the side it left by', () => {
    expect(broughtInside({ x: 2000, y: -50 }, VIEWER)).toEqual({ x: 1339, y: 101 });
    expect(broughtInside({ x: 700, y: 500 }, VIEWER)).toEqual({ x: 700, y: 500 });
  });
});

describe('a point in the grey beside the pages', () => {
  it('belongs to the page level with it', () => {
    const grey = element({ inRun: true });
    expect(pageBeside(pages, pointer(grey, 170, 600))).toEqual({ layer: pages[1], x: 170, y: 600 });
  });

  it('belongs to the nearer page from the gap between two', () => {
    const grey = element({ inRun: true });
    expect(pageBeside(pages, pointer(grey, 170, 1500))?.layer).toBe(pages[1]);
    expect(pageBeside(pages, pointer(grey, 170, 1510))?.layer).toBe(pages[2]);
  });

  it('is nobody’s on the scrollbar, on a page, or outside the viewer', () => {
    expect(pageBeside(pages, pointer(run, 1335, 600))).toBeNull();
    expect(pageBeside(pages, pointer(element({ inRun: true, onPage: true }), 500, 600))).toBeNull();
    expect(pageBeside(pages, pointer(element(), 500, 940))).toBeNull();
  });
});
