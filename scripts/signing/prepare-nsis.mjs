#!/usr/bin/env node
// Signed copies of the NSIS pieces that end up inside the installer, for a signed build only
// (scripts/build-win-vm.ps1 runs it on the build VM before electron-builder).
//
// electron-builder never offers NSIS's plugin libraries to the sign hook: makensis packs them
// into the installer and the uninstaller, and Windows loads them from a temp folder while either
// runs (nsDialogs, nsExec, System, nsis7z, StdUtils, UAC, WinShell, ...). Unsigned, they are the
// part of an install that Smart App Control can still refuse. So this copies electron-builder's
// own NSIS bundle and resource bundle (the versions electron-builder.yml resolves to, downloaded
// by electron-builder if missing) into a folder of the build, signs every plugin library and
// elevate.exe there through the same hook path as everything else (third-party, so signed once
// and then served from the signing cache), and prints the two folders. The build points
// electron-builder at them with ELECTRON_BUILDER_NSIS_DIR and ELECTRON_BUILDER_NSIS_RESOURCES_DIR.
//
//   node scripts/signing/prepare-nsis.mjs <empty folder>   (LEGION_SIGN_URL / _TOKEN set)

import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { signBundled, signingServiceFrom } from './builder-sign-hook.mjs';

const require = createRequire(import.meta.url);
const say = (line) => process.stdout.write(`${line}\n`);

/**
 * The files to sign inside the copied bundles: every Unicode plugin (the installer is Unicode,
 * electron-builder's default) and elevate.exe.
 */
export function signTargets(nsisDir, resourcesDir, list = readdirSync, exists = existsSync) {
  const dlls = (dir) =>
    exists(dir)
      ? list(dir)
          .filter((name) => /\.dll$/i.test(String(name)))
          .map((name) => join(dir, String(name)))
      : [];
  return [
    ...dlls(join(nsisDir, 'Plugins', 'x86-unicode')),
    ...dlls(join(resourcesDir, 'plugins', 'x86-unicode')),
    join(nsisDir, 'elevate.exe'),
  ];
}

async function stockBundles() {
  const toolsets = require(
    join(dirname(require.resolve('app-builder-lib/package.json')), 'out/toolsets/windows.js')
  );
  // No `toolsets` in electron-builder.yml: the legacy NSIS 3.0.4.1 bundle, makensis in Bin/.
  const makensis = await toolsets.getMakeNsisPath(undefined, undefined);
  const plugins = await toolsets.getNsisPluginsPath(undefined, undefined);
  return { nsis: resolve(dirname(makensis.path), '..'), resources: resolve(plugins, '..') };
}

async function main([dest]) {
  const service = signingServiceFrom(process.env);
  if (dest === undefined || service === null) {
    say('usage: node scripts/signing/prepare-nsis.mjs <folder>  (with LEGION_SIGN_URL/_TOKEN)');
    return 1;
  }
  const stock = await stockBundles();
  const nsis = join(dest, 'nsis');
  const resources = join(dest, 'nsis-resources');
  mkdirSync(dest, { recursive: true });
  cpSync(stock.nsis, nsis, { recursive: true });
  cpSync(stock.resources, resources, { recursive: true });
  const targets = signTargets(nsis, resources);
  if (targets.length < 10) throw new Error(`only ${targets.length} NSIS files found in ${dest}`);
  const counts = { signed: 0, kept: 0 };
  for (const file of targets) counts[await signBundled(file, service)] += 1;
  say(`NSIS pieces: ${counts.signed} signed, ${counts.kept} kept with their maker's signature`);
  say(`NSIS_DIR\t${nsis}`);
  say(`NSIS_RESOURCES_DIR\t${resources}`);
  return 0;
}

if (process.argv[1]?.endsWith('prepare-nsis.mjs')) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      say(`preparing signed NSIS pieces failed: ${error instanceof Error ? error.message : error}`);
      process.exit(1);
    }
  );
}
