import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { productionCsp } from './production-csp';

const SOURCE_HTML = readFileSync(join(import.meta.dirname, '../src/index.html'), 'utf8');

function policyOf(html: string): Map<string, string[]> {
  const content = /http-equiv="Content-Security-Policy"\s+content="([^"]*)"/.exec(html)?.[1];
  if (content === undefined) throw new Error('no policy');
  return new Map(
    content
      .split(';')
      .map((directive) => directive.trim().split(/\s+/))
      .filter((parts) => parts[0] !== '')
      .map(([name = '', ...sources]) => [name, sources])
  );
}

describe('the shipped Content-Security-Policy', () => {
  const shipped = policyOf(productionCsp(SOURCE_HTML));

  it('allows the theme boot script by its hash and no other inline script', () => {
    const theme = /<script>([\s\S]*?)<\/script>/.exec(SOURCE_HTML)?.[1] ?? '';
    const hash = createHash('sha256').update(theme).digest('base64');

    expect(shipped.get('script-src')).not.toContain("'unsafe-inline'");
    expect(shipped.get('script-src')).toContain(`'sha256-${hash}'`);
  });

  it('cannot reach services on localhost', () => {
    expect((shipped.get('connect-src') ?? []).join(' ')).not.toContain('localhost');
  });

  it('keeps every other directive as the source wrote it', () => {
    const source = policyOf(SOURCE_HTML);
    for (const name of ['default-src', 'style-src', 'img-src', 'worker-src', 'object-src']) {
      expect(shipped.get(name)).toEqual(source.get(name));
    }
    expect(shipped.get('object-src')).toEqual(["'none'"]);
    expect(shipped.get('frame-src')).toEqual(["'none'"]);
  });

  it('fails loudly on a page with no policy', () => {
    expect(() => productionCsp('<html><head></head></html>')).toThrow(/Content-Security-Policy/);
  });
});
