/**
 * The first lines of a release's notes, as plain text for the popover.
 *
 * electron-updater hands notes over in more than one shape: GitHub releases
 * arrive as HTML (the release body, rendered), a `latest.yml` can carry plain
 * text or Markdown, and a full changelog is a list of { version, note }. The
 * renderer never sees markup: it is reduced to text here, so nothing from a
 * release page is ever put into the DOM as HTML.
 */

export const NOTE_LINE_LIMIT = 3;
const NOTE_LENGTH_LIMIT = 140;

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
};

function decodeEntities(text: string): string {
  return text
    .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (entity) => ENTITIES[entity] ?? entity)
    .replace(/&#(\d+);/g, (_entity, code: string) => String.fromCodePoint(Number(code)));
}

/** Block-level tags end a line; every other tag simply disappears. */
function stripMarkup(html: string): string {
  return html
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\b[^>]*>/gi, '\n')
    .replace(/<\s*li\b[^>]*>/gi, '\n- ')
    .replace(/<[^>]*>/g, '');
}

/** Markdown headings and emphasis read badly as plain text; bullets stay. */
function plainLine(line: string): string {
  return decodeEntities(line)
    .replace(/^\s*#{1,6}\s+/, '')
    .replace(/^\s*[*+]\s+/, '- ')
    .replace(/(\*\*|__|`)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function shorten(line: string): string {
  if (line.length <= NOTE_LENGTH_LIMIT) return line;
  return `${line.slice(0, NOTE_LENGTH_LIMIT - 3).trimEnd()}...`;
}

function asText(notes: unknown): string {
  if (typeof notes === 'string') return notes;
  if (!Array.isArray(notes)) return '';
  // A changelog: newest entry first, which is what the attorney is about to get.
  const first: unknown = notes[0];
  if (typeof first === 'object' && first !== null && 'note' in first) {
    const note = (first as { note: unknown }).note;
    return typeof note === 'string' ? note : '';
  }
  return '';
}

/** Up to NOTE_LINE_LIMIT non-empty plain-text lines; [] when there are no notes. */
export function releaseNoteLines(notes: unknown): string[] {
  return stripMarkup(asText(notes))
    .split(/\r?\n/)
    .map(plainLine)
    .filter((line) => line !== '' && line !== '-')
    .slice(0, NOTE_LINE_LIMIT)
    .map(shorten);
}
