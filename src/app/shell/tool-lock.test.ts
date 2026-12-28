import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  armMarkupTool,
  disarmMarkupTool,
  useMarkupTool,
} from '@renderer/features/markup/markup-tool';
import {
  armSignature,
  disarmSignature,
  isSignatureArmed,
} from '@renderer/features/signature/signature-arm';
import { requestTextTool, disarmTextTool } from '@renderer/features/stamps/panel-request';
import { isToolLocked, lockTool, lockableClick, releaseToolLock, useToolLock } from './tool-lock';

const armed = (): string => useMarkupTool.getState().armed;
const isCommentOn = (): boolean => armed() === 'comment';

afterEach(() => {
  releaseToolLock();
  disarmMarkupTool();
  disarmTextTool();
  disarmSignature();
});

describe('a single click', () => {
  it('arms at once – nothing waits to see whether a second click follows', () => {
    const click = lockableClick('comment', () => armMarkupTool('comment'), isCommentOn);
    click.onClick({ detail: 1 });
    expect(armed()).toBe('comment');
    expect(isToolLocked('comment')).toBe(false);
  });

  it('from the keyboard with Shift (Shift+Enter) keeps the tool on, as a double-click does', () => {
    const click = lockableClick('comment', () => armMarkupTool('comment'), isCommentOn);
    click.onClick({ detail: 0, shiftKey: true });
    expect(armed()).toBe('comment');
    expect(isToolLocked('comment')).toBe(true);
  });

  it('from the keyboard (detail 0) arms too', () => {
    const run = vi.fn();
    lockableClick('comment', run, isCommentOn).onClick({ detail: 0 });
    expect(run).toHaveBeenCalledOnce();
  });
});

describe('a double-click', () => {
  it('locks the tool on, and its second click does not toggle it back off', () => {
    const click = lockableClick('comment', () => armMarkupTool('comment'), isCommentOn);
    click.onClick({ detail: 1 });
    click.onClick({ detail: 2 });
    click.onDoubleClick();
    expect(armed()).toBe('comment');
    expect(isToolLocked('comment')).toBe(true);
  });

  it('on a tool that was already on still ends with it on and locked', () => {
    armMarkupTool('comment');
    const click = lockableClick('comment', () => armMarkupTool('comment'), isCommentOn);
    click.onClick({ detail: 1 }); // the first click of the pair turns it off...
    click.onDoubleClick(); // ...and the double-click turns it back on, locked
    expect(armed()).toBe('comment');
    expect(isToolLocked('comment')).toBe(true);
  });

  it('locks nothing on a tool that has nothing to lock, and runs it once', () => {
    const run = vi.fn();
    const click = lockableClick('scrub', run, () => false);
    click.onClick({ detail: 1 });
    click.onClick({ detail: 2 });
    click.onDoubleClick();
    expect(run).toHaveBeenCalledOnce();
    expect(useToolLock.getState().locked).toBeNull();
  });
});

describe('the lock lets go by itself', () => {
  it('is refused for a tool that is not the one armed', () => {
    armMarkupTool('highlight');
    expect(lockTool('comment')).toBe(false);
    expect(useToolLock.getState().locked).toBeNull();
  });

  it('when Esc or Select puts the tool away', () => {
    armMarkupTool('comment');
    lockTool('comment');
    disarmMarkupTool();
    expect(isToolLocked('comment')).toBe(false);
  });

  it('when another tool is armed, so a later single click is not sticky', () => {
    armMarkupTool('comment');
    lockTool('comment');
    armMarkupTool('highlight');
    expect(useToolLock.getState().locked).toBeNull();
    armMarkupTool('comment');
    expect(isToolLocked('comment')).toBe(false);
  });

  it('for the text tools too', () => {
    requestTextTool('text');
    expect(lockTool('add-text')).toBe(true);
    requestTextTool('edit');
    expect(isToolLocked('add-text')).toBe(false);
    expect(lockTool('edit-text')).toBe(true);
    disarmTextTool();
    expect(isToolLocked('edit-text')).toBe(false);
  });
});

describe('a signature kept on', () => {
  const SIGNATURE = {
    id: 'sig-1',
    label: 'D. R. Ashford',
    filePath: '/signatures/sig-1.png',
    widthPx: 400,
    heightPx: 120,
    createdAt: '2026-12-14T00:00:00.000Z',
  };

  it('locks only while a signature is armed, like Comment', () => {
    expect(lockTool('signature')).toBe(false);
    armSignature(SIGNATURE);
    expect(lockTool('signature')).toBe(true);
    expect(isToolLocked('signature')).toBe(true);
  });

  it('lets go when Esc, Select or another tool puts the signature away', () => {
    armSignature(SIGNATURE);
    lockTool('signature');
    armMarkupTool('comment');
    disarmSignature();
    expect(isToolLocked('signature')).toBe(false);
  });

  it('puts the other on-page tools away when a signature is armed', () => {
    armMarkupTool('highlight');
    armSignature(SIGNATURE);
    expect(armed()).toBe('off');
    expect(isSignatureArmed()).toBe(true);
  });
});
