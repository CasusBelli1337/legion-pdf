/**
 * What the hidden conversion window may load (chromium-print.ts).
 *
 * A saved web page can link pictures, fonts and styles from the internet,
 * tracking pictures included; fetching them would tell their owner that the
 * attorney opened the page, and when. A file link that names another computer
 * (`file://server/share`, `\\server\share`) is refused too: on Windows that is
 * a network connection that hands over the user's sign-in.
 *
 * And a page is someone else's file: it may show the pictures and styles a
 * browser saved with it, from its own companion folder (page-folder.ts), and
 * nothing else on the disk. A file directly beside the page is not loaded
 * either, but it is named (`beside`), so the attorney can be asked; it loads
 * only when the attorney included it by name. Framed pages and embedded
 * objects (`<iframe>`, `<frame>`, `<object>`, `<embed>`) are never loaded,
 * from anywhere: they are how a page shows a whole other file as text, which
 * is exactly what reading `/etc/passwd` into a PDF looks like. The window
 * itself may show only the page it was given, so a refresh or redirect cannot
 * swap the page for a different file.
 *
 * Plain Node on purpose: no `electron` import (#seam:convert-electron-lazy).
 */

import { fileURLToPath } from 'node:url';
import { isIncluded, isThePage, placementOf, type PageFolder } from './page-folder';

/** A local path: exactly one leading slash, then a drive letter or a folder name. */
const LOCAL_PATH = /^\/(?![/\\?.])/;

function isLocalFile(url: URL): boolean {
  if (url.host !== '' && url.hostname !== 'localhost') return false;
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return false;
  }
  return LOCAL_PATH.test(path) && !path.includes('\\\\');
}

function parse(address: string): URL | null {
  try {
    return new URL(address);
  } catch {
    return null;
  }
}

/**
 * The first gate, on the address alone: true only for a file on this computer
 * or data inside the page. Whether a local file is the page's own to show is
 * the second gate (`refusalFor`).
 */
export function mayLoadWhileConverting(address: string): boolean {
  const url = parse(address);
  if (url === null) return false;
  if (url.protocol === 'data:') return true;
  return url.protocol === 'file:' && isLocalFile(url);
}

/**
 * Why a request was refused, so the attorney can be told what is missing from
 * the PDF. `unseen` is refused without a word: a file that is not there, or
 * the window being steered away from the page, takes nothing off the page.
 */
export type Refusal = 'frame' | 'beside' | 'outside' | 'internet' | 'unseen';

/**
 * What the window is told about one request. A loaded local file carries the
 * name the receipt lists it under (null for the page itself and for data
 * written into it); a refused file beside the page carries the name the
 * attorney is asked about.
 */
export type Decision =
  | { load: true; localFile: string | null }
  | { load: false; refusal: Exclude<Refusal, 'beside'> }
  | { load: false; refusal: 'beside'; localFile: string };

const LOADED: Decision = { load: true, localFile: null };

function refused(refusal: Exclude<Refusal, 'beside'>): Decision {
  return { load: false, refusal };
}

/** The two fields of Electron's request details this decision reads. */
export interface ConvertRequest {
  url: string;
  /** Electron's `resourceType`: 'mainFrame', 'subFrame', 'object', 'image', … */
  resourceType: string;
}

const FRAME_TYPES: ReadonlySet<string> = new Set(['subFrame', 'object']);
const WEB_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:', 'ws:', 'wss:', 'ftp:']);

/** A local file's path on this platform, or null for anything that is not one. */
function localPath(url: URL, platform: NodeJS.Platform): string | null {
  if (url.protocol !== 'file:' || !mayLoadWhileConverting(url.href)) return null;
  try {
    // Refuses an encoded slash or backslash, and on Windows a path with no drive.
    return fileURLToPath(url, { windows: platform === 'win32' });
  } catch {
    return null;
  }
}

async function pageDecision(url: URL, place: PageFolder): Promise<Decision> {
  const path = localPath(url, place.platform);
  return path !== null && (await isThePage(path, place)) ? LOADED : refused('unseen');
}

async function localDecision(path: string, place: PageFolder): Promise<Decision> {
  const placement = await placementOf(path, place);
  if (placement.where === 'missing') return refused('unseen');
  if (placement.where === 'outside') return refused('outside');
  const localFile = placement.name;
  if (placement.where === 'companion' || isIncluded(localFile, place)) {
    return { load: true, localFile };
  }
  return { load: false, refusal: 'beside', localFile };
}

async function linkDecision(url: URL, place: PageFolder): Promise<Decision> {
  if (url.protocol === 'data:') return LOADED;
  if (url.protocol !== 'file:') {
    return refused(WEB_PROTOCOLS.has(url.protocol) ? 'internet' : 'unseen');
  }
  const path = localPath(url, place.platform);
  return path === null ? refused('outside') : localDecision(path, place);
}

/** Whether the window may load it, and what the receipt says either way. Never throws. */
export async function decisionFor(request: ConvertRequest, place: PageFolder): Promise<Decision> {
  if (FRAME_TYPES.has(request.resourceType)) return refused('frame');
  const url = parse(request.url);
  if (url === null) return refused('unseen');
  return request.resourceType === 'mainFrame' ? pageDecision(url, place) : linkDecision(url, place);
}
