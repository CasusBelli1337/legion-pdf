import { describe, expect, it } from 'vitest';
import { SPOTS, spotAlignment, spotKeyTarget, type Spot } from './position-grid';

const CORNERS: readonly Spot[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
const EXHIBIT: readonly Spot[] = [...CORNERS, 'bottom-center'];
const SHEET: readonly Spot[] = ['center', ...EXHIBIT];
const BANDS: readonly Spot[] = [
  'top-left',
  'top-center',
  'top-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
];

describe('the page drawn three by three', () => {
  it('has every place once, in reading order', () => {
    expect(new Set(SPOTS).size).toBe(9);
    expect(SPOTS[0]).toBe('top-left');
    expect(SPOTS[4]).toBe('center');
    expect(SPOTS[8]).toBe('bottom-right');
  });

  it('tucks each mark into its own side of the cell', () => {
    expect(spotAlignment('top-left')).toBe('items-start justify-start');
    expect(spotAlignment('bottom-center')).toBe('items-end justify-center');
    expect(spotAlignment('center')).toBe('items-center justify-center');
    expect(spotAlignment('middle-right')).toBe('items-center justify-end');
  });
});

describe('the arrow keys on a position picker', () => {
  it('move the way they point among the four corners, and stop at the edge', () => {
    expect(spotKeyTarget('ArrowRight', 'top-left', CORNERS)).toBe('top-right');
    expect(spotKeyTarget('ArrowDown', 'top-left', CORNERS)).toBe('bottom-left');
    expect(spotKeyTarget('ArrowLeft', 'bottom-right', CORNERS)).toBe('bottom-left');
    expect(spotKeyTarget('ArrowUp', 'bottom-right', CORNERS)).toBe('top-right');
    expect(spotKeyTarget('ArrowRight', 'top-right', CORNERS)).toBeNull();
    expect(spotKeyTarget('ArrowUp', 'top-left', CORNERS)).toBeNull();
  });

  it('prefer the next place on the same line over a nearer one off it', () => {
    expect(spotKeyTarget('ArrowRight', 'bottom-left', EXHIBIT)).toBe('bottom-center');
    expect(spotKeyTarget('ArrowRight', 'bottom-center', EXHIBIT)).toBe('bottom-right');
    expect(spotKeyTarget('ArrowRight', 'top-left', BANDS)).toBe('top-center');
  });

  it('reach a place off the line when nothing is on it', () => {
    // From the middle of a slip sheet, down lands on the foot's centre, not a corner.
    expect(spotKeyTarget('ArrowDown', 'center', SHEET)).toBe('bottom-center');
    expect(spotKeyTarget('ArrowUp', 'center', SHEET)).toBe('top-left');
    expect(spotKeyTarget('ArrowUp', 'bottom-center', EXHIBIT)).toBe('top-left');
  });

  it('go to the first and last place with Home and End, and ignore other keys', () => {
    expect(spotKeyTarget('Home', 'bottom-right', SHEET)).toBe('top-left');
    expect(spotKeyTarget('End', 'top-left', SHEET)).toBe('bottom-right');
    expect(spotKeyTarget('Enter', 'top-left', SHEET)).toBeNull();
    expect(spotKeyTarget('Home', 'top-left', [])).toBeNull();
  });
});
