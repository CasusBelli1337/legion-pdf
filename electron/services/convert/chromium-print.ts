/**
 * The converter Legion PDF always has: Chromium, already in the box.
 *
 * A hidden BrowserWindow loads a page and prints it. That is how .html files
 * open (with or without Word), how a .docx opens on a machine with no Office at
 * all (see builtin-word.ts), and how a picture format Electron cannot decode
 * still makes it onto a page.
 *
 * IMPORT RULE (#seam:convert-electron-lazy): this module and nothing else in the
 * convert service reaches for `electron` at load time, and every caller pulls it
 * in with `await import('./chromium-print')`. That is what keeps the registry,
 * the Office engines, and the image and text paths runnable — and testable — in
 * plain Node.
 *
 * JavaScript and plugins are switched OFF in the hidden window, and every asset
 * we generate is inlined as a data: URI rather than left as a file:// reference.
 * A converted document is someone else's file: it must render, not run, not
 * reach the internet, and not read the rest of the disk. The window has its own
 * in-memory session whose one request filter holds each window to the
 * companion folder of the page it is printing (offline-requests.ts,
 * page-folder.ts), counts what it refused (refused-links.ts) and names every
 * local file it loaded or left out (local-files.ts), so the attorney is told
 * what is in the PDF and what is missing from it.
 */

import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BrowserWindow, session } from 'electron';
import type { CallbackResponse, OnBeforeRequestListenerDetails, Session } from 'electron';
import { LocalFiles, offeredNote, usedNote } from './local-files';
import { decisionFor, type Decision } from './offline-requests';
import { pageFolderOf, type PageFolder } from './page-folder';
import { RefusedLinks } from './refused-links';
import { withTempDir } from './temp-workspace';
import { ConvertFailedError, type ConvertOutput } from './types';

/** A page that will not finish loading must not hold the app open forever. */
const LOAD_TIMEOUT_MS = 60_000;

const PRINT_OPTIONS = {
  pageSize: 'Letter',
  printBackground: true,
} as const;

/** Not `persist:`: nothing the window loads outlives the app. */
const CONVERT_PARTITION = 'legion-pdf-convert';

/** What one hidden window may load, and what it was refused. */
interface PageWatch {
  place: PageFolder;
  refused: RefusedLinks;
  local: LocalFiles;
  /** Decisions still being made (each follows links on disk). */
  pending: Set<Promise<void>>;
}

/**
 * Keyed by the window's web contents id. One session serves every window and
 * Electron keeps one request filter per session, so the filter looks the
 * window up rather than being reinstalled per window (which would leave an
 * earlier window, still printing, under a later window's folder).
 */
const watches = new Map<number, PageWatch>();
let filteredSession: Session | null = null;

function record(decision: Decision, address: string, watch: PageWatch): void {
  if (decision.load) {
    if (decision.localFile !== null) watch.local.use(decision.localFile);
  } else if (decision.refusal === 'beside') {
    watch.local.offer(decision.localFile);
  } else {
    watch.refused.add(decision.refusal, address);
  }
}

function decide(
  details: OnBeforeRequestListenerDetails,
  callback: (response: CallbackResponse) => void
): void {
  const watch =
    details.webContentsId === undefined ? undefined : watches.get(details.webContentsId);
  // A request from no window we are printing has no folder to be held to.
  if (watch === undefined) {
    callback({ cancel: true });
    return;
  }
  const decided = decisionFor(details, watch.place)
    .catch((): Decision => ({ load: false, refusal: 'unseen' }))
    .then((decision) => {
      record(decision, details.url, watch);
      callback({ cancel: !decision.load });
    });
  watch.pending.add(decided);
  void decided.finally(() => watch.pending.delete(decided));
}

/** The hidden windows' own session, with the one filter installed once. */
function convertSession(): Session {
  const own = session.fromPartition(CONVERT_PARTITION, { cache: false });
  if (filteredSession !== own) {
    own.webRequest.onBeforeRequest(decide);
    filteredSession = own;
  }
  return own;
}

/** Races `work` against the load deadline, and clears the timer either way. */
async function withinDeadline<T>(work: Promise<T>, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new ConvertFailedError(`${label} took too long to lay out and was stopped.`)),
      LOAD_TIMEOUT_MS
    );
  });
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

function hiddenWindow(): BrowserWindow {
  return new BrowserWindow({
    show: false,
    webPreferences: {
      session: convertSession(),
      javascript: false,
      plugins: false,
      sandbox: true,
      contextIsolation: true,
      spellcheck: false,
    },
  });
}

/** The receipt: what was left out first (most telling), what was loaded last. */
function outputOf(pdf: Uint8Array, watch: PageWatch): ConvertOutput {
  const localFiles = watch.local.report();
  return {
    bytes: new Uint8Array(pdf),
    notes: [...offeredNote(localFiles), ...watch.refused.notes(), ...usedNote(localFiles)],
    localFiles,
  };
}

async function printLoadedPage(
  filePath: string,
  label: string,
  includeLocalFiles: readonly string[] = []
): Promise<ConvertOutput> {
  // Before the window exists: its very first request is already checked against it.
  const place = await pageFolderOf(filePath, { includeLocalFiles });
  const window = hiddenWindow();
  const id = window.webContents.id;
  const watch: PageWatch = {
    place,
    refused: new RefusedLinks(),
    local: new LocalFiles(),
    pending: new Set(),
  };
  watches.set(id, watch);
  try {
    const pdf = await withinDeadline(
      window.loadFile(filePath).then(() => window.webContents.printToPDF(PRINT_OPTIONS)),
      label
    );
    await Promise.allSettled([...watch.pending]);
    return outputOf(pdf, watch);
  } finally {
    watches.delete(id);
    window.destroy();
  }
}

/**
 * Prints an HTML file already on disk (a .html the attorney chose to open).
 * `includeLocalFiles` names the files beside it the attorney chose to load.
 */
export function printHtmlFile(
  filePath: string,
  label: string,
  includeLocalFiles: readonly string[] = []
): Promise<ConvertOutput> {
  return printLoadedPage(filePath, label, includeLocalFiles);
}

/** Prints HTML we generated, from a temp file that is removed either way. */
export function printHtml(html: string, label: string): Promise<ConvertOutput> {
  return withTempDir('html', async (directory) => {
    const page = join(directory, 'page.html');
    await writeFile(page, html, 'utf8');
    return printLoadedPage(page, label);
  });
}

function escapeText(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
}

/**
 * Last resort for a picture: let Chromium decode it. BMP, GIF and WebP are all
 * formats the browser engine reads natively even where Electron's own
 * `nativeImage` hands back an empty image.
 */
export function printImage(
  bytes: Uint8Array,
  mediaType: string,
  label: string
): Promise<ConvertOutput> {
  const source = `data:${mediaType};base64,${Buffer.from(bytes).toString('base64')}`;
  return printHtml(
    `<!doctype html><meta charset="utf-8"><title>${escapeText(label)}</title>` +
      '<style>@page{margin:0}html,body{margin:0;height:100%}' +
      'body{display:flex;align-items:center;justify-content:center}' +
      'img{max-width:100%;max-height:100vh}</style>' +
      `<img src="${source}" alt="">`,
    label
  );
}
