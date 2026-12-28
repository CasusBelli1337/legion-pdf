/**
 * Build-time only: tightens the renderer's Content-Security-Policy for the
 * shipped app (`electron.vite.config.ts` runs it on the built index.html).
 *
 * `src/index.html` has to serve the dev server too, and there Vite's React
 * refresh injects an inline script and HMR talks to localhost. The packaged
 * app needs neither, so the shipped policy names the one inline script it does
 * run (the theme boot) by its hash instead of allowing every inline script,
 * and no longer lets the page connect to services on the attorney's machine.
 */

import { createHash } from 'node:crypto';

/** Classic inline scripts – the ones with no attributes at all. */
const INLINE_SCRIPT = /<script>([\s\S]*?)<\/script>/g;
const CSP_META = /(<meta\s+http-equiv="Content-Security-Policy"\s+content=")([^"]*)(")/;

function scriptHashes(html: string): string[] {
  return [...html.matchAll(INLINE_SCRIPT)].map((match) => {
    const digest = createHash('sha256')
      .update(match[1] ?? '')
      .digest('base64');
    return `'sha256-${digest}'`;
  });
}

function harden(policy: string, hashes: readonly string[]): string {
  return policy
    .split(';')
    .map((directive) => directive.trim())
    .filter((directive) => directive !== '')
    .map((directive) => {
      const [name = '', ...sources] = directive.split(/\s+/);
      if (name === 'script-src') {
        return [name, ...sources.filter((source) => source !== "'unsafe-inline'"), ...hashes].join(
          ' '
        );
      }
      if (name === 'connect-src') {
        return [name, ...sources.filter((source) => !source.includes('localhost'))].join(' ');
      }
      return directive;
    })
    .join('; ');
}

/** Throws when the page has no policy to harden: shipping without one must be loud. */
export function productionCsp(html: string): string {
  if (!CSP_META.test(html)) {
    throw new Error('index.html has no Content-Security-Policy meta tag to harden.');
  }
  const hashes = scriptHashes(html);
  return html.replace(
    CSP_META,
    (_match, open: string, policy: string, close: string) => open + harden(policy, hashes) + close
  );
}
