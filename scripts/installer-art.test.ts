import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ART,
  LOGO,
  bmpPixel,
  brandColours,
  encodeBmp24,
  fitInto,
  layoutOf,
  readBmpHeader,
} from './installer-art.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const read = (path: string) => readFileSync(join(ROOT, path));
const LOGO_TEXT = read(LOGO).toString('utf8');
const KINDS = Object.keys(ART) as (keyof typeof ART)[];

describe('the bitmap NSIS reads', () => {
  // 3x2: top row red, green, blue; bottom row white, black, grey.
  const rgba = new Uint8Array([
    255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255, 0, 0, 0, 255, 128, 128, 128,
    255,
  ]);
  const bmp = encodeBmp24(3, 2, rgba);

  it('is a 24-bit uncompressed bottom-up BMP with the right sizes in its headers', () => {
    expect(readBmpHeader(bmp)).toEqual({
      magic: 'BM',
      fileSize: 54 + 12 * 2,
      pixelOffset: 54,
      infoSize: 40,
      width: 3,
      height: 2,
      planes: 1,
      bitsPerPixel: 24,
      compression: 0,
    });
    expect(bmp.length).toBe(54 + 12 * 2);
  });

  it('stores the bottom row first, blue-green-red, each row padded to four bytes', () => {
    expect([...bmp.subarray(54, 66)]).toEqual([255, 255, 255, 0, 0, 0, 128, 128, 128, 0, 0, 0]);
    expect([...bmp.subarray(66, 78)]).toEqual([0, 0, 255, 0, 255, 0, 255, 0, 0, 0, 0, 0]);
    expect(bmpPixel(bmp, 2, 0)).toEqual([0, 0, 255]);
    expect(bmpPixel(bmp, 0, 1)).toEqual([255, 255, 255]);
  });

  it('refuses pixels that do not fill the picture, rather than writing a short file', () => {
    expect(() => encodeBmp24(3, 2, new Uint8Array(20))).toThrow(/expected 24 RGBA bytes/);
  });
});

describe('the colours come from the logo file', () => {
  it('reads the paper and the maroon the logo is drawn in', () => {
    const { paper, brand } = brandColours(LOGO_TEXT);
    expect(paper).toEqual([255, 255, 255]);
    const hex = brand.map((channel: number) => channel.toString(16).padStart(2, '0')).join('');
    expect(LOGO_TEXT.toLowerCase()).toContain(`fill="#${hex}"`);
    expect(new Set(brand).size).toBeGreaterThan(1);
  });

  it('fails loudly on a logo it cannot read the colours of', () => {
    expect(() => brandColours('<svg><path fill="none"/></svg>')).toThrow(/could not read/);
  });
});

describe('where the logo goes', () => {
  it('keeps the logo in proportion inside its box', () => {
    const place = fitInto({ x: 0, y: 0, width: 100, height: 100, align: 'center' }, 200, 100);
    expect(place).toEqual({ x: 0, y: 25, width: 100, height: 50 });
  });

  it('puts the header logo against the right edge, where the header strip is empty', () => {
    const { logo } = layoutOf('header');
    const place = fitInto(logo, 600, 330);
    expect(place.x + place.width).toBeCloseTo(logo.x + logo.width, 6);
  });

  it('keeps the sidebar logo clear of the brand band', () => {
    const { logo, band } = layoutOf('sidebar');
    expect(band).not.toBeNull();
    expect(logo.y + logo.height).toBeLessThanOrEqual(band?.y ?? 0);
  });
});

describe('the pictures in build/', () => {
  const colours = brandColours(LOGO_TEXT);

  it.each(KINDS)('%s is the size Modern UI shows, 24-bit, uncompressed', (kind) => {
    const bytes = read(ART[kind].file);
    const header = readBmpHeader(bytes);
    expect(header).toMatchObject({ magic: 'BM', bitsPerPixel: 24, compression: 0, planes: 1 });
    expect([header.width, header.height]).toEqual([ART[kind].width, ART[kind].height]);
    const stride = Math.ceil((header.width * 3) / 4) * 4;
    expect(bytes.length).toBe(54 + stride * header.height);
    expect(bmpPixel(bytes, 0, 0)).toEqual(colours.paper);
  });

  it('the sidebar ends in the logo maroon, and both carry the logo itself', () => {
    const sidebar = read(ART.sidebar.file);
    expect(bmpPixel(sidebar, 0, ART.sidebar.height - 1)).toEqual(colours.brand);
    for (const kind of KINDS) {
      const bytes = read(ART[kind].file);
      const { width, height } = ART[kind];
      const { logo } = layoutOf(kind);
      let ink = 0;
      for (let y = logo.y; y < logo.y + logo.height && y < height; y += 1) {
        for (let x = logo.x; x < logo.x + logo.width && x < width; x += 1) {
          if (bmpPixel(bytes, x, y).some((c: number, i: number) => c !== colours.paper[i]))
            ink += 1;
        }
      }
      expect(ink).toBeGreaterThan(200);
    }
  });
});

describe('the installer is wired to them, and per-user only', () => {
  const config = read('electron-builder.yml').toString('utf8');
  const script = read('build/installer.nsh').toString('utf8');

  it('names both pictures in electron-builder.yml', () => {
    expect(config).toContain(`installerSidebar: ${ART.sidebar.file}`);
    expect(config).toContain(`uninstallerSidebar: ${ART.sidebar.file}`);
    expect(config).toContain(`installerHeader: ${ART.header.file}`);
  });

  it('never offers "all users" and never asks for an administrator', () => {
    expect(config).toMatch(/^ {2}perMachine: false$/m);
    expect(config).toMatch(/^ {2}allowElevation: false$/m);
    expect(script).toMatch(
      /!macro customInstallMode\s+StrCpy \$isForceCurrentInstall "1"\s+!macroend/
    );
  });

  // Without it the folder page comes first and its < Back closes the installer silently.
  it('opens on a welcome page, skipped during a self-update', () => {
    expect(script).toMatch(
      /!macro customWelcomePage\s+!insertmacro skipPageIfUpdated\s+!insertmacro MUI_PAGE_WELCOME\s+!macroend/
    );
    expect(script).toMatch(/!define MUI_WELCOMEPAGE_TITLE "Install Legion PDF"/);
  });

  // MUI_UNPAGE_FINISH falls back to NSIS's own "Click Finish to close Setup" without these.
  it('ends the uninstaller in its own words', () => {
    const uninstaller = script.slice(script.indexOf('!else', script.indexOf('BUILD_UNINSTALLER')));
    expect(uninstaller).toMatch(/!define MUI_FINISHPAGE_TITLE "Legion PDF is removed"/);
    expect(uninstaller).toMatch(/!define MUI_FINISHPAGE_TEXT "Legion PDF is off this computer/);
    expect(script).not.toContain('close Setup');
  });
});
