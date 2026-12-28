import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Faces, TopicChips } from '../features/feedback/feedback-fields';
import { radioKeyTarget, radioState, radioTabStop } from './roving-radio';

describe('the keys of a radio group', () => {
  it('arrows move to the next or previous choice, wrapping at the ends', () => {
    expect(radioKeyTarget('ArrowRight', 0, 5)).toBe(1);
    expect(radioKeyTarget('ArrowDown', 4, 5)).toBe(0);
    expect(radioKeyTarget('ArrowLeft', 0, 5)).toBe(4);
    expect(radioKeyTarget('ArrowUp', 3, 5)).toBe(2);
  });

  it('Home and End go to the ends; every other key is left alone', () => {
    expect(radioKeyTarget('Home', 3, 5)).toBe(0);
    expect(radioKeyTarget('End', 0, 5)).toBe(4);
    expect(radioKeyTarget('Tab', 2, 5)).toBeNull();
    expect(radioKeyTarget(' ', 2, 5)).toBeNull();
    expect(radioKeyTarget('ArrowRight', 0, 0)).toBeNull();
  });

  it('keeps one tab stop: the picked choice, or the first while none is picked', () => {
    expect(radioTabStop(3)).toBe(3);
    expect(radioTabStop(-1)).toBe(0);
  });

  it('checks the picked choice and puts it, alone, in the tab order', () => {
    const states = [0, 1, 2, 3, 4].map((index) => radioState(index, 3));
    expect(states.map((state) => state['aria-checked'])).toEqual([
      false,
      false,
      false,
      true,
      false,
    ]);
    expect(states.map((state) => state.tabIndex)).toEqual([-1, -1, -1, 0, -1]);
    expect(states.every((state) => state.role === 'radio')).toBe(true);
  });
});

const roles = (html: string, role: string) => html.split(`role="${role}"`).length - 1;
const tabStops = (html: string) => html.split('tabindex="0"').length - 1;

describe('Send feedback: faces and topics are radio groups', () => {
  it('the faces are one group of five radios with one tab stop', () => {
    const html = renderToStaticMarkup(createElement(Faces));
    expect(roles(html, 'radiogroup')).toBe(1);
    expect(roles(html, 'radio')).toBe(5);
    expect(tabStops(html)).toBe(1);
    expect(html).not.toContain('aria-checked="true"');
    expect(html).not.toContain('aria-pressed');
  });

  it('the topics are one group with one tab stop', () => {
    const html = renderToStaticMarkup(createElement(TopicChips));
    expect(roles(html, 'radiogroup')).toBe(1);
    expect(roles(html, 'radio')).toBeGreaterThan(1);
    expect(tabStops(html)).toBe(1);
  });
});
