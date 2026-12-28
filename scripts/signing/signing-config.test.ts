import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  TIER_KEYS,
  buildPlanLine,
  confPath,
  jsignArgs,
  jsignEnv,
  lookedAt,
  parseConf,
  publisherName,
  resolveSigning,
  unsignedLine,
} from './signing-config.mjs';

const PATH = '/home/someone/.config/legion-pdf/signing.conf';
const FAKE_SECRET = 'not-a-real-secret-0000';

function confWith(overrides: Record<string, string | null> = {}): string {
  const base: Record<string, string> = {
    WIN_SIGNING: 'artifact-signing',
    AZURE_TENANT_ID: '00000000-0000-0000-0000-000000000001',
    AZURE_CLIENT_ID: '00000000-0000-0000-0000-000000000002',
    AZURE_CLIENT_SECRET: FAKE_SECRET,
    SIGNING_ENDPOINT: 'https://wus2.codesigning.azure.net/',
    SIGNING_ACCOUNT: 'example-account',
    SIGNING_PROFILE: 'example-profile',
  };
  const merged: Record<string, string | null> = { ...base, ...overrides };
  return Object.entries(merged)
    .filter((entry): entry is [string, string] => entry[1] !== null)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
}

describe('where the settings file is', () => {
  it('reads ~/.config/legion-pdf/signing.conf by default', () => {
    expect(confPath({}, '/home/someone')).toBe(PATH);
    expect(confPath({ LEGION_PDF_SIGNING_CONF: '  ' }, '/home/someone')).toBe(PATH);
  });

  it('takes the file LEGION_PDF_SIGNING_CONF names first', () => {
    expect(confPath({ LEGION_PDF_SIGNING_CONF: '/tmp/legion.conf' }, '/home/x')).toBe(
      '/tmp/legion.conf'
    );
  });

  it('says where it looked, and why there', () => {
    expect(lookedAt({}, '/home/someone')).toBe(
      `${PATH} (the default; LEGION_PDF_SIGNING_CONF is not set)`
    );
    expect(lookedAt({ LEGION_PDF_SIGNING_CONF: '/tmp/legion.conf' }, '/home/x')).toBe(
      '/tmp/legion.conf (named by LEGION_PDF_SIGNING_CONF)'
    );
  });
});

describe('what a build may do with the plan', () => {
  const release = {
    release: true,
    lookedAt: `${PATH} (the default; LEGION_PDF_SIGNING_CONF is not set)`,
  };
  const test = { ...release, release: false };

  it('stops a RELEASE build with no settings file, naming the path and how to point at one', () => {
    const answer = buildPlanLine(resolveSigning(PATH, null), release);
    expect(answer.ok).toBe(false);
    expect(answer.line).toContain(release.lookedAt);
    expect(answer.line).toContain('export LEGION_PDF_SIGNING_CONF=');
    expect(answer.line).toContain('signing.example.conf');
  });

  it('lets a test build go unsigned, and says so', () => {
    expect(buildPlanLine(resolveSigning(PATH, null), test)).toEqual({
      ok: true,
      line: `unsigned\tno signing file at ${PATH}`,
    });
  });

  it('builds unsigned on purpose when the file says WIN_SIGNING=none, release or not', () => {
    const plan = resolveSigning(PATH, 'WIN_SIGNING=none\n');
    expect(buildPlanLine(plan, release)).toEqual({
      ok: true,
      line: `unsigned\tWIN_SIGNING=none in ${PATH}`,
    });
  });

  it('signs with a complete file, naming the publisher updates must carry', () => {
    expect(buildPlanLine(resolveSigning(PATH, confWith()), release)).toEqual({
      ok: true,
      line: 'artifact-signing\tCN=Arthur Rothrock',
    });
  });

  it('stops on a file it cannot use, whatever the build', () => {
    const plan = resolveSigning(PATH, confWith({ SIGNING_PROFILE: null }));
    expect(buildPlanLine(plan, test).ok).toBe(false);
  });
});

describe('no file = unsigned, and it says so', () => {
  it('builds unsigned when there is no settings file', () => {
    expect(resolveSigning(PATH, null)).toEqual({
      mode: 'unsigned',
      reason: `no signing file at ${PATH}`,
      missing: true,
    });
  });

  it('builds unsigned when the file says WIN_SIGNING=none', () => {
    expect(resolveSigning(PATH, 'WIN_SIGNING=none\n').mode).toBe('unsigned');
  });

  it('names what Windows will show, file by file', () => {
    expect(
      unsignedLine('no signing file at x', ['Legion PDF.exe', 'LegionPDF-0.8.0-Setup.exe'])
    ).toBe(
      'not signed (no signing file at x): Windows will say "Unknown publisher" for ' +
        'Legion PDF.exe, LegionPDF-0.8.0-Setup.exe'
    );
  });
});

describe('reading the file', () => {
  it('ignores comments, blank lines and anything that is not a signing key', () => {
    const text = '# a comment\n\nWIN_SIGNING=none\nPATH=/evil\nwin_signing=lower\nAZURE_X = y \n';
    expect(parseConf(text)).toEqual({ WIN_SIGNING: 'none', AZURE_X: 'y' });
  });

  it('accepts a complete artifact-signing file', () => {
    const plan = resolveSigning(PATH, confWith());
    expect(plan.mode).toBe('artifact-signing');
  });

  it.each(TIER_KEYS['artifact-signing'])('stops when %s is missing, naming it', (key) => {
    const plan = resolveSigning(PATH, confWith({ [key]: null }));
    expect(plan).toEqual({
      mode: 'invalid',
      problem: `${PATH}: ${key} is not set (needed for WIN_SIGNING=artifact-signing)`,
    });
  });

  it('never repeats the secret in a problem it reports', () => {
    const plan = resolveSigning(PATH, confWith({ SIGNING_PROFILE: null }));
    expect(JSON.stringify(plan.mode === 'invalid' ? plan.problem : '')).not.toContain(FAKE_SECRET);
  });

  it('refuses a tier it does not know', () => {
    const plan = resolveSigning(PATH, 'WIN_SIGNING=signtool\n');
    expect(plan.mode).toBe('invalid');
  });

  it('matches the keys of the committed example file', () => {
    const example = readFileSync(join(import.meta.dirname, 'signing.example.conf'), 'utf8');
    const keys = Object.keys(parseConf(example));
    for (const key of TIER_KEYS['artifact-signing']) expect(keys).toContain(key);
  });
});

describe('the jsign call', () => {
  const plan = resolveSigning(PATH, confWith());
  const settings = plan.mode === 'artifact-signing' ? plan.settings : {};

  it('signs through Artifact Signing with SHA-256 and a trusted RFC 3161 timestamp', () => {
    expect(jsignArgs(settings, ['a.exe', 'b.exe'])).toEqual([
      '--storetype',
      'TRUSTEDSIGNING',
      '--keystore',
      'wus2.codesigning.azure.net',
      '--alias',
      'example-account/example-profile',
      '--alg',
      'SHA-256',
      '--tsaurl',
      'http://timestamp.acs.microsoft.com',
      '--tsmode',
      'RFC3161',
      '--replace',
      'a.exe',
      'b.exe',
    ]);
  });

  it('keeps the secret off the command line; it goes in the environment only', () => {
    expect(jsignArgs(settings, ['a.exe']).join(' ')).not.toContain(FAKE_SECRET);
    expect(jsignEnv(settings).AZURE_CLIENT_SECRET).toBe(FAKE_SECRET);
  });
});

describe('what the updater will insist on', () => {
  it('is the signer’s name by default', () => {
    expect(publisherName({ WIN_SIGNER: 'Arthur Rothrock' })).toBe('CN=Arthur Rothrock');
  });

  it('can be the certificate’s full subject for a stricter match', () => {
    const full = 'CN=Example Person, O=Example Person, C=US';
    expect(publisherName({ WIN_SIGNER: 'Example Person', WIN_PUBLISHER: full })).toBe(full);
  });
});
