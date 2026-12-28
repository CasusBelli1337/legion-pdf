// Reads what `osslsigncode verify` said about one file and decides whether it is properly
// signed: the whole chain up to Microsoft's root checks out (with revocation lists), the signer
// is the expected one, and a trusted timestamp is attached. Artifact Signing certificates last
// three days, so a signature with no timestamp would stop counting within the week.
// judgeShipped applies that to everything a signed installer carries (check-shipped.mjs).
// Pure (signature-check.test.ts); sign-windows.mjs and check-shipped.mjs run the tools.

/**
 * @param {string} said osslsigncode's output
 * @param {boolean} exitedOk its exit status was 0
 */
export function readVerify(said, exitedOk) {
  const lines = said.split(/\r?\n/);
  const signerAt = lines.findIndex((line) => /^Signer.s certificate:/.test(line));
  const subjectLine =
    signerAt < 0 ? undefined : lines.slice(signerAt).find((line) => /Subject:/.test(line));
  const stamp = lines.find((line) => /^\s*Timestamp time:/.test(line));
  return {
    verified: exitedOk && lines.some((line) => line.trim() === 'Signature verification: ok'),
    signer: subjectLine === undefined ? '' : subjectLine.replace(/^.*Subject:\s*/, '').trim(),
    timestamped: lines.some(
      (line) => line.trim() === 'Timestamp Server Signature verification: ok'
    ),
    timestampTime: stamp === undefined ? '' : stamp.replace(/^\s*Timestamp time:\s*/, '').trim(),
  };
}

/**
 * Null when the file passes; otherwise the sentence that stops the build, naming the file.
 * @param {string} file
 * @param {ReturnType<typeof readVerify>} report
 * @param {string} expectedSigner e.g. "Arthur Rothrock"
 * @param {string} log where the tool's own words went
 */
export function judgeSignature(file, report, expectedSigner, log) {
  if (!report.verified)
    return `${file} is not signed, or its signature does not check out; see ${log}`;
  if (!report.signer.includes(expectedSigner)) {
    return `${file} is signed by '${report.signer}', not by ${expectedSigner}; see ${log}`;
  }
  if (!report.timestamped) {
    return `${file} is signed but carries no trusted timestamp: it would stop counting when the certificate ends; see ${log}`;
  }
  return null;
}

/** Programs and libraries: what Windows checks a signature on when it runs or loads them. */
export function isShippedBinary(path) {
  return /\.(exe|dll|node)$/i.test(path);
}

/**
 * The gate over EVERY program and library a signed installer carries (the installer, NSIS's
 * plugins, the uninstaller, and the whole app folder). Each file was proven with osslsigncode
 * against Microsoft's root (`own`) and, for files we did not sign, judged by Windows itself on
 * the build VM (`windows`, matched by SHA-256). Rules:
 *
 * - every .exe is ours: valid, signed by the expected signer, timestamped;
 * - a library (.dll, .node) is ours too, unless Windows accepts its maker's own signature
 *   (Microsoft's d3dcompiler_47.dll and dxil.dll), in which case it was left alone on purpose;
 * - nothing unsigned, and an empty list is itself a failure (the extraction went wrong).
 *
 * @param {{ path: string, own: ReturnType<typeof readVerify>,
 *   windows: { status: string, signer: string } | null }[]} files
 * @param {string} expectedSigner e.g. "Arthur Rothrock"
 * @param {string} log
 * @returns {{ problems: string[], ours: number, theirs: { path: string, signer: string }[] }}
 */
export function judgeShipped(files, expectedSigner, log) {
  const problems = [];
  const theirs = [];
  let ours = 0;
  if (files.length === 0)
    problems.push('no program or library found to check: the extraction failed');
  for (const file of files) {
    const problem = judgeSignature(file.path, file.own, expectedSigner, log);
    if (problem === null) {
      ours += 1;
      continue;
    }
    const isProgram = /\.exe$/i.test(file.path);
    const makerSigned =
      file.windows?.status === 'Valid' && !file.windows.signer.includes(expectedSigner);
    if (!isProgram && makerSigned) theirs.push({ path: file.path, signer: file.windows.signer });
    else problems.push(file.windows ? `${problem} (Windows says ${file.windows.status})` : problem);
  }
  return { problems, ours, theirs };
}
