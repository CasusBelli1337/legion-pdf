/**
 * A paragraph as words, each remembering how it was set.
 *
 * An attorney who fixes one word in a paragraph has not asked for the rest of
 * it to change: the italic case name three lines up must stay italic, the
 * footnote mark must stay small and raised, the bullet must stay a bullet. So
 * the paragraph on the page is read into tokens that keep their own glyphs
 * (face, size, colour, rise), the typed text is cut into tokens the same way,
 * and the two are matched: a token the attorney did not touch is the old token,
 * glyph for glyph; a changed one borrows the dress of the word it replaced.
 *
 * Pure: lines in, tokens out. Fonts are not consulted here (plan-edit.ts does
 * that), so the matching rules are tested on synthetic glyphs.
 */

import { matchKeys } from './match-keys';
import { toFrame, WORD_GAP, type PlacedGlyph, type TextLine } from './text-lines';
import { ENDS_BREAKABLE, STARTS_WORD, partsOf, tokensOfText } from './typed-tokens';

export interface Style {
  fontName: string;
  /** Drawn size in user-space points. */
  size: number;
  /** "#rrggbb". */
  color: string;
  /** How far above the line's baseline the glyph sits; a superscript's lift. */
  rise: number;
}

export function sameStyle(first: Style, second: Style): boolean {
  return (
    first.fontName === second.fontName &&
    first.size === second.size &&
    first.color === second.color &&
    first.rise === second.rise
  );
}

/** One glyph the page already draws, and what it reads as. */
export interface GlyphUnit {
  chars: string;
  code: number;
  style: Style;
}

export interface OldToken {
  text: string;
  units: GlyphUnit[];
  /** Index of the line it stands on, within the paragraph. */
  line: number;
  /** True when it continues the token before it with no space ("attorney-" + "client"). */
  glued: boolean;
  /** Where it starts along the baseline when it stands after a tab; null after a space. */
  tab: number | null;
}

/** Text to be set: glyphs the page already had, or new words in a borrowed style. */
export type Piece =
  { kind: 'kept'; units: GlyphUnit[] } | { kind: 'fresh'; text: string; style: Style };

export interface PlannedToken {
  text: string;
  glued: boolean;
  /** How many of the attorney's own line breaks (Enter) come before it; 2 leaves a blank line. */
  breaks: number;
  /** The old token this is, untouched; -1 when it is new or changed. */
  old: number;
  /** The tab stop it keeps: its own, or that of the word it replaced. */
  tab: number | null;
  pieces: Piece[];
}

/** A word may break after one of these when a letter or digit follows. */
function tidy(value: number): number {
  return Math.round(value * 100) / 100;
}

function unitOf(glyph: PlacedGlyph, chars: string, baseline: number, angle: number): GlyphUnit {
  const lift = toFrame(glyph.origin, angle).across - baseline;
  return {
    chars,
    code: glyph.code,
    style: {
      fontName: glyph.fontName,
      size: glyph.size,
      color: glyph.fillColor,
      // Dust from the matrix arithmetic is not a superscript.
      rise: Math.abs(lift) < 0.02 * glyph.size ? 0 : tidy(lift),
    },
  };
}

/** A gap this many sizes wide inside a line was a tab, not a space: what follows stays put. */
const TAB_GAP = 1;

interface LineWord {
  units: GlyphUnit[];
  /** Where the word starts along the baseline when a tab-wide gap comes before it. */
  tab: number | null;
}

/** One line's glyphs gathered into words, by the same gaps that make its text. */
function wordsOfLine(line: TextLine, angle: number): LineWord[] {
  const words: LineWord[] = [];
  let current: LineWord = { units: [], tab: null };
  let penEnd: number | null = null;
  let inkEnd: number | null = null;
  line.glyphs.forEach((glyph, index) => {
    const start = toFrame(glyph.origin, angle).along;
    const chars = line.chars[index] ?? '';
    const isSpace = chars.trim() === '';
    if (penEnd !== null && (isSpace || start - penEnd > WORD_GAP * glyph.size)) {
      if (current.units.length > 0) words.push(current);
      current = { units: [], tab: null };
    }
    penEnd = start + glyph.advance;
    if (isSpace) return;
    if (current.units.length === 0 && inkEnd !== null && start - inkEnd > TAB_GAP * glyph.size) {
      current.tab = start;
    }
    current.units.push(unitOf(glyph, chars, line.baseline, angle));
    inkEnd = penEnd;
  });
  if (current.units.length > 0) words.push(current);
  return words;
}

/** Cuts one word's glyphs where `partsOf` cuts its text. */
function tokensOfWord(word: LineWord, line: number): OldToken[] {
  const { units } = word;
  const text = units.map((unit) => unit.chars).join('');
  const tokens: OldToken[] = [];
  let at = 0;
  for (const part of partsOf(text)) {
    const taken: GlyphUnit[] = [];
    let length = 0;
    while (at < units.length && length < part.length) {
      const unit = units[at]!;
      taken.push(unit);
      length += unit.chars.length;
      at += 1;
    }
    tokens.push({
      text: taken.map((unit) => unit.chars).join(''),
      units: taken,
      line,
      glued: tokens.length > 0,
      tab: tokens.length === 0 ? word.tab : null,
    });
  }
  return tokens;
}

/**
 * The paragraph's tokens in reading order. A word broken at a hyphen across two
 * lines ("long-" / "term") is glued back, so the text the attorney is handed
 * reads "long-term" and not "long- term".
 */
export function tokensOfLines(lines: readonly TextLine[], angle: number): OldToken[] {
  const tokens: OldToken[] = [];
  lines.forEach((line, lineIndex) => {
    wordsOfLine(line, angle).forEach((word, wordIndex) => {
      const parts = tokensOfWord(word, lineIndex);
      const first = parts[0];
      const previous = tokens.at(-1);
      if (wordIndex === 0 && first !== undefined && previous !== undefined) {
        first.glued = ENDS_BREAKABLE.test(previous.text) && STARTS_WORD.test(first.text);
      }
      tokens.push(...parts);
    });
  });
  return tokens;
}

/** The paragraph as running text: what the editor is seeded with. */
export function flowText(tokens: readonly OldToken[]): string {
  return tokens
    .map((token, index) => (index === 0 || token.glued ? '' : ' ') + token.text)
    .join('');
}

/** The style most of a token's letters are set in; a raised mark does not decide it. */
export function mainStyle(token: OldToken): Style {
  const weights = new Map<string, { style: Style; weight: number }>();
  for (const unit of token.units) {
    const key = `${unit.style.fontName}|${unit.style.size}|${unit.style.color}|${unit.style.rise}`;
    const entry = weights.get(key) ?? { style: unit.style, weight: 0 };
    entry.weight += unit.chars.length * (unit.style.rise === 0 ? 4 : 1);
    weights.set(key, entry);
  }
  let best: { style: Style; weight: number } | undefined;
  for (const entry of weights.values())
    if (best === undefined || entry.weight > best.weight) best = entry;
  return { ...(best?.style ?? { fontName: '', size: 0, color: '#000000' }), rise: 0 };
}

/**
 * A changed word in the dress of the word it replaced: the letters it still
 * starts and ends with keep their own glyphs ("requires.¹" → "required.¹" keeps
 * the raised mark), and what is new between them takes the word's main style.
 */
function restyle(text: string, old: OldToken): Piece[] {
  let from = 0;
  let head = 0;
  while (head < old.units.length && text.startsWith(old.units[head]!.chars, from)) {
    from += old.units[head]!.chars.length;
    head += 1;
  }
  let until = text.length;
  let tail = old.units.length;
  while (tail > head && text.slice(from, until).endsWith(old.units[tail - 1]!.chars)) {
    until -= old.units[tail - 1]!.chars.length;
    tail -= 1;
  }
  const pieces: Piece[] = [];
  if (head > 0) pieces.push({ kind: 'kept', units: old.units.slice(0, head) });
  if (until > from) {
    pieces.push({ kind: 'fresh', text: text.slice(from, until), style: mainStyle(old) });
  }
  if (tail < old.units.length) pieces.push({ kind: 'kept', units: old.units.slice(tail) });
  return pieces;
}

const keyOf = (token: { text: string; glued: boolean }): string =>
  `${token.glued ? '+' : ' '}${token.text}`;

/**
 * The typed text as tokens, each matched to the old token it is or dressed like
 * the old token it replaces (or, for words added where none stood, like the
 * word before them).
 */
export function planTokens(old: readonly OldToken[], text: string): PlannedToken[] {
  const typed = tokensOfText(text);
  const match = matchKeys(old.map(keyOf), typed.map(keyOf));
  const taken = new Set(match.filter((index) => index >= 0));
  let lastOld = -1;
  let sinceMatch = 0;
  // The old token whose dress the next added word borrows: the last one read or replaced.
  let source = old[0];
  return typed.map((token, index) => {
    const matched = match[index] ?? -1;
    const kept = old[matched];
    if (kept !== undefined) {
      lastOld = matched;
      sinceMatch = 0;
      source = kept;
      return {
        ...token,
        old: matched,
        tab: kept.tab,
        pieces: [{ kind: 'kept', units: kept.units }],
      };
    }
    const at = lastOld + 1 + sinceMatch;
    const replaced = taken.has(at) ? undefined : old[at];
    sinceMatch += 1;
    if (replaced !== undefined) {
      source = replaced;
      return { ...token, old: -1, tab: replaced.tab, pieces: restyle(token.text, replaced) };
    }
    const pieces: Piece[] =
      source === undefined ? [] : [{ kind: 'fresh', text: token.text, style: mainStyle(source) }];
    return { ...token, old: -1, tab: null, pieces };
  });
}
