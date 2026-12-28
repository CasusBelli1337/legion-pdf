#!/usr/bin/env node
// Writes THIRD-PARTY-NOTICES.txt: everything the Windows installer carries that Legion PDF did not
// write, with the licence each comes under and the licence texts. electron-builder.yml puts the
// file in the install folder, beside LICENSE.txt (Legion PDF's own AGPL) and Electron's
// LICENSE.electron.txt / LICENSES.chromium.html. With --mac, the same for the Mac app, which
// carries another Tesseract and other libraries: THIRD-PARTY-NOTICES-MAC.txt.
//
//   Part 1  programs bundled with the app (scripts/notices/bundled.json; for the Mac
//           scripts/notices/mac-components.mjs)
//   Part 2  every npm package that ships, read from package-lock.json (production, that platform),
//           each with its own licence file(s) verbatim from node_modules
//   Part 3  the licence texts Part 1 refers to (scripts/notices/texts/)
//
//   node scripts/third-party-notices.mjs [--mac]         write the file
//   node scripts/third-party-notices.mjs --check         exit 1 when the file is out of date
//   node scripts/third-party-notices.mjs --refresh-texts copy Part 1/3 texts from /usr/share (Debian/Ubuntu)
//
// Fails loudly when node_modules does not match package-lock.json: notices for versions that do
// not ship are worse than none.

import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { macBundled } from './notices/mac-components.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const TEXTS = join(ROOT, 'scripts/notices/texts');
const RULE = '='.repeat(78);
const THIN = '-'.repeat(78);

/** Part 3: SPDX id → file in scripts/notices/texts (copied from /usr/share/common-licenses). */
export const COMMON_LICENCES = Object.freeze({
  'Apache-2.0': 'Apache-2.0',
  'GPL-2.0': 'GPL-2',
  'GPL-3.0': 'GPL-3',
  'LGPL-2.1': 'LGPL-2.1',
  'MPL-1.1': 'MPL-1.1',
  'MPL-2.0': 'MPL-2.0',
  'CC0-1.0': 'CC0-1.0',
  MIT: 'MIT',
});

/** What differs between the two files. */
export const PLATFORMS = Object.freeze({
  windows: {
    out: 'THIRD-PARTY-NOTICES.txt',
    os: 'win32',
    cpus: ['x64'],
    label: 'Windows',
    bundle: 'the Windows installer',
    heading: 'THE INSTALLER',
    records: [
      "In Part 1 the statements for the Tesseract libraries are the Debian project's records",
      'for the same upstream projects. Where they point to /usr/share/common-licenses/<NAME>,',
      'that licence text is printed in Part 3.',
    ],
  },
  mac: {
    out: 'THIRD-PARTY-NOTICES-MAC.txt',
    os: 'darwin',
    cpus: ['x64', 'arm64'],
    label: 'Mac',
    bundle: 'the Mac app',
    heading: 'THE APP',
    records: [
      'In Part 1 the statements for the Tesseract libraries are the licence files each',
      "library's own package carries.",
    ],
  },
});

/** The npm packages an install carries: production ones, for that platform. */
export function shippedPackages(lock, platform = PLATFORMS.windows) {
  const fits = (list, values) => !Array.isArray(list) || values.some((v) => list.includes(v));
  return Object.entries(lock.packages ?? {})
    .filter(([path, entry]) => path !== '' && entry.dev !== true)
    .filter(([, entry]) => fits(entry.os, [platform.os]) && fits(entry.cpu, platform.cpus))
    .map(([path, entry]) => ({
      path,
      name: entry.name ?? path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length),
      version: entry.version,
      licence: entry.license ?? 'see its licence file',
    }))
    .sort((a, b) => `${a.name}@${a.version}`.localeCompare(`${b.name}@${b.version}`));
}

/** A package's licence files: LICENSE*, LICENCE*, COPYING*, NOTICE*, two folders deep. */
export function licenceFiles(dir, depth = 0) {
  if (!existsSync(dir)) return [];
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile() && /^(licen[cs]e|copying|notice)/i.test(entry.name)) {
      found.push(join(dir, entry.name));
    } else if (entry.isDirectory() && depth < 1 && entry.name !== 'node_modules') {
      found.push(...licenceFiles(join(dir, entry.name), depth + 1));
    }
  }
  return found.sort();
}

/** A platform build (@napi-rs/canvas-win32-x64-msvc) is not installed on Linux: its project's main package is. */
export function sameProject(name) {
  return name.replace(/-(win32|darwin|linux|android|freebsd)(-[a-z0-9-]+)?$/, '');
}

function packageTexts(root, pkg) {
  const dir = join(root, pkg.path);
  if (existsSync(join(dir, 'package.json'))) {
    const installed = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version;
    if (installed !== pkg.version) {
      throw new Error(
        `node_modules has ${pkg.name} ${installed}, package-lock.json says ${pkg.version}: run npm ci`
      );
    }
    return { files: licenceFiles(dir), borrowed: null };
  }
  const main = sameProject(pkg.name);
  return { files: licenceFiles(join(root, 'node_modules', main)), borrowed: main };
}

/** The "License" section of a README (to the next heading), for packages with no licence file. */
export function readmeLicence(readme) {
  const lines = readme.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((line) => /^#+\s*licen[cs]e\b/i.test(line));
  if (start < 0) return null;
  const end = lines.findIndex((line, at) => at > start && /^#+\s/.test(line));
  const section = lines
    .slice(start, end < 0 ? undefined : end)
    .join('\n')
    .trim();
  return section.split('\n').length > 2 ? section : null;
}

function packageSection(root, pkg, notes, label) {
  const { files, borrowed } = packageTexts(root, pkg);
  const lines = [THIN, `${pkg.name} ${pkg.version} - ${pkg.licence}`];
  if (files.length === 0) {
    const readme = join(root, pkg.path, 'README.md');
    const section = existsSync(readme) ? readmeLicence(readFileSync(readme, 'utf8')) : null;
    if (section !== null) return [...lines, '', '[from its README]', section].join('\n');
    // A package that ships no licence text at all is written down by hand in bundled.json.
    if (notes[pkg.name] === undefined) {
      throw new Error(
        `no licence file found for ${pkg.name} ${pkg.version}: add it to packagesWithoutLicenceFile in scripts/notices/bundled.json`
      );
    }
    return [...lines, '', notes[pkg.name]].join('\n');
  }
  if (borrowed !== null) lines.push(`(${label} build of ${borrowed}; its licence file follows)`);
  for (const file of files) {
    const label = file.slice(file.indexOf('node_modules/') + 'node_modules/'.length);
    lines.push('', `[${label}]`, readFileSync(file, 'utf8').replace(/\r\n/g, '\n').trimEnd());
  }
  return lines.join('\n');
}

/** A one-word statement names a file in scripts/notices/texts; a sentence is printed as is. */
function statementText(statement) {
  const file = join(TEXTS, `${statement}.txt`);
  if (existsSync(file)) return readFileSync(file, 'utf8').trimEnd();
  if (!/\s/.test(statement)) throw new Error(`scripts/notices/texts/${statement}.txt is missing`);
  return statement;
}

function bundledSection(component, electronVersion) {
  const version = component.version === 'from node_modules/electron' ? electronVersion : null;
  return [
    THIN,
    `${component.name}${version ? ` ${version}` : ''}`,
    `Licence: ${component.licence}`,
    `Files:   ${component.files}`,
    `Source:  ${component.source}`,
    '',
    statementText(component.statement),
  ].join('\n');
}

/** The whole file, from the facts given. Pure apart from reading licence files. */
export function renderNotices({
  root,
  lock,
  bundled,
  electronVersion,
  platform = PLATFORMS.windows,
}) {
  const packages = shippedPackages(lock, platform);
  const header = [
    'Legion PDF - third-party notices',
    RULE,
    'Legion PDF is free software under the GNU Affero General Public License, version 3',
    '(LICENSE.txt in this folder). Its complete source code is at',
    'https://github.com/CasusBelli1337/legion-pdf',
    '',
    'Legion PDF includes the third-party software listed below, each used under the licence',
    'named. Generated by scripts/third-party-notices.mjs from package-lock.json and',
    'scripts/notices/; do not edit by hand.',
    '',
    `Part 1: ${bundled.components.length} programs and libraries bundled with ${platform.bundle}`,
    `Part 2: ${packages.length} JavaScript packages`,
    `Part 3: licence texts (${Object.keys(COMMON_LICENCES).join(', ')})`,
    '',
    ...platform.records,
  ];
  const part3 = Object.entries(COMMON_LICENCES).map(
    ([id, file]) =>
      `${THIN}\n${id}\n\n${readFileSync(join(TEXTS, `${file}.txt`), 'utf8').trimEnd()}`
  );
  return `${[
    ...header,
    '',
    RULE,
    `PART 1 - PROGRAMS AND LIBRARIES BUNDLED WITH ${platform.heading}`,
    ...bundled.components.map((component) => bundledSection(component, electronVersion)),
    '',
    RULE,
    'PART 2 - JAVASCRIPT PACKAGES',
    ...packages.map((pkg) =>
      packageSection(root, pkg, bundled.packagesWithoutLicenceFile ?? {}, platform.label)
    ),
    '',
    RULE,
    'PART 3 - LICENCE TEXTS',
    ...part3,
  ].join('\n')}\n`;
}

function refreshTexts(bundled) {
  for (const [id, file] of Object.entries(COMMON_LICENCES)) {
    if (id !== 'MIT')
      copyFileSync(`/usr/share/common-licenses/${file}`, join(TEXTS, `${file}.txt`));
  }
  for (const { statement } of bundled.components) {
    const debian = `/usr/share/doc/${statement}/copyright`;
    if (existsSync(debian)) copyFileSync(debian, join(TEXTS, `${statement}.txt`));
  }
}

function main(argv) {
  const windows = JSON.parse(readFileSync(join(ROOT, 'scripts/notices/bundled.json'), 'utf8'));
  const platform = argv.includes('--mac') ? PLATFORMS.mac : PLATFORMS.windows;
  const bundled = platform === PLATFORMS.mac ? macBundled(windows) : windows;
  const out = join(ROOT, platform.out);
  if (argv.includes('--refresh-texts')) refreshTexts(windows);
  const text = renderNotices({
    root: ROOT,
    platform,
    lock: JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8')),
    bundled,
    electronVersion: JSON.parse(
      readFileSync(join(ROOT, 'node_modules/electron/package.json'), 'utf8')
    ).version,
  });
  if (argv.includes('--check')) {
    const current = existsSync(out) ? readFileSync(out, 'utf8') : '';
    process.stdout.write(current === text ? `${platform.out} is up to date\n` : '');
    return current === text ? 0 : 1;
  }
  writeFileSync(out, text);
  process.stdout.write(`wrote ${platform.out} (${text.length} characters)\n`);
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (error) {
    process.stdout.write(
      `third-party notices: ${error instanceof Error ? error.message : error}\n`
    );
    process.exit(1);
  }
}
