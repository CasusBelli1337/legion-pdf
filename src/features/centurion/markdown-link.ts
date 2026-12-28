/**
 * Which addresses in an answer become links. The same rule main holds in
 * `electron/services/external-link.ts` (https, a real host, no user name in
 * front of it), so nothing is drawn as a link that would do nothing when
 * clicked. A bare word, a "#section" or any other scheme stays words.
 */
export function linkAddress(href: string | undefined): string | null {
  if (href === undefined || !/^https:\/\//i.test(href)) return null;
  try {
    const url = new URL(href);
    const isPlain = url.hostname !== '' && url.username === '' && url.password === '';
    return isPlain ? url.href : null;
  } catch {
    return null;
  }
}
