import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEAD_DICTIONARY_URL, quietSession } from './quiet-engine';
import type { SpellCheckingSession } from './quiet-engine';

function recordingSession(): SpellCheckingSession & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    setSpellCheckerEnabled: (enable) => calls.push(`enabled ${enable}`),
    setSpellCheckerLanguages: (languages) => calls.push(`languages [${languages.join(',')}]`),
    setSpellCheckerDictionaryDownloadURL: (url) => calls.push(`url ${url}`),
  };
}

describe('quietSession', () => {
  it('switches the spell checker off, empties its languages and points its download home', () => {
    const session = recordingSession();
    quietSession(session);
    expect(session.calls).toEqual(['enabled false', 'languages []', `url ${DEAD_DICTIONARY_URL}`]);
  });

  it('points a stray download at this computer, never at a host on the network', () => {
    const url = new URL(DEAD_DICTIONARY_URL);
    expect(url.hostname).toBe('127.0.0.1');
    expect(url.port).toBe('0');
    expect(url.pathname.endsWith('/')).toBe(true);
  });
});

describe('the main process quiets every session', () => {
  const main = readFileSync(join(import.meta.dirname, '../main.ts'), 'utf8');

  it('quiets each session as it is made, from before the app is ready', () => {
    const hook = main.indexOf("app.on('session-created', quietSession)");
    expect(hook).toBeGreaterThan(-1);
    expect(hook).toBeLessThan(main.indexOf('app.whenReady()'));
  });

  it('quiets the default session too, in case it was made before the hook', () => {
    expect(main).toContain('quietSession(session.defaultSession)');
  });
});
