import { describe, expect, it } from 'vitest';
import { armedToolHint, isTypingTarget, onPageToolId } from './armed-tool';

/** A stand-in for a DOM element: only the two fields the check reads. */
const element = (fields: { tagName: string; isContentEditable?: boolean }): EventTarget =>
  fields as unknown as EventTarget;

describe('the footer line for an armed tool', () => {
  it('says nothing when a click is just a click', () => {
    expect(armedToolHint('off', 'off')).toBeNull();
  });

  it('names the tool and the way out', () => {
    expect(armedToolHint('highlight', 'off')).toBe(
      'Highlight: drag across text. The highlight becomes part of the page; only Undo takes it off – Esc to stop'
    );
    expect(armedToolHint('off', 'edit')).toContain('Edit text');
    expect(armedToolHint('off', 'cover')).toContain('Esc to stop');
  });

  it('says a locked tool is kept on, straight after its name', () => {
    expect(armedToolHint('comment', 'off', true)).toBe(
      'Comment, kept on: click the page where the note belongs – Esc to stop'
    );
    expect(armedToolHint('off', 'text', true)).toMatch(/^Add text, kept on: /);
  });
});

describe('the on-page tool, by the id the bar uses', () => {
  it('names the markup and text tools as the quick-tools bar does', () => {
    expect(onPageToolId('off', 'off')).toBeNull();
    expect(onPageToolId('comment', 'off')).toBe('comment');
    expect(onPageToolId('off', 'text')).toBe('add-text');
    expect(onPageToolId('off', 'edit')).toBe('edit-text');
    expect(onPageToolId('off', 'cover')).toBe('cover-text');
  });
});

describe('telling typing from a shortcut', () => {
  it('leaves keys alone inside fields and editable text', () => {
    expect(isTypingTarget(element({ tagName: 'INPUT' }))).toBe(true);
    expect(isTypingTarget(element({ tagName: 'TEXTAREA' }))).toBe(true);
    expect(isTypingTarget(element({ tagName: 'DIV', isContentEditable: true }))).toBe(true);
  });

  it('treats the page and the buttons as fair game', () => {
    expect(isTypingTarget(element({ tagName: 'BUTTON' }))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe('a signature waiting to be placed', () => {
  it('is the tool in force, and the footer names it and the way out', () => {
    expect(onPageToolId('off', 'off', true)).toBe('signature');
    expect(armedToolHint('off', 'off', false, true)).toBe(
      'Add a signature: click the page where it should sit – Esc to stop'
    );
    expect(armedToolHint('off', 'off', true, true)).toContain('Add a signature, kept on:');
  });
});
