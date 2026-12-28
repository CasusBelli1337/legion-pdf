/**
 * R5-H1: a file name must never become part of a PowerShell script or command
 * line. These run without PowerShell: they check what WOULD be spawned.
 */

import { describe, expect, it, vi } from 'vitest';

vi.mock('./temp-workspace', () => ({ withTempDir: vi.fn() }));

import { INPUT_VARIABLE, OUTPUT_VARIABLE, officeScript } from './office-com';
import * as shell from './windows-shell';
import { powerShellInvocation } from './windows-shell';

const HOSTILE_NAMES: readonly string[] = [
  "C:\\Matters\\O'Brien v. Redfern.docx",
  'C:\\Matters\\O’Brien.docx',
  'C:\\Matters\\a’;Start-Process calc;’.docx',
  'C:\\Matters\\a‘;Start-Process calc;‘.docx',
  'C:\\Matters\\a‚;Start-Process calc;‚.docx',
  'C:\\Matters\\a‛;Start-Process calc;‛.docx',
  'C:\\Matters\\say "hello".docx',
  'C:\\Matters\\back`tick `n.docx',
  'C:\\Matters\\$(Start-Process calc) $env:USERPROFILE.docx',
  'C:\\Matters\\a (1); b & c | d.docx',
  'C:\\Matters\\ends with a backslash\\',
  'C:\\Matters\\Ünïcödé 訴状 заявление.docx',
  '-EncodedCommand.docx',
  '\\\\fileserver\\Ashford Holdings\\Motion to Compel.docx',
  `C:\\Matters\\${'very long folder name '.repeat(60)}\\brief.docx`,
];

function decode(invocation: shell.PowerShellInvocation): string {
  const encoded = invocation.args[invocation.args.length - 1] ?? '';
  return Buffer.from(encoded, 'base64').toString('utf16le');
}

describe('resolvePowerShell', () => {
  it('looks for nothing and starts nothing on a Mac', () => {
    shell.resetPowerShellCache();
    expect(shell.resolvePowerShell('darwin')).toBeNull();
    shell.resetPowerShellCache();
  });
});

describe('powerShellInvocation', () => {
  const baseline = powerShellInvocation(officeScript('word'), {
    [INPUT_VARIABLE]: 'C:\\plain.docx',
    [OUTPUT_VARIABLE]: 'C:\\out.pdf',
  });

  it.each(HOSTILE_NAMES)('keeps %j out of the script and the arguments', (name) => {
    const invocation = powerShellInvocation(officeScript('word'), {
      [INPUT_VARIABLE]: name,
      [OUTPUT_VARIABLE]: 'C:\\out.pdf',
    });
    // Byte-identical script and argv whatever the file is called.
    expect(invocation.args).toEqual(baseline.args);
    expect(decode(invocation)).toBe(officeScript('word'));
    expect(invocation.args.join(' ')).not.toContain(name);
    // The name arrives exactly as written, in the environment only.
    expect(invocation.variables[INPUT_VARIABLE]).toBe(name);
  });

  it('runs the script as -EncodedCommand, never -File or -Command with text', () => {
    expect(baseline.args.slice(-2)[0]).toBe('-EncodedCommand');
    expect(baseline.args).not.toContain('-File');
    expect(baseline.args).not.toContain('-Command');
    expect(baseline.args.at(-1)).toMatch(/^[A-Za-z0-9+/]+=*$/);
  });

  it('refuses a variable name that is not a plain name, and a value with a NUL', () => {
    expect(() => powerShellInvocation('exit 0', { 'A=B': 'x' })).toThrow();
    expect(() => powerShellInvocation('exit 0', { GOOD: 'a\0b' })).toThrow();
  });
});

describe('officeScript', () => {
  it.each(['word', 'excel', 'powerpoint'])('%s reads its paths from the environment', (id) => {
    const script = officeScript(id);
    expect(script).toContain(`$in = $env:${INPUT_VARIABLE}`);
    expect(script).toContain(`$out = $env:${OUTPUT_VARIABLE}`);
    expect(script).toContain('Test-Path -LiteralPath $in');
    // No template hole survived the rewrite.
    expect(script).not.toMatch(/\$\{|undefined|\[object/);
  });

  it('takes no path at all: the text cannot vary by document', () => {
    expect(officeScript.length).toBe(1);
  });
});

describe('windows-shell exports', () => {
  it('no longer offers a way to quote a value into script text', () => {
    expect(Object.keys(shell)).not.toContain('psQuote');
    expect(Object.keys(shell)).not.toContain('runPowerShellFile');
  });
});
