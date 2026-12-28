/**
 * The tone rules the wording guard holds every shown string to
 * (`ui-wording.test.ts`; the rules for people are docs/references/ui-wording.md).
 */

export const TONE_RULES = {
  exclamation: 'an exclamation mark',
  emDash: 'an em dash (write " – ")',
  hyphenDash: 'a hyphen used as a dash (write " – ")',
  dots: 'three dots (write the one character "…")',
  jargon: 'a developer word (say what the attorney sees: picture, page, markup)',
  blame: 'blame ("invalid", "you must", "failed to")',
  removeWhatYouMade: '"Remove" for something the attorney made (say Delete)',
  deleteFromFile: '"Delete" for something taken out of a file (say Remove)',
} as const;

type ToneRule = (typeof TONE_RULES)[keyof typeof TONE_RULES];

const CHECKS: readonly { rule: ToneRule; test: RegExp }[] = [
  { rule: TONE_RULES.exclamation, test: /[A-Za-z)]!(\s|$)/ },
  { rule: TONE_RULES.emDash, test: /\u2014/ },
  { rule: TONE_RULES.hyphenDash, test: /[A-Za-z,] - [A-Za-z]/ },
  { rule: TONE_RULES.dots, test: /[A-Za-z]\.\.\.(\s|$)/ },
  {
    rule: TONE_RULES.jargon,
    test: /\b(XObjects?|IPC|glyphs?|rasteri[sz]\w*|rasters?|renderer|annotations?|content streams?)\b/i,
  },
  {
    rule: TONE_RULES.blame,
    test: /\b(invalid|illegal|you (must|forgot|failed)|failed to|oops)\b/i,
  },
  {
    rule: TONE_RULES.removeWhatYouMade,
    // "Remove the mark on page 2", "Remove every mark", "Remove the date field" – the
    // thing itself named within two words. Not "Remove Jane and her fields" (a
    // signer taken off a list) or "Remove this text too – the page's picture …"
    // (hidden text taken out of a file).
    test: /\bRemove (?:the|this|every|all) (?:[\w-]+ ){0,2}(pages?|marks?|fields?|bookmarks?)\b/,
  },
  {
    rule: TONE_RULES.deleteFromFile,
    test: /\bDelete\b[^.]{0,25}\b(hidden|metadata|passwords?|attachments?|layers?)\b/i,
  },
];

/**
 * Files whose strings never reach the attorney: text for code review (the IPC
 * policy table), for the model (Centurion's tool schema), for another program
 * (PowerShell, PDF operators), or a programming fault the app cannot hit.
 */
const NOT_SHOWN: readonly string[] = [
  'shared/ipc-policy-table.ts',
  'electron/ipc/guard.ts',
  'electron/services/centurion-tool-catalog.ts',
  'electron/services/convert/office-com.ts',
  'core/ops/scrub-resources-inline.ts',
  'src/components/viewer/viewer-context.ts',
  'src/main.tsx',
];

/** The rules `text` (shown by `file`) breaks. */
export function toneProblems(file: string, text: string): ToneRule[] {
  if (NOT_SHOWN.includes(file)) return [];
  return CHECKS.filter((check) => check.test.test(text)).map((check) => check.rule);
}
