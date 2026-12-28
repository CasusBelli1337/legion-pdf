// #seam:dev-overrides
/**
 * The one place the main process reads an environment variable that changes
 * what the app does (a test update feed, another Tesseract, a local feedback
 * endpoint, another API host).
 *
 * WHY one door: an installed copy runs with whatever environment the computer
 * hands it, and anything else on that computer can set a variable. Every
 * override is therefore a developer's tool only – an installed (packaged)
 * build answers `undefined` for all of them, whatever is set. A drift-guard
 * test (`dev-overrides.test.ts`) fails when any other file under `electron/`
 * reads `process.env` by name.
 */

import * as electron from 'electron';

export interface DevOverrideFacts {
  /** Electron's `app.isPackaged`. */
  isPackaged: boolean;
  env: NodeJS.ProcessEnv;
}

/** The pure rule, for tests: nothing in an installed build, the trimmed value otherwise. */
export function devOverrideFrom(name: string, facts: DevOverrideFacts): string | undefined {
  if (facts.isPackaged) return undefined;
  const value = facts.env[name]?.trim();
  return value === undefined || value === '' ? undefined : value;
}

/**
 * Whether this is an installed build. Anything that is not provably a
 * development run counts as installed: with no Electron `app` to ask (plain
 * Node), the answer is "installed" and every override is off.
 */
function isPackaged(): boolean {
  try {
    return (electron as Partial<typeof electron>).app?.isPackaged ?? true;
  } catch {
    return true;
  }
}

/** The value of a developer override, or undefined in an installed build. */
export function devOverride(name: string): string | undefined {
  return devOverrideFrom(name, { isPackaged: isPackaged(), env: process.env });
}
