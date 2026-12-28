import { describe, expect, it, vi } from 'vitest';
import type { Event } from 'electron';
import {
  classifyTarget,
  installNavigationGuard,
  installPermissionGuard,
  isAllowedPermission,
} from './navigation-guard';

const PACKAGED =
  'file:///C:/Program%20Files/Legion%20PDF/resources/app.asar/out/renderer/index.html';
const DEV = 'http://localhost:5173/';

describe('where a navigation may go', () => {
  it('lets the app reload its own page, packaged and in development', () => {
    expect(classifyTarget(PACKAGED, PACKAGED)).toBe('app');
    expect(classifyTarget(`${PACKAGED}#top`, PACKAGED)).toBe('app');
    expect(classifyTarget('http://localhost:5173/index.html', DEV)).toBe('app');
  });

  it('sends http and https links to the browser', () => {
    expect(classifyTarget('https://www.courts.ca.gov/', PACKAGED)).toBe('browser');
    expect(classifyTarget('http://example.com/old-filing', PACKAGED)).toBe('browser');
  });

  it('blocks a dropped file, a script, and protocol handlers', () => {
    for (const target of [
      'file:///C:/Users/counsel/Exhibit%20A.pdf',
      'file:///C:/Windows/System32/calc.exe',
      'javascript:alert(1)',
      'ms-msdt:/id PCWDiagnostic',
      'mailto:someone@example.com',
      'data:text/html,<h1>hi</h1>',
      'not a url',
    ]) {
      expect(classifyTarget(target, PACKAGED)).toBe('blocked');
    }
  });

  it('does not treat another localhost port as the dev app', () => {
    expect(classifyTarget('http://localhost:8080/', DEV)).toBe('browser');
  });
});

type Listener = (event: Event, url: string) => void;
type OpenHandler = (details: { url: string }) => { action: string };

function fakeContents() {
  const listeners = new Map<string, Listener>();
  let openHandler: OpenHandler = () => ({ action: 'allow' });
  const contents = {
    on: (name: string, listener: Listener) => listeners.set(name, listener),
    setWindowOpenHandler: (handler: OpenHandler) => {
      openHandler = handler;
    },
  };
  const navigate = (name: string, url: string): boolean => {
    const event = { preventDefault: vi.fn() };
    listeners.get(name)?.(event as unknown as Event, url);
    return event.preventDefault.mock.calls.length > 0;
  };
  return { contents, navigate, open: (url: string) => openHandler({ url }) };
}

describe('the installed guard', () => {
  it('stops every navigation away from the app and opens web links in the browser', () => {
    const fake = fakeContents();
    const browser = vi.fn();
    installNavigationGuard(fake.contents as never, PACKAGED, browser);

    expect(fake.navigate('will-navigate', PACKAGED)).toBe(false);
    expect(fake.navigate('will-navigate', 'file:///C:/dropped.pdf')).toBe(true);
    expect(fake.navigate('will-redirect', 'https://example.com/')).toBe(true);
    expect(fake.navigate('will-attach-webview', 'https://example.com/')).toBe(true);
    expect(browser.mock.calls).toEqual([['https://example.com/']]);
  });

  it('never opens a second window, and only web links reach the browser', () => {
    const fake = fakeContents();
    const browser = vi.fn();
    installNavigationGuard(fake.contents as never, PACKAGED, browser);

    expect(fake.open('https://example.com/a')).toEqual({ action: 'deny' });
    expect(fake.open('ms-msdt:/id PCWDiagnostic')).toEqual({ action: 'deny' });
    expect(fake.open(PACKAGED)).toEqual({ action: 'deny' });
    expect(browser.mock.calls).toEqual([['https://example.com/a']]);
  });
});

describe('permission prompts', () => {
  it('allows clipboard writes and nothing else', () => {
    expect(isAllowedPermission('clipboard-sanitized-write')).toBe(true);
    for (const permission of ['media', 'geolocation', 'notifications', 'clipboard-read']) {
      expect(isAllowedPermission(permission)).toBe(false);
    }
  });

  type Request = (contents: unknown, permission: string, callback: (ok: boolean) => void) => void;
  type Check = (contents: unknown, permission: string) => boolean;

  function fakeSession() {
    const handlers: { request?: Request; check?: Check; device?: () => boolean } = {};
    const session = {
      setPermissionRequestHandler: (next: Request) => void (handlers.request = next),
      setPermissionCheckHandler: (next: Check) => void (handlers.check = next),
      setDevicePermissionHandler: (next: () => boolean) => void (handlers.device = next),
    };
    return { session, handlers };
  }

  it('answers every request through that rule', () => {
    const { session, handlers } = fakeSession();
    installPermissionGuard(session as never);
    const answers: boolean[] = [];
    handlers.request?.(null, 'media', (ok) => answers.push(ok));
    handlers.request?.(null, 'clipboard-sanitized-write', (ok) => answers.push(ok));
    expect(answers).toEqual([false, true]);
  });

  // Electron answers "yes" to a silent check and to a device picker unless told otherwise.
  it('answers the silent checks and the device pickers too', () => {
    const { session, handlers } = fakeSession();
    installPermissionGuard(session as never);
    for (const permission of ['media', 'geolocation', 'hid', 'serial', 'usb', 'clipboard-read']) {
      expect(handlers.check?.(null, permission)).toBe(false);
    }
    expect(handlers.check?.(null, 'clipboard-sanitized-write')).toBe(true);
    expect(handlers.device?.()).toBe(false);
  });

  it('gives a session that is not the app window nothing at all', () => {
    const { session, handlers } = fakeSession();
    installPermissionGuard(session as never, () => false);
    const answers: boolean[] = [];
    handlers.request?.(null, 'clipboard-sanitized-write', (ok) => answers.push(ok));
    expect(answers).toEqual([false]);
    expect(handlers.check?.(null, 'clipboard-sanitized-write')).toBe(false);
  });
});

describe('what reaches the browser', () => {
  it('is the address as parsed, never the raw text of the link', () => {
    const fake = fakeContents();
    const browser = vi.fn();
    installNavigationGuard(fake.contents as never, PACKAGED, browser);

    fake.navigate('will-navigate', '  https://example.com/a b\t"c  ');
    fake.open('HTTPS://EXAMPLE.com');

    expect(browser.mock.calls).toEqual([
      ['https://example.com/a%20b%22c'],
      ['https://example.com/'],
    ]);
  });

  it('refuses an address dressed up with a user name', () => {
    const fake = fakeContents();
    const browser = vi.fn();
    installNavigationGuard(fake.contents as never, PACKAGED, browser);

    expect(fake.navigate('will-navigate', 'https://www.courts.ca.gov@attacker.example/')).toBe(
      true
    );
    expect(fake.open('https://user:pass@attacker.example/')).toEqual({ action: 'deny' });
    expect(browser).not.toHaveBeenCalled();
  });
});
