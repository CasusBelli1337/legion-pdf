import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * House style for everything an attorney reads: " – " (spaced en dash), never
 * an em dash. Comments are free; strings and JSX text are not. The TypeScript
 * parser tells the two apart, so a dash in a comment never trips this. Core
 * and shared count too: their error messages end up in the footer.
 */

const ROOT = join(import.meta.dirname, '..');
const ZONES = ['src', 'electron', 'core', 'shared'];
const EM_DASH = '—';

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

function isTextNode(node: ts.Node): node is ts.LiteralLikeNode | ts.JsxText {
  return (
    ts.isStringLiteral(node) ||
    ts.isNoSubstitutionTemplateLiteral(node) ||
    ts.isTemplateHead(node) ||
    ts.isTemplateMiddle(node) ||
    ts.isTemplateTail(node) ||
    ts.isJsxText(node)
  );
}

/** A key in a lookup table (a glyph-width map) is data, not a sentence. */
function isPropertyKey(node: ts.Node): boolean {
  return ts.isPropertyAssignment(node.parent) && node.parent.name === node;
}

function emDashesIn(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  if (!text.includes(EM_DASH)) return [];
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (isTextNode(node) && node.text.includes(EM_DASH) && !isPropertyKey(node)) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
      found.push(`${relative(ROOT, file)}:${line + 1}: ${node.text.trim().slice(0, 80)}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe('em-dash drift guard', () => {
  it('finds no em dash in any string or JSX text', () => {
    const offenders = ZONES.flatMap((zone) => sourceFiles(join(ROOT, zone))).flatMap(emDashesIn);
    expect(offenders).toEqual([]);
  });
});
