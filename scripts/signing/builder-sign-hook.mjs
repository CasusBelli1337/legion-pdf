// electron-builder's `win.signtoolOptions.sign` hook (electron-builder.yml). electron-builder
// calls it for every program and library it would sign (`win.signExts` adds .dll and .node), at
// the moment it would sign it:
//
//   1. everything the app folder carries: `Legion PDF.exe` right after its icon and version are
//      stamped, Electron's libraries, the bundled Tesseract, the canvas addon, before any of it
//      is packed into the installer;
//   2. elevate.exe and the uninstaller, while NSIS builds the installer (so the uninstaller an
//      install writes is the signed one);
//   3. the installer itself, last - and only THEN does electron-builder hash it into
//      latest.yml and the .blockmap, so the update metadata describes the signed file.
//
// Our own three are always signed. Anything else we bundle is first shown to Windows
// (Get-AuthenticodeSignature): a file whose maker's signature Windows accepts is left exactly as
// shipped (Microsoft's d3dcompiler_47.dll, dxil.dll); one that is unsigned, or whose signature
// Windows rejects (Tesseract's, made after its certificate had expired), is signed by us. Each
// file goes to the signing service on the machine that holds the signing identity
// (sign-server.mjs, through the build's SSH tunnel), which keeps a copy of every third-party file
// it signed so the next build does not pay for it again. Any failure throws, and
// electron-builder stops naming the file. With no signing service (LEGION_SIGN_URL /
// LEGION_SIGN_TOKEN unset) nothing is signed and each file gets a plain "not signed" line.

import { spawnSync } from 'node:child_process';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { unsignedLine } from './signing-config.mjs';

const say = (line) => process.stdout.write(`  • ${line}\n`);

/** Works on a Windows path on any host: electron-builder hands over C:\...\win-unpacked\x.exe. */
export function fileName(path) {
  return path.split(/[\\/]/).pop() ?? path;
}

/** A plain program or library file name, or null: what the signing service accepts as a name. */
export function safeProgramName(name) {
  return /^[A-Za-z0-9 ._()+-]+\.(exe|dll|node)$/i.test(name) && !name.includes('..') ? name : null;
}

/**
 * Whose file this is. Ours are always signed; `bundled` is signed only when Windows does not
 * already accept its maker's signature.
 * @param {string} path @param {string} productName e.g. "Legion PDF"
 * @returns {'app' | 'uninstaller' | 'installer' | 'bundled'}
 */
export function roleOf(path, productName) {
  const name = fileName(path);
  if (name === `${productName}.exe`) return 'app';
  if (name.endsWith('__uninstaller.exe')) return 'uninstaller';
  if (/-Setup\.exe$/i.test(name)) return 'installer';
  return 'bundled';
}

/** @param {Record<string, string | undefined>} env */
export function signingServiceFrom(env) {
  const url = env.LEGION_SIGN_URL?.trim();
  const token = env.LEGION_SIGN_TOKEN?.trim();
  return url && token ? { url: url.replace(/\/+$/, ''), token } : null;
}

/**
 * What Windows itself says about a file's signature: `Valid`, `NotSigned`, `UnknownError`, ...
 * and the signer's common name. Windows only; the path travels in the environment, never quoted
 * into a command line.
 * @param {string} path
 * @returns {{ status: string, signer: string }}
 */
export function windowsSignature(path) {
  if (process.platform !== 'win32') {
    throw new Error(`cannot ask Windows about ${fileName(path)} on ${process.platform}`);
  }
  const script =
    '$s = Get-AuthenticodeSignature -LiteralPath $env:LEGION_CHECK_FILE; ' +
    '$n = if ($s.SignerCertificate) { $s.SignerCertificate.GetNameInfo(0, $false) } else { "" }; ' +
    '[Console]::Out.Write("$($s.Status)`t$n")';
  const result = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    {
      env: { ...process.env, LEGION_CHECK_FILE: path },
      encoding: 'utf8',
    }
  );
  const [status, signer = ''] = String(result.stdout ?? '').split('\t');
  if (result.status !== 0 || !status) {
    throw new Error(`Windows could not read the signature of ${fileName(path)}: ${result.stderr}`);
  }
  return { status: status.trim(), signer: signer.trim() };
}

async function signRemotely(service, path, name, { request, cacheable }) {
  const response = await request(`${service.url}/sign`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${service.token}`,
      'x-file-name': name,
      'x-legion-cache': cacheable ? 'third-party' : 'no',
      'content-type': 'application/octet-stream',
    },
    body: await readFile(path),
  });
  if (!response.ok) throw new Error(`${name} was not signed: ${await response.text()}`);
  const signed = Buffer.from(await response.arrayBuffer());
  if (signed.length === 0) throw new Error(`${name} came back empty from the signing service`);
  // Whole file or nothing: a half-written program must never be packed or hashed.
  await writeFile(`${path}.signed`, signed);
  await rename(`${path}.signed`, path);
  say(`signed and checked: ${name} (${signed.length} bytes)`);
}

/**
 * A third-party program or library we ship. Left alone when Windows accepts its maker's
 * signature; otherwise signed by us.
 * @param {string} path
 * @param {{ url: string, token: string }} service
 * @param {{ request?: typeof fetch, inspect?: typeof windowsSignature }} [inject] tests only
 */
export async function signBundled(path, service, inject = {}) {
  const name = fileName(path);
  const found = (inject.inspect ?? windowsSignature)(path);
  if (found.status === 'Valid') {
    say(`left with its maker's valid signature: ${name} (${found.signer})`);
    return 'kept';
  }
  await signRemotely(service, path, name, { request: inject.request ?? fetch, cacheable: true });
  return 'signed';
}

/**
 * The hook. `configuration.path` is the file, `configuration.name` the product name.
 * @param {{ path: string, name: string }} configuration
 * @param {unknown} _packager
 * @param {{ env?: Record<string, string | undefined>, request?: typeof fetch,
 *   inspect?: typeof windowsSignature }} [inject] tests only
 */
export default async function sign(configuration, _packager, inject = {}) {
  const name = fileName(configuration.path);
  const service = signingServiceFrom(inject.env ?? process.env);
  if (service === null) {
    say(unsignedLine('this build has no signing service', [name]));
    return;
  }
  if (safeProgramName(name) === null) throw new Error(`${name}: not a file name the build signs`);
  if (roleOf(configuration.path, configuration.name) === 'bundled') {
    await signBundled(configuration.path, service, inject);
    return;
  }
  await signRemotely(service, configuration.path, name, {
    request: inject.request ?? fetch,
    cacheable: false,
  });
}
