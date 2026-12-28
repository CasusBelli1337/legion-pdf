/**
 * The web engine inside Legion PDF (Chromium, through Electron) reaches the
 * internet by itself in exactly one way: it downloads a spell-check word list
 * from Google (redirector.gvt1.com) the first time a session starts, although
 * no window ever checks spelling. docs/PRIVACY.md promises the program makes
 * no request the attorney did not ask for, except the update check.
 *
 * So every session, the default one and each one made later (the conversion
 * window's, the updater's), gets its spell checker switched off, its language
 * list emptied, and its download address pointed at this computer – three
 * locks, because one alone has to be trusted to cover every platform.
 *
 * No Chromium switches are added: the "background networking", component
 * update, domain reliability, safe-browsing and variations switches are not
 * read by Electron's engine at all (none appears in the Electron 43 binary),
 * and the engine has none of those services to switch off.
 */

/**
 * Where a stray dictionary download would go: this computer, on a port no
 * program can listen on, so the request fails before anything leaves.
 */
export const DEAD_DICTIONARY_URL = 'http://127.0.0.1:0/';

/** The slice of Electron's `Session` this needs; injected so it unit-tests in Node. */
export interface SpellCheckingSession {
  setSpellCheckerEnabled(enable: boolean): void;
  setSpellCheckerLanguages(languages: string[]): void;
  setSpellCheckerDictionaryDownloadURL(url: string): void;
}

/** Switch a session's spell checker off so it never fetches a word list. */
export function quietSession(session: SpellCheckingSession): void {
  session.setSpellCheckerEnabled(false);
  session.setSpellCheckerLanguages([]);
  session.setSpellCheckerDictionaryDownloadURL(DEAD_DICTIONARY_URL);
}
