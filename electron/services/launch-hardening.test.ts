/**
 * The window and session settings a compromised page would need relaxed, and
 * the things this app must never register (a link scheme of its own, a second
 * door to the browser). Each is one line that is easy to lose in a refactor.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { guardEverySession, keepDevToolsShut, securePreferences } from './launch-hardening';

const ELECTRON_DIR = join(import.meta.dirname, '..');
const REPO = join(ELECTRON_DIR, '..');

function sourceFiles(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.ts$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

const SOURCES = sourceFiles(ELECTRON_DIR).map((path) => ({
  name: relative(ELECTRON_DIR, path).replaceAll('\\', '/'),
  text: readFileSync(path, 'utf8'),
}));

/** Code only: a comment may name the thing it forbids. */
function codeOf(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

describe('the app window', () => {
  it('keeps the page away from Node, in the sandbox, with no embedded browser tag', () => {
    expect(securePreferences(true)).toMatchObject({
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
    });
  });

  it('has developer tools while developing and none in an installed copy', () => {
    expect(securePreferences(false).devTools).toBe(true);
    expect(securePreferences(true).devTools).toBe(false);
  });

  it('closes developer tools that open anyway in an installed copy', () => {
    const listeners = new Map<string, () => void>();
    const contents = {
      on: (name: string, listener: () => void) => listeners.set(name, listener),
      closeDevTools: vi.fn(),
    };
    keepDevToolsShut(contents as never, true);
    listeners.get('devtools-opened')?.();
    expect(contents.closeDevTools).toHaveBeenCalledTimes(1);

    const dev = { on: vi.fn(), closeDevTools: vi.fn() };
    keepDevToolsShut(dev as never, false);
    expect(dev.on).not.toHaveBeenCalled();
  });

  it('is built from those settings in main.ts, with nothing after them to undo one', () => {
    const main = codeOf(SOURCES.find((file) => file.name === 'main.ts')?.text ?? '');
    const preferences = /webPreferences: \{([\s\S]*?)\}/.exec(main)?.[1] ?? '';
    expect(preferences).toContain('...securePreferences(app.isPackaged)');
    expect(preferences).not.toMatch(
      /\b(contextIsolation|nodeIntegration|sandbox|webviewTag|devTools|webSecurity)\b\s*:/
    );
  });
});

describe('permissions', () => {
  type Check = (contents: unknown, permission: string) => boolean;

  function fakeSession() {
    const handlers: { check?: Check } = {};
    return {
      handlers,
      session: {
        setPermissionRequestHandler: vi.fn(),
        setPermissionCheckHandler: (next: Check) => void (handlers.check = next),
        setDevicePermissionHandler: vi.fn(),
      },
    };
  }

  it('are denied on every session, and only the app window may write the clipboard', () => {
    const own = fakeSession();
    const later = fakeSession();
    let created: ((session: unknown) => void) | undefined;
    const app = {
      on: (_name: string, listener: (session: unknown) => void) => (created = listener),
    };

    guardEverySession(app as never, own.session as never);
    created?.(later.session);

    expect(own.handlers.check?.(null, 'clipboard-sanitized-write')).toBe(true);
    expect(own.handlers.check?.(null, 'media')).toBe(false);
    expect(later.handlers.check?.(null, 'clipboard-sanitized-write')).toBe(false);
    expect(later.handlers.check?.(null, 'media')).toBe(false);
    expect(later.session.setPermissionRequestHandler).toHaveBeenCalledTimes(1);
    expect(later.session.setDevicePermissionHandler).toHaveBeenCalledTimes(1);
  });
});

describe('doors this app must not have', () => {
  // A link scheme of its own (legionpdf://…) lets any web page start the app
  // with a command line of the page's choosing.
  it('registers no link scheme, in code or in the installer', () => {
    const offenders = SOURCES.filter((file) =>
      /setAsDefaultProtocolClient|registerSchemesAsPrivileged|protocol\.(handle|register\w+)\(/.test(
        codeOf(file.text)
      )
    ).map((file) => file.name);
    expect(offenders).toEqual([]);
    expect(readFileSync(join(REPO, 'electron-builder.yml'), 'utf8')).not.toMatch(/^\s*protocols:/m);
  });

  // Each caller must pass an address that `external-link.ts` produced.
  it('sends links to the browser from two places only, both through the scheme check', () => {
    const callers = SOURCES.filter((file) => /openExternal\(/.test(codeOf(file.text)));
    expect(callers.map((file) => file.name).sort()).toEqual(['ipc/app.ts', 'main.ts']);
    for (const caller of callers) {
      expect(codeOf(caller.text)).toMatch(
        /isExternalWebLink|externalWebUrl|installNavigationGuard/
      );
    }
  });

  it('never opens developer tools from code', () => {
    const offenders = SOURCES.filter((file) => /openDevTools\(/.test(codeOf(file.text)));
    expect(offenders.map((file) => file.name)).toEqual([]);
  });
});
