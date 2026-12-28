import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { IPC, PUSH_CHANNELS } from './ipc';
import { IPC_POLICY, policyOf, renderPolicyTable } from './ipc-policy';
import { PATH_TOKEN_PATTERN, PUSHES_WITH_GRANTS, isPathToken, mapPathArgs } from './path-grants';

/**
 * Drift guards for the IPC policy. The policy table is typed as total over the
 * contract, so a missing row is already a compile error; these catch what the
 * compiler cannot – a row for a channel that no longer exists, and an audit
 * document that has fallen behind the table it is rendered from.
 *
 * To refresh the document after changing a row: `UPDATE_IPC_DOC=1 npx vitest run shared/ipc-policy.test.ts`.
 */

const DOC_PATH = fileURLToPath(new URL('../docs/references/ipc-security.md', import.meta.url));
const START = '<!-- ipc-policy-table:start (rendered from shared/ipc-policy-table.ts) -->';
const END = '<!-- ipc-policy-table:end -->';

function rendererCallable(): string[] {
  const all = Object.values(IPC).flatMap((group) => Object.values(group) as string[]);
  return all.filter((channel) => !(PUSH_CHANNELS as readonly string[]).includes(channel));
}

describe('#seam:ipc-contract – the policy table', () => {
  it('has a row for every channel the renderer can call, and no others', () => {
    expect(Object.keys(IPC_POLICY).sort()).toEqual(rendererCallable().sort());
  });

  it('says something in every column of every row', () => {
    for (const [channel, policy] of Object.entries(IPC_POLICY)) {
      for (const column of [
        'reads',
        'writes',
        'network',
        'pathsFrom',
        'checks',
        'verdict',
      ] as const) {
        expect(policy[column].trim().length, `${channel}.${column}`).toBeGreaterThan(0);
      }
    }
  });

  it('has no channel that writes or opens a path of the renderer’s choosing', () => {
    // The two channels R5-C1 chained are gone, and stay gone.
    expect(policyOf('file:saveTo')).toBeUndefined();
    expect(policyOf('stamp:signatureAdd')).toBeUndefined();
    for (const [channel, policy] of Object.entries(IPC_POLICY)) {
      for (const arg of policy.paths) {
        expect(['source', 'output', 'open'], `${channel} ${arg.at}`).toContain(arg.use);
      }
    }
  });

  it('answers undefined for a name that is not a channel, even an inherited one', () => {
    expect(policyOf('toString')).toBeUndefined();
    expect(policyOf('__proto__')).toBeUndefined();
  });

  it('only lets a real push channel carry grants', () => {
    for (const channel of PUSHES_WITH_GRANTS) expect(PUSH_CHANNELS).toContain(channel);
  });
});

describe('docs/references/ipc-security.md', () => {
  it('holds the table exactly as the policy renders it', () => {
    const table = renderPolicyTable();
    const text = readFileSync(DOC_PATH, 'utf8');
    const start = text.indexOf(START);
    const end = text.indexOf(END);
    expect(start, 'start marker').toBeGreaterThan(-1);
    expect(end, 'end marker').toBeGreaterThan(start);
    const next = `${text.slice(0, start + START.length)}\n\n${table}\n\n${text.slice(end)}`;
    if (process.env.UPDATE_IPC_DOC === '1') writeFileSync(DOC_PATH, next);
    else expect(text).toBe(next);
  });
});

describe('path positions', () => {
  const swap = (text: string): string => `<${text}>`;

  it('reaches an argument, a property, each element, and each element’s property', () => {
    expect(mapPathArgs(['a', 'b'], '0', swap)).toEqual(['<a>', 'b']);
    expect(mapPathArgs([['a', 'b'], {}], '0[]', swap)).toEqual([['<a>', '<b>'], {}]);
    expect(mapPathArgs(['d', { outputDir: 'x', overwrite: true }], '1.outputDir', swap)).toEqual([
      'd',
      { outputDir: '<x>', overwrite: true },
    ]);
    expect(
      mapPathArgs([{ sources: [{ filePath: 'a' }, { docId: 'd' }] }], '0.sources[].filePath', swap)
    ).toEqual([{ sources: [{ filePath: '<a>' }, { docId: 'd' }] }]);
  });

  it('leaves alone what is missing or not a string, and never changes its input', () => {
    const args = [{ outputDir: undefined }, 7, null];
    expect(mapPathArgs(args, '0.outputDir', swap)).toEqual(args);
    expect(mapPathArgs(args, '1', swap)).toEqual(args);
    expect(mapPathArgs(args, '2.x', swap)).toEqual(args);
    expect(mapPathArgs(args, '5', swap)).toEqual(args);
    const frozen = Object.freeze([Object.freeze({ a: 'x' })]);
    expect(mapPathArgs(frozen, '0.a', swap)).toEqual([{ a: '<x>' }]);
  });

  it('knows a token from a path', () => {
    expect(isPathToken(`pt_${'a'.repeat(32)}`)).toBe(true);
    expect(isPathToken('/etc/passwd')).toBe(false);
    expect(isPathToken(`pt_${'a'.repeat(31)}/`)).toBe(false);
    expect(PATH_TOKEN_PATTERN.test('\\\\evil\\share\\x.pdf')).toBe(false);
  });
});
