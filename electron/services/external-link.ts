/**
 * The one gate between the app and the outside world's link handlers.
 *
 * `app:openPath` exists to reveal a file the app just wrote. The status
 * footer's Legion credit needs the same channel to open a web page, and the
 * two are NOT interchangeable: `shell.openPath` cannot open a URL, and
 * `shell.openExternal` will happily hand `javascript:`, `mailto:`, or a custom
 * protocol to whatever is registered for it. So exactly one scheme crosses –
 * https – and everything else stays a file path. Links that try to navigate
 * the window go through `isBrowserLink` here as well (`navigation-guard.ts`).
 */

const WEB_PROTOCOLS: readonly string[] = ['https:', 'http:'];

/**
 * The address as the URL parser reads it, or null when it is not a plain web
 * address. What comes back is what goes to the OS: never the text as typed,
 * which may carry spaces, control characters or a shape the shell reads
 * differently from the parser. An address with a user name in it
 * (`courts.example@elsewhere.example`) is refused: it exists to make
 * one site look like another.
 */
function webUrl(target: string, protocols: readonly string[]): string | null {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    // Not a URL at all – a Windows path, a relative name, anything.
    return null;
  }
  if (!protocols.includes(url.protocol) || url.hostname === '') return null;
  if (url.username !== '' || url.password !== '') return null;
  return url.href;
}

/** The https address to hand `shell.openExternal`, or null for anything else. */
export function externalWebUrl(target: string): string | null {
  return webUrl(target, ['https:']);
}

/** The http(s) address a clicked link may open in the browser, or null. */
export function browserUrl(target: string): string | null {
  return webUrl(target, WEB_PROTOCOLS);
}

/** True only for a well-formed https:// URL. Everything else is a path. */
export function isExternalWebLink(target: string): boolean {
  return externalWebUrl(target) !== null;
}

/**
 * A link inside a document (or anything else that tries to navigate the
 * window) may be plain http too – older filings cite http:// pages – but it
 * never reaches `shell.openExternal` as `file:`, `javascript:`, or a protocol
 * handler such as `ms-msdt:`, which can run code on Windows.
 */
export function isBrowserLink(target: string): boolean {
  return browserUrl(target) !== null;
}
