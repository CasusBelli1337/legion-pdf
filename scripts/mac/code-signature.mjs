// The code signature inside a Mac program, as far as the build's gate needs it: the hardened
// runtime flag, the signing team, whether a certificate signed it (or it is only "ad hoc"), and the
// entitlements. This reads what was written; it does not prove the signature. A real Mac does that
// (scripts/mac/hosted-check/check.sh runs codesign, spctl and stapler).

const SUPER_BLOB = 0xfade0cc0;
const CODE_DIRECTORY = 0xfade0c02;
const ENTITLEMENTS = 0xfade7171;
const CMS_SIGNATURE = 0xfade0b01;
const FLAG_ADHOC = 0x2;
const FLAG_RUNTIME = 0x10000;
/** The code directory carries a team from this layout version on. */
const TEAM_VERSION = 0x20200;

function cString(bytes, at) {
  const end = bytes.indexOf(0, at);
  return bytes.toString('utf8', at, end < 0 ? undefined : end);
}

function readDirectory(blob) {
  const flags = blob.readUInt32BE(12);
  const teamAt = blob.readUInt32BE(8) >= TEAM_VERSION ? blob.readUInt32BE(48) : 0;
  return {
    identifier: cString(blob, blob.readUInt32BE(20)),
    adhoc: (flags & FLAG_ADHOC) !== 0,
    runtime: (flags & FLAG_RUNTIME) !== 0,
    team: teamAt === 0 ? null : cString(blob, teamAt),
  };
}

/** The keys an entitlements plist switches on. */
export function entitlementKeys(plist) {
  return [...plist.matchAll(/<key>([^<]+)<\/key>\s*<true\s*\/>/g)].map((match) => match[1]);
}

/** The signature's parts, each a typed, sized blob inside one wrapper. */
function* blobsOf(bytes) {
  for (let index = 0; index < bytes.readUInt32BE(8); index += 1) {
    const at = bytes.readUInt32BE(12 + index * 8 + 4);
    const blob = bytes.subarray(at, at + bytes.readUInt32BE(at + 4));
    yield [blob.readUInt32BE(0), blob];
  }
}

/** Null when these bytes are no signature. */
export function readSignature(bytes) {
  if (bytes.length < 12 || bytes.readUInt32BE(0) !== SUPER_BLOB) return null;
  const blobs = [...blobsOf(bytes)];
  const find = (magic) => blobs.find(([own]) => own === magic)?.[1];
  // The first directory is the one macOS reads; later ones repeat it with another hash.
  const directory = find(CODE_DIRECTORY);
  if (directory === undefined) return null;
  const entitlements = find(ENTITLEMENTS);
  return {
    ...readDirectory(directory),
    // An ad hoc signature carries an empty wrapper: 8 bytes, nothing signed inside.
    certified: (find(CMS_SIGNATURE)?.length ?? 0) > 8,
    entitlements:
      entitlements === undefined ? [] : entitlementKeys(entitlements.toString('utf8', 8)),
  };
}
