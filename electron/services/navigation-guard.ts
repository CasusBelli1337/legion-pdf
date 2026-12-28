/**
 * Keeps the window on the app. A PDF can carry links, and a file dropped
 * outside the drop target makes Chromium navigate to it; either one would
 * swap the app for a foreign page that still holds the preload bridge.
 * Electron's security checklist (items 13 and 14) asks for exactly this:
 * refuse every navigation and every new window, and send a web link to the
 * default browser through the one scheme check in `external-link.ts`.
 *
 * Also refuses every permission prompt but clipboard writes (checklist item
 * 5): nothing in the app needs the camera, microphone, location or
 * notifications, and Electron grants them by default.
 */

import type { Event, Session, WebContents } from 'electron';
import { browserUrl } from './external-link';

export type TargetVerdict = 'app' | 'browser' | 'blocked';

/** The app's own page (a reload); a web link for the browser; anything else stays put. */
export function classifyTarget(target: string, appUrl: string): TargetVerdict {
  if (isAppPage(target, appUrl)) return 'app';
  return browserUrl(target) !== null ? 'browser' : 'blocked';
}

function isAppPage(target: string, appUrl: string): boolean {
  let url: URL;
  let app: URL;
  try {
    url = new URL(target);
    app = new URL(appUrl);
  } catch {
    return false;
  }
  // A packaged build is one file: only that file (with any hash) is the app.
  if (app.protocol === 'file:') return url.protocol === 'file:' && url.pathname === app.pathname;
  return url.origin === app.origin;
}

/** `navigator.clipboard.writeText` (Copy link, smart copy) is the one prompt the app needs. */
export function isAllowedPermission(permission: string): boolean {
  return permission === 'clipboard-sanitized-write';
}

type NavigationContents = Pick<WebContents, 'on' | 'setWindowOpenHandler'>;

export function installNavigationGuard(
  contents: NavigationContents,
  appUrl: string,
  openInBrowser: (url: string) => void
): void {
  // The browser gets the address as the URL parser reads it, never the raw text.
  const toBrowser = (url: string): void => {
    const safe = classifyTarget(url, appUrl) === 'browser' ? browserUrl(url) : null;
    if (safe !== null) openInBrowser(safe);
  };
  const guard = (event: Event, url: string): void => {
    if (classifyTarget(url, appUrl) === 'app') return;
    event.preventDefault();
    toBrowser(url);
  };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', guard);
  contents.on('will-attach-webview', (event) => event.preventDefault());
  // Nothing in this app opens a second window, the app's own page included.
  contents.setWindowOpenHandler(({ url }) => {
    toBrowser(url);
    return { action: 'deny' };
  });
}

type PermissionSession = Pick<
  Session,
  'setPermissionRequestHandler' | 'setPermissionCheckHandler' | 'setDevicePermissionHandler'
>;

/**
 * Electron says yes to every permission unless told otherwise, and it asks in
 * three places: the prompt (request), the silent "do I already have it"
 * (check), and the device pickers (USB, serial, HID). All three answer from
 * one rule. A session that is not the app window's own (the hidden conversion
 * window's) passes `() => false` and gets nothing at all.
 */
export function installPermissionGuard(
  session: PermissionSession,
  allow: (permission: string) => boolean = isAllowedPermission
): void {
  session.setPermissionRequestHandler((_contents, permission, callback) => {
    callback(allow(permission));
  });
  session.setPermissionCheckHandler((_contents, permission) => allow(permission));
  session.setDevicePermissionHandler(() => false);
}
