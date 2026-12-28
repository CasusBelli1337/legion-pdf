// Joins an Intel and an Apple Silicon program into one that runs on both: what Apple's `lipo` does,
// for a build machine that is not a Mac.
import { looksLikeMachO } from './macho.mjs';

const FAT_MAGIC = 0xcafebabe;
const ENTRY = 20;
/** Every part starts on a 16 KB boundary, the page size of Apple Silicon. */
const ALIGN_POWER = 14;
const PAGE = 1 << ALIGN_POWER;

const paged = (size) => Math.ceil(size / PAGE) * PAGE;

/** One universal file from single-processor ones, whose own bytes are carried unchanged. */
export function makeUniversal(parts) {
  const seen = new Set();
  const header = Buffer.alloc(8 + parts.length * ENTRY);
  header.writeUInt32BE(FAT_MAGIC, 0);
  header.writeUInt32BE(parts.length, 4);
  let offset = PAGE;
  const placed = parts.map((bytes, index) => {
    if (!looksLikeMachO(bytes) || bytes.readUInt32BE(0) === FAT_MAGIC) {
      throw new Error(`part ${index + 1} is not a single-processor Mac program`);
    }
    const cpu = bytes.readUInt32LE(4);
    if (seen.has(cpu)) throw new Error('both parts are for the same processor');
    seen.add(cpu);
    const entry = [cpu, bytes.readUInt32LE(8), offset, bytes.length, ALIGN_POWER];
    entry.forEach((value, at) => header.writeUInt32BE(value, 8 + index * ENTRY + at * 4));
    const start = offset;
    offset = paged(offset + bytes.length);
    return { start, bytes };
  });
  const last = placed[placed.length - 1];
  const out = Buffer.alloc(last.start + last.bytes.length);
  header.copy(out, 0);
  for (const { start, bytes } of placed) bytes.copy(out, start);
  return out;
}
