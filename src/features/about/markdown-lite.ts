/**
 * Just enough Markdown to show docs/PRIVACY.md inside the app as it reads on
 * GitHub: headings, paragraphs, bulleted lists (nested by indent), **bold**
 * and `code`. The document is ours and plain, so a full Markdown library
 * would be weight with nothing to do; anything else shows as written.
 */

export type MarkdownBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; items: Array<{ text: string; depth: number }> };

export type InlinePiece = { kind: 'text' | 'bold' | 'code'; text: string };

const HEADING = /^(#{1,3}) (.*)$/;
const ITEM = /^( *)- (.*)$/;

function appendTo(text: string, line: string): string {
  return text === '' ? line.trim() : `${text} ${line.trim()}`;
}

function headingOf(line: string): MarkdownBlock | null {
  const match = HEADING.exec(line);
  if (match === null) return null;
  const level = Math.min(3, (match[1] ?? '#').length) as 1 | 2 | 3;
  return { kind: 'heading', level, text: match[2] ?? '' };
}

function addItem(blocks: MarkdownBlock[], match: RegExpExecArray, afterBlank: boolean): void {
  const entry = { text: match[2] ?? '', depth: Math.floor((match[1] ?? '').length / 2) };
  const last = blocks.at(-1);
  if (last?.kind === 'list' && !afterBlank) last.items.push(entry);
  else blocks.push({ kind: 'list', items: [entry] });
}

/** Plain text: it continues the list item or paragraph above, or starts a paragraph. */
function addText(blocks: MarkdownBlock[], line: string, afterBlank: boolean): void {
  const last = blocks.at(-1);
  const lastItem = last?.kind === 'list' ? last.items.at(-1) : undefined;
  if (!afterBlank && lastItem !== undefined && line.startsWith(' ')) {
    lastItem.text = appendTo(lastItem.text, line);
  } else if (!afterBlank && last?.kind === 'paragraph') {
    last.text = appendTo(last.text, line);
  } else {
    blocks.push({ kind: 'paragraph', text: line.trim() });
  }
}

/** Adds one line to the blocks so far. */
function addLine(blocks: MarkdownBlock[], line: string, afterBlank: boolean): void {
  const heading = headingOf(line);
  if (heading !== null) {
    blocks.push(heading);
    return;
  }
  const item = ITEM.exec(line);
  if (item !== null) addItem(blocks, item, afterBlank);
  else addText(blocks, line, afterBlank);
}

export function parseMarkdown(source: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  let afterBlank = true;
  for (const line of source.replaceAll('\r\n', '\n').split('\n')) {
    if (line.trim() === '') {
      afterBlank = true;
      continue;
    }
    addLine(blocks, line, afterBlank);
    afterBlank = false;
  }
  return blocks;
}

/** **bold** and `code` inside one line of text; everything else is plain. */
export function parseInline(text: string): InlinePiece[] {
  return text
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/)
    .filter((piece) => piece !== '')
    .map((piece): InlinePiece => {
      if (piece.startsWith('**') && piece.endsWith('**') && piece.length > 4) {
        return { kind: 'bold', text: piece.slice(2, -2) };
      }
      if (piece.startsWith('`') && piece.endsWith('`') && piece.length > 2) {
        return { kind: 'code', text: piece.slice(1, -1) };
      }
      return { kind: 'text', text: piece };
    });
}
