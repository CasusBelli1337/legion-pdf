import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SOURCE = readFileSync(join(import.meta.dirname, 'feedback-panel.tsx'), 'utf8');

/** The body of one component in the panel's source. */
function component(name: string): string {
  const start = SOURCE.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`no component ${name}`);
  return SOURCE.slice(start, SOURCE.indexOf('\n}\n', start));
}

// The zustand store renders its initial state on the server, so the receipt's place is read from
// the source: at 1280 x 800 the panel's body ended below the fold and "Saved on this PC" with it.
describe('the receipt after Send', () => {
  it('stands in the bar with the Send button, which never scrolls', () => {
    const bar = component('SendRow');
    expect(bar.indexOf('<ResultNotice />')).toBeGreaterThan(bar.indexOf('<PanelActions'));
    expect(bar.indexOf('<ResultNotice />')).toBeLessThan(bar.indexOf('<button'));
  });

  it('is not in the part that scrolls', () => {
    expect(component('FeedbackPanel')).not.toContain('<ResultNotice />');
  });
});
