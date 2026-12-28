// Reads what a Mac program says about itself, on any machine: which processors it runs on, which
// libraries it loads and from where, the oldest macOS it accepts, and its code signature's flags,
// team and entitlements. The Mac build is put together on Linux, where otool, lipo and codesign do
// not exist, so the build's gates (tesseract-bundle.mjs, check-app.mjs) read the bytes themselves.
//
//   node scripts/mac/macho.mjs <file>...     one JSON line per file
import { closeSync, openSync, readFileSync, readSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { readSignature } from './code-signature.mjs';

const FAT = 0xcafebabe;
const FAT_64 = 0xcafebabf;
const THIN_64 = 0xfeedfacf;
const CPU = new Map([
  [0x01000007, 'x86_64'],
  [0x0100000c, 'arm64'],
]);
const FILE_TYPE = new Map([
  [2, 'program'],
  [6, 'library'],
  [8, 'bundle'],
]);

const version = (packed) => `${packed >>> 16}.${(packed >>> 8) & 0xff}`;

function commandString(bytes, at) {
  const start = at + bytes.readUInt32LE(at + 8);
  const limit = at + bytes.readUInt32LE(at + 4);
  const end = bytes.indexOf(0, start);
  return bytes.toString('utf8', start, end < 0 ? limit : Math.min(end, limit));
}

const addLoad = (slice, bytes, at) => slice.loads.push(commandString(bytes, at));

/**
 * What to keep from each load command that matters, by its number with LC_REQ_DYLD's high bit
 * removed. A new one is a row.
 */
const COMMANDS = new Map([
  [0x0c, addLoad], // LC_LOAD_DYLIB
  [0x18, addLoad], // LC_LOAD_WEAK_DYLIB
  [0x1f, addLoad], // LC_REEXPORT_DYLIB
  [0x20, addLoad], // LC_LAZY_LOAD_DYLIB
  [0x23, addLoad], // LC_LOAD_UPWARD_DYLIB
  [0x0d, (slice, bytes, at) => (slice.id = commandString(bytes, at))], // LC_ID_DYLIB
  [0x1c, (slice, bytes, at) => slice.rpaths.push(commandString(bytes, at))], // LC_RPATH
  // LC_VERSION_MIN_MACOSX and its successor LC_BUILD_VERSION
  [0x24, (slice, bytes, at) => (slice.minimumMacos = version(bytes.readUInt32LE(at + 8)))],
  [0x32, (slice, bytes, at) => (slice.minimumMacos = version(bytes.readUInt32LE(at + 12)))],
  [
    0x1d, // LC_CODE_SIGNATURE
    (slice, bytes, at, start) => {
      const from = start + bytes.readUInt32LE(at + 8);
      slice.signature = readSignature(bytes.subarray(from, from + bytes.readUInt32LE(at + 12)));
    },
  ],
]);

function readSlice(bytes, start) {
  if (bytes.readUInt32LE(start) !== THIN_64) throw new Error('not a 64-bit Mac program');
  const slice = {
    arch: CPU.get(bytes.readUInt32LE(start + 4)) ?? 'other',
    type: FILE_TYPE.get(bytes.readUInt32LE(start + 12)) ?? 'other',
    id: null,
    loads: [],
    rpaths: [],
    minimumMacos: null,
    signature: null,
  };
  let at = start + 32;
  for (let left = bytes.readUInt32LE(start + 16); left > 0; left -= 1) {
    const size = bytes.readUInt32LE(at + 4);
    if (size < 8) throw new Error('a damaged Mac program (an empty load command)');
    COMMANDS.get(bytes.readUInt32LE(at) & 0x7fffffff)?.(slice, bytes, at, start);
    at += size;
  }
  return slice;
}

/** True when these first bytes are a Mac program's. A Java class file shares FAT's mark. */
export function looksLikeMachO(head) {
  if (head.length < 8) return false;
  if (head.readUInt32LE(0) === THIN_64) return true;
  const fat = head.readUInt32BE(0);
  return (fat === FAT || fat === FAT_64) && head.readUInt32BE(4) < 20;
}

export function isMachOFile(path) {
  const head = Buffer.alloc(8);
  const file = openSync(path, 'r');
  try {
    return readSync(file, head, 0, 8, 0) === 8 && looksLikeMachO(head);
  } finally {
    closeSync(file);
  }
}

/** One entry per processor the file holds code for. Throws when the file is not a Mac program. */
export function readMachO(bytes) {
  if (!looksLikeMachO(bytes)) throw new Error('not a Mac program');
  if (bytes.readUInt32LE(0) === THIN_64) return [readSlice(bytes, 0)];
  const wide = bytes.readUInt32BE(0) === FAT_64;
  return Array.from({ length: bytes.readUInt32BE(4) }, (_, index) => {
    const entry = 8 + index * (wide ? 32 : 20);
    const offset = wide ? Number(bytes.readBigUInt64BE(entry + 8)) : bytes.readUInt32BE(entry + 8);
    return readSlice(bytes, offset);
  });
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const path of process.argv.slice(2)) {
    process.stdout.write(`${JSON.stringify({ path, slices: readMachO(readFileSync(path)) })}\n`);
  }
}
