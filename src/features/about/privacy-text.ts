/**
 * docs/PRIVACY.md, bundled into the app at build time. One source of truth:
 * the note the app shows IS the file in the repo (privacy-text.test.ts holds
 * them to each other), so it can never drift from what GitHub shows.
 */

import privacyMarkdown from '../../../docs/PRIVACY.md?raw';

export const PRIVACY_MARKDOWN: string = privacyMarkdown;
