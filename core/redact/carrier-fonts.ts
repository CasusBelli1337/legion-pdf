/**
 * Reading an appearance stream the way a reader does: through its fonts.
 *
 * A typed text box or stamp that Word, Acrobat or a form tool drew in a subset
 * font stores glyph numbers, not letters, so "Daniel" never appears as a
 * string. Each shown string is split into character codes by the font in force
 * (`Tf`) and mapped back to letters through that font's own tables (ToUnicode
 * or its encoding), so the census matches what the appearance actually says.
 */

import type { PDFStream } from 'pdf-lib';
import { PDFDict, PDFName } from 'pdf-lib';
import { tokenize } from '@core/edit';
import { fontCodecsOf } from '@core/edit/font-codec';
import type { FontCodec } from '@core/edit/font-codec';
import { decodedStream } from '@core/ops';
import { throwIfTooLarge } from '@core/streams/decode-capped';

const SHOW_OPERATORS = new Set(['Tj', 'TJ', "'", '"']);

function codesOf(bytes: readonly number[], codeBytes: 1 | 2): number[] {
  if (codeBytes === 1) return [...bytes];
  const codes: number[] = [];
  for (let index = 0; index + 1 < bytes.length; index += 2) {
    codes.push(((bytes[index] ?? 0) << 8) | (bytes[index + 1] ?? 0));
  }
  return codes;
}

function decoded(codec: FontCodec | undefined, bytes: readonly number[]): string {
  if (codec === undefined) return '';
  return codesOf(bytes, codec.codeBytes)
    .map((code) => codec.decode(code) ?? '')
    .join('');
}

/** The letters one content stream shows, decoded through `resources`' fonts. */
export function textThroughFonts(content: Uint8Array, resources: PDFDict | undefined): string {
  const codecs = fontCodecsOf(resources);
  if (codecs.size === 0) return '';
  let font: FontCodec | undefined;
  let pending: number[][] = [];
  const shown: string[] = [];
  let lastName = '';
  for (const token of tokenize(content)) {
    if (token.kind === 'name') lastName = token.text.replace(/^\//, '');
    if (token.kind === 'string') pending.push(token.bytes);
    if (token.kind !== 'operator') continue;
    if (token.text === 'Tf') font = codecs.get(lastName);
    if (SHOW_OPERATORS.has(token.text))
      shown.push(pending.map((bytes) => decoded(font, bytes)).join(''));
    pending = [];
  }
  return shown.join(' ');
}

/** An appearance (form XObject) stream's text through its own fonts, or '' when it has none. */
export function appearanceText(stream: PDFStream): string {
  const resources = stream.dict.lookupMaybe(PDFName.of('Resources'), PDFDict);
  const content = decodedStream(stream);
  if (content === null) return '';
  try {
    return textThroughFonts(content, resources);
  } catch (error) {
    throwIfTooLarge(error);
    // A stream the lexer cannot read keeps only the byte views (carrier-text.ts).
    return '';
  }
}
