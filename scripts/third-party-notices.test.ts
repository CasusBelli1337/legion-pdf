import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { macBundled } from './notices/mac-components.mjs';
import {
  PLATFORMS,
  readmeLicence,
  renderNotices,
  sameProject,
  shippedPackages,
} from './third-party-notices.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

describe('which npm packages the notices cover', () => {
  const lock = {
    packages: {
      '': { name: 'legion-librarius' },
      'node_modules/pdf-lib': { version: '1.17.1', license: 'MIT' },
      'node_modules/vitest': { version: '4.1.10', license: 'MIT', dev: true },
      'node_modules/@napi-rs/canvas-win32-x64-msvc': {
        version: '1.0.5',
        license: 'MIT',
        os: ['win32'],
        cpu: ['x64'],
      },
      'node_modules/@napi-rs/canvas-linux-x64-gnu': {
        version: '1.0.5',
        license: 'MIT',
        os: ['linux'],
        cpu: ['x64'],
      },
      'node_modules/@napi-rs/canvas-win32-arm64-msvc': {
        version: '1.0.5',
        os: ['win32'],
        cpu: ['arm64'],
      },
      'node_modules/docx/node_modules/@types/node': { version: '25.9.6', license: 'MIT' },
    },
  };

  it('keeps what ships to Windows x64 and drops dev tools and other platforms', () => {
    expect(shippedPackages(lock).map((pkg) => `${pkg.name}@${pkg.version}`)).toEqual([
      '@napi-rs/canvas-win32-x64-msvc@1.0.5',
      '@types/node@25.9.6',
      'pdf-lib@1.17.1',
    ]);
  });

  it("borrows a platform build's licence from its project's main package", () => {
    expect(sameProject('@napi-rs/canvas-win32-x64-msvc')).toBe('@napi-rs/canvas');
    expect(sameProject('pdf-lib')).toBe('pdf-lib');
  });
});

describe("a README's licence section", () => {
  it('is taken up to the next heading', () => {
    const readme =
      '# x\n\nUse it.\n\n## License\n\nMIT\n\nCopyright 2014 Someone\n\n## Thanks\nbye';
    expect(readmeLicence(readme)).toBe('## License\n\nMIT\n\nCopyright 2014 Someone');
  });

  it('is null when there is none', () => {
    expect(readmeLicence('# x\n\nNothing here.')).toBeNull();
  });
});

// #seam:third-party-notices: a dependency added or bumped without regenerating the notices
// fails here. Fix: node scripts/third-party-notices.mjs, then commit THIRD-PARTY-NOTICES.txt.
describe('THIRD-PARTY-NOTICES.txt', () => {
  it('matches package-lock.json and scripts/notices/ exactly', () => {
    const fresh = renderNotices({
      root: ROOT,
      lock: JSON.parse(read('package-lock.json')),
      bundled: JSON.parse(read('scripts/notices/bundled.json')),
      electronVersion: JSON.parse(read('node_modules/electron/package.json')).version,
    });
    expect(fresh === read('THIRD-PARTY-NOTICES.txt')).toBe(true);
  });

  it('names the source of Legion PDF itself (AGPL) and the big bundled pieces', () => {
    const notices = read('THIRD-PARTY-NOTICES.txt');
    expect(notices).toContain('https://github.com/CasusBelli1337/legion-pdf');
    for (const name of ['Tesseract OCR', 'Electron', 'pdfjs-dist', 'pdf-lib', 'lucide-react']) {
      expect(notices).toContain(name);
    }
  });
});

describe('THIRD-PARTY-NOTICES-MAC.txt', () => {
  it('matches the Mac app’s own Tesseract and packages exactly', () => {
    const fresh = renderNotices({
      root: ROOT,
      platform: PLATFORMS.mac,
      lock: JSON.parse(read('package-lock.json')),
      bundled: macBundled(JSON.parse(read('scripts/notices/bundled.json'))),
      electronVersion: JSON.parse(read('node_modules/electron/package.json')).version,
    });
    expect(fresh === read('THIRD-PARTY-NOTICES-MAC.txt')).toBe(true);
    expect(fresh).toContain('@napi-rs/canvas-darwin-arm64');
    expect(fresh).not.toMatch(/win32|\.dll|UB Mannheim/);
  });
});
