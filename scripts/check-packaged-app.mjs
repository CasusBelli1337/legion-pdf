#!/usr/bin/env node
// What kind of build an installer carries, read back from the app it unpacks to (build-win-vm.sh,
// release-github.sh): its version, whether it is a TEST build (#seam:test-build-mark, the only
// kind that honours the debugging switches, electron/services/launch-hardening.ts) and the Electron
// fuses actually written into Legion PDF.exe. Fails when a fuse electron-builder.yml switches off
// is on in the program.
//
//   node scripts/check-packaged-app.mjs <unpacked app folder>
//   prints:  version<TAB>0.9.0 / kind<TAB>release|test / fuses<TAB>RunAsNode=off, ...
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);

/** Must be off in every build: each lets a command line or the environment run other code. */
export const FUSES_OFF = [
  'RunAsNode',
  'EnableNodeOptionsEnvironmentVariable',
  'EnableNodeCliInspectArguments',
];

export function kindOf(packageJson) {
  return packageJson.legionPdfBuild === 'test' ? 'test' : 'release';
}

/** wire: @electron/fuses' getCurrentFuseWire result; names: its FuseV1Options enum. */
export function judgeFuses(wire, names, states) {
  const read = FUSES_OFF.map((name) => {
    const state = wire[names[name]];
    return { name, off: state === states.DISABLE, state };
  });
  const wrong = read.filter((fuse) => !fuse.off).map((fuse) => `${fuse.name} is ${fuse.state}`);
  return { line: read.map((f) => `${f.name}=${f.off ? 'off' : 'ON'}`).join(', '), wrong };
}

async function main(appDir) {
  const asar = require('@electron/asar');
  const fuses = require('@electron/fuses');
  // FuseState lives in the package's constants, which its index does not re-export.
  const { FuseState } = require('@electron/fuses/dist/constants');
  const pkg = JSON.parse(asar.extractFile(join(appDir, 'resources', 'app.asar'), 'package.json'));
  const wire = await fuses.getCurrentFuseWire(join(appDir, 'Legion PDF.exe'));
  const { line, wrong } = judgeFuses(wire, fuses.FuseV1Options, FuseState);
  process.stdout.write(`version\t${pkg.version}\nkind\t${kindOf(pkg)}\nfuses\t${line}\n`);
  if (wrong.length > 0) {
    process.stderr.write(`Legion PDF.exe has fuses on that must be off: ${wrong.join('; ')}\n`);
    return 1;
  }
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const appDir = process.argv[2];
  if (!appDir) {
    process.stderr.write('usage: node scripts/check-packaged-app.mjs <unpacked app folder>\n');
    process.exit(2);
  }
  main(appDir).then(
    (code) => process.exit(code),
    (error) => {
      process.stderr.write(
        `could not read the app: ${error instanceof Error ? error.message : error}\n`
      );
      process.exit(1);
    }
  );
}
