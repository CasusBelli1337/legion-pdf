/**
 * An answer still arriving, with whatever Markdown it has opened closed off, so
 * `**Supporting` reads as the bold it is becoming rather than as two asterisks
 * that vanish a second later. Shallow on purpose: only the marks a model writes
 * mid sentence, and only on the line being typed. Underscores are left alone.
 */

const FENCE = /^\s*```/gm;

/** A line that so far is only the start of a mark: "-" would turn the line above into a heading. */
const BARE_MARK_LINE = /(^|\n)[ \t]*(?:[-=*+>]{1,3}|#{1,6})[ \t]*$/;

/** A link whose address is half typed shows as its words. */
const OPEN_LINK = /\[([^\]\n]*)\]\([^)\n]*$/;

const BULLET = /^\s*[*+-]\s+/;

/** Asterisks that can open or close emphasis: not escaped, not in code, not "5 * 3". */
function emphasisMarks(line: string): string {
  return line
    .replace(BULLET, '')
    .replace(/\\./g, '')
    .replace(/`[^`]*`/g, '')
    .replace(/(^|\s)\*+(?=\s|$)/g, '$1');
}

const countOf = (text: string, mark: string): number => text.split(mark).length - 1;

function closeEmphasis(line: string): string {
  const marks = emphasisMarks(line);
  const bold = countOf(marks, '**');
  const single = countOf(marks, '*') - bold * 2;
  return `${line}${single % 2 === 1 ? '*' : ''}${bold % 2 === 1 ? '**' : ''}`;
}

export function closeOpenMarks(arriving: string): string {
  // Nothing inside a fence is a mark, so closing the fence is all it needs.
  if ((arriving.match(FENCE)?.length ?? 0) % 2 === 1) return `${arriving}\n\`\`\``;
  const text = arriving.replace(BARE_MARK_LINE, '$1');
  const start = text.lastIndexOf('\n') + 1;
  // A mark with nothing after it is dropped, not closed: an empty pair renders
  // as literal asterisks. A pair that was complete is counted again below.
  const line = text
    .slice(start)
    .replace(/(?:\*{1,3}|`)$/, '')
    .trimEnd();
  if (countOf(line, '`') % 2 === 1) return `${text.slice(0, start)}${line}\``;
  return text.slice(0, start) + closeEmphasis(line.replace(OPEN_LINK, '$1'));
}
