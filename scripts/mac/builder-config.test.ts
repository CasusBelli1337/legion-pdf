import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { IMAGE_EXTENSIONS, OPENABLE_EXTENSIONS } from '../../shared/convert-inputs';
import { entitlementKeys } from './code-signature.mjs';
import { OLDEST_MACOS } from './tesseract-bundle.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const require = createRequire(import.meta.url);
const yaml = require('js-yaml') as { load(text: string): unknown };

interface Matcher {
  from: string;
  to: string;
  patterns: string[];
}
interface Association {
  ext: string | string[];
  rank?: string;
}
interface Config {
  mac: Record<string, unknown> & { fileAssociations: Association[] };
  win: Record<string, unknown>;
  fileAssociations: Association[];
}
const config = yaml.load(read('electron-builder.yml')) as Config;

/** What electron-builder itself would copy for one platform. */
function copied(name: 'extraResources' | 'extraFiles', platform: 'win' | 'mac'): Matcher[] {
  const { getFileMatchers } = require('app-builder-lib/out/fileMatcher') as {
    getFileMatchers(c: Config, n: string, to: string, options: unknown): Matcher[] | null;
  };
  const found = getFileMatchers(config, name, '/app', {
    macroExpander: (pattern: string) => pattern,
    customBuildOptions: config[platform],
    globalOutDir: '/out',
    defaultSrc: '/src',
  });
  return (found ?? []).map(({ from, to, patterns }) => ({ from, to, patterns }));
}

describe('what the Windows installer carries is what it carried before there was a Mac build', () => {
  it('the same Tesseract, without its training viewer', () => {
    expect(copied('extraResources', 'win')).toEqual([
      {
        from: '/src/resources/tesseract-win',
        to: '/app/tesseract-win',
        patterns: ['**/*', '!tessdata/*.jar'],
      },
    ]);
  });

  it('the same licence and notices beside the program', () => {
    expect(copied('extraFiles', 'win').map(({ from, to }) => [from, to])).toEqual([
      ['/src/LICENSE', '/app/LICENSE.txt'],
      ['/src/THIRD-PARTY-NOTICES.txt', '/app/THIRD-PARTY-NOTICES.txt'],
    ]);
  });

  it('nothing of the Mac’s, and the Mac nothing of Windows’', () => {
    expect(JSON.stringify(copied('extraResources', 'win'))).not.toContain('mac');
    const mac = JSON.stringify([
      ...copied('extraResources', 'mac'),
      ...copied('extraFiles', 'mac'),
    ]);
    expect(mac).not.toContain('tesseract-win');
    expect(mac).toContain('/src/THIRD-PARTY-NOTICES-MAC.txt');
  });
});

describe('the Mac app', () => {
  // #seam:openable-extensions
  it('is offered in Finder for what it opens without Office, and never as the default', () => {
    const kinds = [...config.fileAssociations, ...config.mac.fileAssociations];
    const offered = kinds.flatMap(({ ext }) => ext).map((ext) => `.${ext}`);
    expect(OPENABLE_EXTENSIONS).toEqual(expect.arrayContaining(offered));
    expect(offered).toEqual(
      expect.arrayContaining(['.pdf', '.docx', '.txt', '.html', ...IMAGE_EXTENSIONS])
    );
    for (const office of ['.doc', '.rtf', '.xls', '.xlsx', '.ppt', '.pptx']) {
      expect(offered).not.toContain(office);
    }
    expect(kinds.map(({ rank }) => rank)).toEqual(kinds.map(() => 'Alternate'));
  });

  it('asks macOS for one permission; only an ad hoc test build gets a second', () => {
    expect(entitlementKeys(read('build/entitlements.mac.plist'))).toEqual([
      'com.apple.security.cs.allow-jit',
    ]);
    expect(entitlementKeys(read('build/entitlements.mac.test.plist'))).toEqual([
      'com.apple.security.cs.allow-jit',
      'com.apple.security.cs.disable-library-validation',
    ]);
    expect(config.mac['entitlements']).toBe('build/entitlements.mac.plist');
  });

  it('runs on the oldest macOS its libraries were checked against, on both kinds of Mac', () => {
    expect(Number.parseInt(String(config.mac['minimumSystemVersion']), 10)).toBe(OLDEST_MACOS);
    expect(config.mac['target']).toEqual([{ target: 'zip', arch: ['universal'] }]);
  });

  it('is not named so that a Mac’s updater would pass it over', () => {
    // electron-updater skips a file with "arm64" in its name on Intel Macs.
    expect(config.mac['artifactName']).toBe('LegionPDF-${version}-Mac.${ext}');
  });
});
