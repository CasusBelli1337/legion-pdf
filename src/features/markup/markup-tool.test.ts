import { beforeEach, describe, expect, it } from 'vitest';
import {
  armMarkupTool,
  armedMarkupTool,
  disarmMarkupTool,
  selectionMenuSuppressed,
  useMarkupTool,
} from './markup-tool';

describe('the markup tool store', () => {
  beforeEach(() => disarmMarkupTool());

  it('starts with nothing armed', () => {
    expect(useMarkupTool.getState().armed).toBe('off');
  });

  it('arms a tool, and arming it again turns it off (a toggle button)', () => {
    armMarkupTool('highlight');
    expect(armedMarkupTool()).toBe('highlight');
    armMarkupTool('highlight');
    expect(armedMarkupTool()).toBe('off');
  });

  it('swaps straight from one tool to the other', () => {
    armMarkupTool('highlight');
    armMarkupTool('comment');
    expect(armedMarkupTool()).toBe('comment');
  });

  it('holds the selection menu back only while Highlight is armed', () => {
    expect(selectionMenuSuppressed('highlight')).toBe(true);
    expect(selectionMenuSuppressed('comment')).toBe(false);
    expect(selectionMenuSuppressed('off')).toBe(false);
  });

  it('disarms whatever is armed', () => {
    armMarkupTool('comment');
    disarmMarkupTool();
    expect(armedMarkupTool()).toBe('off');
    disarmMarkupTool();
    expect(armedMarkupTool()).toBe('off');
  });
});
