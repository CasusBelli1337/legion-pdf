// The release proof: five ordinary documents through the BUILT app the way an
// attorney works, then the saved files attacked. Run it through
// qa/release-proof.sh (which supplies the virtual screen and the queue).
//
//   node qa/release-proof/run.mjs [--out <dir>] [--only pleading,form,...]
//
// Exit code 0 only when every required check held on all five documents.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { APP_DIR } from './app.mjs';
import { buildFixtures } from './fixtures.mjs';
import { proveDocument } from './prove.mjs';
import { readersFor } from './readers.mjs';
import { releaseOk, reportText, writeReport } from './report.mjs';
import { detectTools, missingRequired, toolLines } from './tools.mjs';

function option(name) {
  const at = process.argv.indexOf(name);
  return at === -1 ? null : process.argv[at + 1];
}

function commit() {
  try {
    return execFileSync('git', ['-C', APP_DIR, 'rev-parse', '--short', 'HEAD'], {
      encoding: 'utf8',
    }).trim();
  } catch {
    return 'unknown commit';
  }
}

const say = (text) => process.stdout.write(`${text}\n`);
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const outDir = path.resolve(
  option('--out') ?? path.join(APP_DIR, 'qa/output/release-proof', stamp)
);
const only = option('--only')?.split(',') ?? null;

if (!existsSync(path.join(APP_DIR, 'out/main/index.js'))) {
  say('RESULT: FAIL – the app is not built. Run `npm run build` first.');
  process.exit(2);
}
const tools = detectTools();
const missing = missingRequired(tools);
if (missing.length > 0) {
  say(`RESULT: FAIL – required tools are missing: ${missing.join(', ')} (install poppler-utils).`);
  process.exit(2);
}
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const started = Date.now();
const all = await buildFixtures(path.join(outDir, 'in'), tools);
const documents = only === null ? all : all.filter((doc) => only.includes(doc.id));
const readers = readersFor(tools, path.join(outDir, 'scratch'));
const results = [];
for (const doc of documents) {
  say(`… ${doc.title}: running the flow in the app, then the attack`);
  const result = await proveDocument(doc, { tools, readers, workDir: outDir, appDir: APP_DIR });
  const failed = result.rows.filter((r) => r.status === 'FAIL').length;
  say(`  ${failed === 0 ? 'proved' : `${failed} required check(s) failed`} in ${result.seconds} s`);
  results.push(result);
}
rmSync(path.join(outDir, 'scratch'), { recursive: true, force: true });

const report = {
  header: `Legion PDF release proof – ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC – commit ${commit()} – ${Math.round((Date.now() - started) / 1000)} s\nEvidence: ${outDir}`,
  toolLines: toolLines(tools),
  results,
  expectedDocuments: only === null ? 5 : documents.length,
  partial: only !== null,
};
writeReport(outDir, report);
say(`\n${reportText(report, 230)}`);
say(`Full report: ${path.join(outDir, 'report.txt')}`);
if (!releaseOk(report)) process.exit(1);
// A partial run (--only) is for debugging: it never exits 0.
process.exit(only === null ? 0 : 3);
