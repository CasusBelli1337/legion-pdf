/**
 * Drift guards over the words the attorney reads: string literals and JSX text
 * in src/, shared/, electron/ and core/ (core's error messages reach the
 * footer). Comments and code names are left alone, and so is a bare lowercase
 * token such as 'cancelled', which is a status value the code compares, not a
 * word on the screen.
 *
 * The rules (written out for people in docs/references/ui-wording.md):
 * American spelling (the app is made for California litigators); one name for
 * each tool, the one All tools shows – so a message that sends the attorney to
 * a tool sends them to a name they can find; and the tone rules – no
 * exclamation marks, no em dashes, no developer words, no blame, one verb for
 * each kind of taking-away, and dates that read the same on every computer.
 */

import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT, isProse, shippedFiles, shownText, withoutComments } from './ui-wording.testkit';
import { TONE_RULES, toneProblems } from './ui-wording-tone.testkit';

/** British spelling (as a word start) → the American one the app uses. */
const AMERICAN: Readonly<Record<string, string>> = {
  colour: 'color',
  centre: 'center',
  centred: 'centered',
  licence: 'license',
  grey: 'gray',
  cancelled: 'canceled',
  cancelling: 'canceling',
  organis: 'organiz-',
  recognis: 'recogniz-',
  customis: 'customiz-',
  summaris: 'summariz-',
  authoris: 'authoriz-',
  sanitis: 'sanitiz-',
  minimis: 'minimiz-',
  maximis: 'maximiz-',
  optimis: 'optimiz-',
  finalis: 'finaliz-',
  prioritis: 'prioritiz-',
  categoris: 'categoriz-',
  analyse: 'analyze',
  behaviour: 'behavior',
  favourite: 'favorite',
  honour: 'honor',
  neighbour: 'neighbor',
  catalogue: 'catalog',
  dialogue: 'dialog',
  judgement: 'judgment',
  labelled: 'labeled',
  travelled: 'traveled',
  defence: 'defense',
  practising: 'practicing',
  whilst: 'while',
  amongst: 'among',
  learnt: 'learned',
  unticked: 'unchecked',
  untick: 'uncheck',
  ticked: 'checked',
};

const BRITISH = new RegExp(`\\b(${Object.keys(AMERICAN).join('|')})`, 'gi');

/** A tool called by a name All tools does not use → the name it does use. */
const TOOL_NAMES: readonly { wrong: RegExp; right: string }[] = [
  { wrong: /\buse Redaction\b|\bRedaction (panel|tool)\b/i, right: 'Redact' },
  { wrong: /\bhidden data\b/i, right: 'Remove hidden information' },
  { wrong: /\bRemove hidden info\b(?!rmation)/, right: 'Remove hidden information' },
  { wrong: /\bText Recognition\b/, right: 'Recognize text (OCR)' },
  { wrong: /\bFill Forms\b/, right: 'Fill in a form' },
  { wrong: /\bE-Sign\b/, right: 'Request e-signatures' },
  { wrong: /\bStamps (?:&|and) [Mm]arks\b/, right: 'the tool by its own name' },
  { wrong: /\bExhibit stamp\b(?!s)/, right: 'Exhibit stamps' },
  {
    wrong: /\b(?:Bates Numbering|Organize Pages|Combine Files|Page Numbers)\b/,
    right: 'the name in sentence case',
  },
];

function britishIn(text: string): string[] {
  return [...text.matchAll(BRITISH)]
    .map((match) => match[0])
    .filter((word) => !/^labelledby$/i.test(word));
}

describe('the words the app shows', () => {
  it('finds no British spelling in a string or a JSX text', () => {
    const found = shippedFiles().flatMap((path) =>
      shownText(path).flatMap((text) =>
        britishIn(text).map(
          (word) =>
            `${relative(ROOT, path)}: "${word}" → ${AMERICAN[word.toLowerCase()] ?? '?'} in "${text.trim().slice(0, 80)}"`
        )
      )
    );
    expect(found).toEqual([]);
  });

  it('would catch one', () => {
    expect(britishIn('Text colour')).toEqual(['colour']);
    expect(britishIn('The run was cancelled.')).toEqual(['cancelled']);
  });

  it('calls every tool by its All tools name', () => {
    const found = shippedFiles().flatMap((path) =>
      shownText(path).flatMap((text) =>
        TOOL_NAMES.filter((rule) => rule.wrong.test(text)).map(
          (rule) => `${relative(ROOT, path)}: say "${rule.right}" in "${text.trim().slice(0, 80)}"`
        )
      )
    );
    expect(found).toEqual([]);
  });

  it('reads enough of the app to mean something', () => {
    const files = shippedFiles();
    expect(files.length).toBeGreaterThan(300);
    expect(files.some((path) => path.endsWith('about-panel.tsx'))).toBe(true);
  });
});

describe('the tone of the words the app shows', () => {
  it('has no exclamation mark, em dash, developer word, blame, or wrong verb', () => {
    const found = shippedFiles().flatMap((path) =>
      shownText(path)
        .filter(isProse)
        .flatMap((text) =>
          toneProblems(relative(ROOT, path), text).map(
            (rule) => `${relative(ROOT, path)}: ${rule} in "${text.trim().slice(0, 90)}"`
          )
        )
    );
    expect(found).toEqual([]);
  });

  it('would catch each rule', () => {
    const caught = (text: string): string[] => toneProblems('src/x.tsx', text);
    expect(caught('Saved your document!')).toEqual([TONE_RULES.exclamation]);
    expect(caught('Done \u2014 nothing changed')).toEqual([TONE_RULES.emDash]);
    expect(caught('Unsaved changes - Brief.pdf')).toEqual([TONE_RULES.hyphenDash]);
    expect(caught('Checking for updates...')).toEqual([TONE_RULES.dots]);
    expect(caught('Checking for updates\u2026')).toEqual([]);
    expect(caught('Untick the box')).toEqual([]);
    expect(caught('Page 3 could not be rasterized.')).toEqual([TONE_RULES.jargon]);
    expect(caught('Invalid page range.')).toEqual([TONE_RULES.blame]);
    expect(caught('Remove the mark on page 2')).toEqual([TONE_RULES.removeWhatYouMade]);
    expect(caught('Delete hidden information')).toEqual([TONE_RULES.deleteFromFile]);
    expect(caught('Remove hidden information from the file')).toEqual([]);
    expect(caught('Delete pages from this document')).toEqual([]);
  });

  it("never writes a date or a number in the computer's own regional format", () => {
    const found = shippedFiles().flatMap((path) =>
      [
        ...withoutComments(readFileSync(path, 'utf8')).matchAll(
          /toLocale(?:Date|Time)?String\(\s*\)/g
        ),
      ].map((match) => `${relative(ROOT, path)}: ${match[0]} – use plainDate / digits (shared/)`)
    );
    expect(found).toEqual([]);
  });
});
