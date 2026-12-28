#!/usr/bin/env node
// A local update feed for proving the installed app's self-update on the Windows VM without
// publishing anything (docs/references/updates.md, "Proving an update on Windows"). Serves the
// files of ONE folder (latest.yml, the installer, block maps), answers single byte ranges the way
// GitHub's download server does (electron-updater's differential download asks for ranges), and
// logs every request, so the proof shows exactly what the app asked for.
// Listens on 127.0.0.1 only; `ssh -N -R <port>:127.0.0.1:<port> word-vm` lends the port to the VM.
//
//   node scripts/win-qa/feed-server.mjs <folder> <port> <log>

import { appendFileSync, createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename, join } from 'node:path';

/** `bytes=a-b` (or `a-`) within a file of `size` bytes, or null when absent or unusable. */
export function byteRange(header, size) {
  const match = /^bytes=(\d+)-(\d*)$/.exec(header ?? '');
  if (match === null) return null;
  const start = Number(match[1]);
  const end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);
  return start <= end ? { start, end } : null;
}

function serve(folder, log) {
  return (request, response) => {
    const name = basename(decodeURIComponent(new URL(request.url ?? '/', 'http://x').pathname));
    const file = join(folder, name);
    const note = (status, bytes) =>
      appendFileSync(
        log,
        `${new Date().toISOString()} ${request.method} /${name} range=${request.headers.range ?? '-'} -> ${status} ${bytes} bytes\n`
      );
    if (name === '' || !existsSync(file) || !statSync(file).isFile()) {
      note(404, 0);
      response.writeHead(404).end('not here');
      return;
    }
    const size = statSync(file).size;
    const range = byteRange(request.headers.range, size);
    const { start, end } = range ?? { start: 0, end: size - 1 };
    const headers = { 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes' };
    if (range !== null) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    response.writeHead(range === null ? 200 : 206, headers);
    note(range === null ? 200 : 206, end - start + 1);
    if (request.method === 'HEAD') response.end();
    else createReadStream(file, { start, end }).pipe(response);
  };
}

const [folder, port, log] = process.argv.slice(2);
if (folder !== undefined && port !== undefined && log !== undefined) {
  createServer(serve(folder, log)).listen(Number(port), '127.0.0.1', () =>
    process.stdout.write(`feed ${folder} on 127.0.0.1:${port}, pid ${process.pid}, log ${log}\n`)
  );
}
