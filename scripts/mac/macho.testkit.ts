/** Small Mac programs made of nothing but their headers, for the tests of the build's readers. */

export const X64 = 0x01000007;
export const ARM64 = 0x0100000c;

function command(type: number, ...parts: (number | string)[]): Buffer {
  const text = parts.find((part) => typeof part === 'string') as string | undefined;
  const numbers = parts.filter((part) => typeof part === 'number') as number[];
  const head = Buffer.alloc(8 + numbers.length * 4);
  numbers.forEach((value, index) => head.writeUInt32LE(value, 8 + index * 4));
  const tail = text === undefined ? Buffer.alloc(0) : Buffer.from(`${text}\0`);
  const size = Math.ceil((head.length + tail.length) / 8) * 8;
  const out = Buffer.alloc(size);
  head.copy(out);
  tail.copy(out, head.length);
  out.writeUInt32LE(type, 0);
  out.writeUInt32LE(size, 4);
  return out;
}

export interface FakeSignature {
  runtime?: boolean;
  adhoc?: boolean;
  team?: string;
  certified?: boolean;
  entitlements?: string[];
}

function blob(magic: number, body: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(magic, 0);
  head.writeUInt32BE(8 + body.length, 4);
  return Buffer.concat([head, body]);
}

export function fakeSignature(facts: FakeSignature): Buffer {
  const directory = Buffer.alloc(44);
  directory.writeUInt32BE(0x20400, 0);
  directory.writeUInt32BE((facts.adhoc ? 2 : 0) | (facts.runtime ? 0x10000 : 0), 4);
  const identifier = Buffer.from('com.example.app\0');
  directory.writeUInt32BE(52, 12);
  if (facts.team !== undefined) directory.writeUInt32BE(52 + identifier.length, 40);
  const team = Buffer.from(facts.team === undefined ? '' : `${facts.team}\0`);
  const keys = (facts.entitlements ?? []).map((key) => `<key>${key}</key><true/>`).join('');
  const blobs = [
    blob(0xfade0c02, Buffer.concat([directory, identifier, team])),
    blob(0xfade7171, Buffer.from(`<plist><dict>${keys}</dict></plist>`)),
    blob(0xfade0b01, Buffer.alloc(facts.certified ? 16 : 0)),
  ];
  const head = Buffer.alloc(12 + blobs.length * 8);
  head.writeUInt32BE(0xfade0cc0, 0);
  head.writeUInt32BE(blobs.length, 8);
  let at = head.length;
  blobs.forEach((each, index) => {
    head.writeUInt32BE(at, 12 + index * 8 + 4);
    at += each.length;
  });
  head.writeUInt32BE(at, 4);
  return Buffer.concat([head, ...blobs]);
}

export interface FakeProgram {
  cpu?: number;
  type?: number;
  loads?: string[];
  minimum?: number;
  signature?: FakeSignature;
}

export function fakeProgram(facts: FakeProgram = {}): Buffer {
  const commands = [
    command(0x32, 1, (facts.minimum ?? 12) << 16, 0, 0),
    ...(facts.loads ?? []).map((path) => command(0x0c, 24, 0, 0, 0, path)),
  ];
  const signature = facts.signature === undefined ? null : fakeSignature(facts.signature);
  const size = commands.reduce((sum, each) => sum + each.length, 0);
  if (signature !== null) commands.push(command(0x1d, 32 + size + 16, signature.length));
  const header = Buffer.alloc(32);
  header.writeUInt32LE(0xfeedfacf, 0);
  header.writeUInt32LE(facts.cpu ?? ARM64, 4);
  header.writeUInt32LE(facts.type ?? 2, 12);
  header.writeUInt32LE(commands.length, 16);
  return Buffer.concat([header, ...commands, signature ?? Buffer.alloc(0)]);
}
