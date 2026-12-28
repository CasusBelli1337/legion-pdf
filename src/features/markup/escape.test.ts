import { beforeEach, describe, expect, it } from 'vitest';
import { openNote, resetComments, startDraft, useCommentsStore } from '../comments/comments-store';
import { stepBackOnEscape } from './escape';
import { armMarkupTool, armedMarkupTool, disarmMarkupTool } from './markup-tool';

describe('Esc in the markup tools', () => {
  beforeEach(() => {
    resetComments();
    disarmMarkupTool();
  });

  it('steps back one layer at a time: new note, then open note, then the tool', () => {
    armMarkupTool('comment');
    openNote('5-0');
    startDraft({ docId: 'doc', page: 1, at: { x: 1, y: 1 } });
    openNote('5-0');

    expect(stepBackOnEscape()).toBe(true);
    expect(useCommentsStore.getState().draft).toBeNull();
    expect(armedMarkupTool()).toBe('comment');

    expect(stepBackOnEscape()).toBe(true);
    expect(useCommentsStore.getState().openId).toBeNull();
    expect(armedMarkupTool()).toBe('comment');

    expect(stepBackOnEscape()).toBe(true);
    expect(armedMarkupTool()).toBe('off');

    expect(stepBackOnEscape()).toBe(false);
  });

  it('disarms highlight mode straight away when nothing else is open', () => {
    armMarkupTool('highlight');
    expect(stepBackOnEscape()).toBe(true);
    expect(armedMarkupTool()).toBe('off');
  });
});
