import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CrashGuard } from './crash-guard';
import { CRASH_WORDS } from './crash-words';

const SRC = join(import.meta.dirname, '..');

describe('one broken piece does not blank the window', () => {
  it('turns a thrown fault into the fallback state, never a rethrow', () => {
    expect(CrashGuard.getDerivedStateFromError()).toEqual({ failed: true });
  });

  it('says the documents are still open, in both places', () => {
    expect(CRASH_WORDS.tool).toContain('Your documents are still open');
    expect(CRASH_WORDS.window).toContain('unsaved work is still here');
  });

  // 0.10.0: a fault in the Export panel blanked the whole window. Both the
  // open tool and the window itself must sit inside a guard.
  it('guards the open tool and the whole window', () => {
    const pane = readFileSync(join(SRC, 'app/shell/tools-pane.tsx'), 'utf8');
    const root = readFileSync(join(SRC, 'main.tsx'), 'utf8');
    expect(pane).toMatch(/<CrashGuard[^>]*scope="tool"/);
    expect(root).toMatch(/<CrashGuard[^>]*scope="window"/);
  });
});
