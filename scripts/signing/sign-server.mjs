#!/usr/bin/env node
// The signing service a Windows build reaches while it runs (scripts/build-win-vm.sh starts it).
//
// The installer is built on the Windows VM, but the signing identity's secret stays on THIS
// machine, never on the VM's disk. So electron-builder's sign hook on the VM
// (builder-sign-hook.mjs) sends each program and library here through the build's SSH tunnel;
// this signs it with sign-windows.mjs (jsign + osslsigncode, settings file and all) and sends the
// signed, proven bytes back. Signing inside electron-builder's own hook is what keeps latest.yml
// and the .blockmap true: electron-builder hashes the installer AFTER the hook has signed it.
// Third-party files (x-legion-cache: third-party) are signed once and then served from
// sign-cache.mjs, proven again each time.
//
// Listens on 127.0.0.1 only, for one build, and answers only a request carrying the one-time
// token the build was given (LEGION_SIGN_TOKEN). One file at a time.
//   node scripts/signing/sign-server.mjs <port> <log>

import { timingSafeEqual } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { signAndProve } from './sign-windows.mjs';
import { safeProgramName } from './builder-sign-hook.mjs';
import { cacheDir, dropCached, readCached, writeCached } from './sign-cache.mjs';

const say = (line) => process.stdout.write(`${line}\n`);
const LIMIT_BYTES = 1024 * 1024 * 1024;
const CACHE = cacheDir(process.env, homedir());

function authorized(request, token) {
  const given = Buffer.from(String(request.headers.authorization ?? ''));
  const expected = Buffer.from(`Bearer ${token}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > LIMIT_BYTES) request.destroy(new Error('file too large'));
      else chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', reject);
  });
}

/** Signs (or, verifyOnly, proves) one file in a private scratch folder. */
function runOne(name, bytes, log, verifyOnly) {
  const folder = mkdtempSync(join(tmpdir(), 'legion-sign-'));
  try {
    // jsign recognises a Windows library by its extension; a Node addon is one under another name.
    const file = join(folder, name.replace(/\.node$/i, '.node.dll'));
    writeFileSync(file, bytes);
    const result = signAndProve({ verifyOnly, log, files: [file] });
    for (const line of result.lines) say(line);
    if (!result.ok || result.signed !== true)
      return { error: result.lines.join(' ') || 'not signed' };
    return { signed: readFileSync(file) };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** A third-party file signed by an earlier build, proven again; null when it must be re-signed. */
function fromCache(name, bytes, log) {
  const cached = readCached(CACHE, bytes);
  if (cached === null) return null;
  const proven = runOne(name, cached, log, true);
  if (proven.error === undefined) {
    say(`from the signing cache: ${name}`);
    return proven;
  }
  say(`cached copy of ${name} no longer proves out; signing it again`);
  dropCached(CACHE, bytes);
  return null;
}

function signOne(name, bytes, log, cacheable) {
  const hit = cacheable ? fromCache(name, bytes, log) : null;
  if (hit !== null) return hit;
  const outcome = runOne(name, bytes, log, false);
  if (cacheable && outcome.signed !== undefined) writeCached(CACHE, bytes, outcome.signed);
  return outcome;
}

function reply(response, status, body) {
  response.writeHead(status, {
    'Content-Type': status === 200 ? 'application/octet-stream' : 'text/plain',
  });
  response.end(body);
}

export function startSignServer({ port, log, token }) {
  let queue = Promise.resolve();
  const server = createServer((request, response) => {
    if (request.method !== 'POST' || request.url !== '/sign')
      return reply(response, 404, 'not here');
    if (!authorized(request, token)) return reply(response, 403, 'wrong or missing token');
    const name = safeProgramName(String(request.headers['x-file-name'] ?? ''));
    if (name === null)
      return reply(response, 400, 'x-file-name must be a plain .exe/.dll/.node name');
    const cacheable = request.headers['x-legion-cache'] === 'third-party';
    queue = queue
      .then(async () => {
        const bytes = await readBody(request);
        if (bytes.length === 0) return reply(response, 400, `${name} arrived empty`);
        say(`signing ${name} (${bytes.length} bytes)`);
        const outcome = signOne(name, bytes, log, cacheable);
        if (outcome.error !== undefined) return reply(response, 500, outcome.error);
        reply(response, 200, outcome.signed);
      })
      .catch((error) => reply(response, 500, String(error)));
  });
  server.listen(port, '127.0.0.1', () =>
    say(`signing service on 127.0.0.1:${port}, pid ${process.pid}, cache ${CACHE}`)
  );
  return server;
}

const [port, log] = process.argv.slice(2);
const token = process.env.LEGION_SIGN_TOKEN ?? '';
if (port !== undefined && log !== undefined) {
  if (token.length < 32) {
    say('LEGION_SIGN_TOKEN must hold a one-time token of at least 32 characters');
    process.exit(1);
  }
  startSignServer({ port: Number(port), log, token });
}
