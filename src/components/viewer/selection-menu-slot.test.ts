import { afterEach, describe, expect, it } from 'vitest';
import { getSelectionMenu, registerSelectionMenu } from './selection-menu-slot';
import { hasSelectedText } from './selection-anchor';

describe('selection menu slot', () => {
  afterEach(() => registerSelectionMenu(null));

  it('starts empty, so a build without the selection lane renders no menu', () => {
    expect(getSelectionMenu()).toBeNull();
  });

  it('holds the menu the selection lane registers', () => {
    const menu = () => null;
    registerSelectionMenu(menu);
    expect(getSelectionMenu()).toBe(menu);
  });

  it('empties again when the lane unregisters', () => {
    const stop = registerSelectionMenu(() => null);
    stop();
    expect(getSelectionMenu()).toBeNull();
  });

  it('a second registration replaces the first rather than stacking', () => {
    const first = () => null;
    const second = () => null;
    registerSelectionMenu(first);
    registerSelectionMenu(second);
    expect(getSelectionMenu()).toBe(second);
  });

  it('a stale unregister cannot pull out the menu that replaced it', () => {
    const first = () => null;
    const second = () => null;
    const stopFirst = registerSelectionMenu(first);
    registerSelectionMenu(second);

    stopFirst();

    expect(getSelectionMenu()).toBe(second);
  });
});

describe('hasSelectedText', () => {
  const selection = (text: string, collapsed = false): Selection =>
    ({ isCollapsed: collapsed, toString: () => text }) as unknown as Selection;

  it('is false with no selection at all', () => {
    expect(hasSelectedText(null)).toBe(false);
  });

  it('is false for a plain click, which collapses the selection', () => {
    expect(hasSelectedText(selection('', true))).toBe(false);
  });

  it('is false for a drag that caught only whitespace', () => {
    expect(hasSelectedText(selection('  \n '))).toBe(false);
  });

  it('is true once there is something to act on', () => {
    expect(hasSelectedText(selection('Q. State your name.'))).toBe(true);
  });
});
