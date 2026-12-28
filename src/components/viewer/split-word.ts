/**
 * A double-click on a word that is broken across two lines selects the whole
 * word. The browser stops at the hyphen, so "morn-" on one line and "ing" on
 * the next gave half a word – and half a word in a quote.
 *
 * Only a break that copying would heal is joined: a letter, a hyphen at the
 * very end of the line, and a lower-case start on the next (the same test
 * `select-copy/line-seams` uses), so "self-" / "Employed" is left as it is.
 */

export interface LineOfText {
  text: string;
  /** Top of the run on screen; runs on one line share it. */
  top: number;
  height: number;
}

/** How many characters of the next line finish the word selected up to `selectedTo`. */
export function tailOnNextLine(line: string, selectedTo: number, next: string): number {
  const endsLine = /^-\s*$/.test(line.slice(selectedTo));
  if (!endsLine || !/[A-Za-z]$/.test(line.slice(0, selectedTo))) return 0;
  return /^[a-z]+/.exec(next)?.[0].length ?? 0;
}

/** Where on the previous line the word selected from `selectedFrom` begins, or -1. */
export function headOnPreviousLine(line: string, selectedFrom: number, previous: string): number {
  const startsLine = line.slice(0, selectedFrom).trim() === '';
  if (!startsLine || !/^[a-z]/.test(line.slice(selectedFrom))) return -1;
  return /[A-Za-z]+-\s*$/.exec(previous)?.index ?? -1;
}

/** True when two runs sit on different lines of the page. */
export function onDifferentLines(a: LineOfText, b: LineOfText): boolean {
  return Math.abs(a.top - b.top) > Math.min(a.height, b.height) / 2;
}

interface WordSpan {
  node: Node;
  line: LineOfText;
}

function wordSpanOf(span: HTMLElement): WordSpan | null {
  const node = span.firstChild;
  if (node === null) return null;
  const { top, height } = span.getBoundingClientRect();
  return { node, line: { text: node.textContent ?? '', top, height } };
}

/** The run a selection end sits in, with the run beside it on the next (+1) or previous (-1) line. */
function across(
  words: ReadonlyArray<WordSpan | null>,
  container: Node,
  step: 1 | -1
): { here: WordSpan; beside: WordSpan } | null {
  const at = words.findIndex((word) => word?.node === container);
  const here = words[at];
  const beside = words[at + step];
  if (here == null || beside == null || !onDifferentLines(here.line, beside.line)) return null;
  return { here, beside };
}

/**
 * Extends a double-clicked half word over the line break. `spans` are the
 * page's word runs in reading order. Returns true when the selection grew.
 */
export function selectWholeSplitWord(selection: Selection, spans: readonly HTMLElement[]): boolean {
  if (selection.rangeCount === 0 || selection.isCollapsed) return false;
  const range = selection.getRangeAt(0);
  const words = spans.map(wordSpanOf);
  const down = across(words, range.endContainer, 1);
  const tail =
    down === null ? 0 : tailOnNextLine(down.here.line.text, range.endOffset, down.beside.line.text);
  if (down !== null && tail > 0) {
    selection.setBaseAndExtent(range.startContainer, range.startOffset, down.beside.node, tail);
    return true;
  }
  const up = across(words, range.startContainer, -1);
  const head =
    up === null
      ? -1
      : headOnPreviousLine(up.here.line.text, range.startOffset, up.beside.line.text);
  if (up === null || head < 0) return false;
  selection.setBaseAndExtent(up.beside.node, head, range.endContainer, range.endOffset);
  return true;
}
