import { describe, expect, it, vi } from 'vitest';
import { apiKeyJson, resumable, submitAndStaple } from './notary.mjs';
import { ENTITLEMENTS, signArguments } from './sign-app.mjs';
import {
  buildPlanLine,
  confPath,
  parseConf,
  readCertificate,
  resolveSigning,
} from './signing-config.mjs';

const HOME = '/home/someone';
const PATH = `${HOME}/.config/legion-pdf/mac-signing.conf`;
const CONF = `# a comment
MAC_SIGNING=developer-id
MAC_SIGN_KEY=~/apple/key.pem
MAC_SIGN_CERT=~/apple/cert.cer
MAC_NOTARY_KEY_P8=~/apple/key.p8
MAC_NOTARY_KEY_ID=ABCDEFGHIJ
MAC_NOTARY_ISSUER_ID=00000000-0000-0000-0000-000000000001
AZURE_CLIENT_SECRET=not-a-mac-key`;
const resolve = (text: string | null, exists = () => true) =>
  resolveSigning({ path: PATH, text, home: HOME, exists });

describe('the Mac signing settings file', () => {
  it('is the default one unless the variable names another', () => {
    expect(confPath({}, HOME)).toBe(PATH);
    expect(confPath({ LEGION_PDF_MAC_SIGNING_CONF: '/x/s.conf' }, HOME)).toBe('/x/s.conf');
  });

  it('reads only Mac keys, with ~ as the home folder', () => {
    const settings = parseConf(CONF, HOME);
    expect(settings['MAC_SIGN_KEY']).toBe(`${HOME}/apple/key.pem`);
    expect(Object.keys(settings)).not.toContain('AZURE_CLIENT_SECRET');
  });

  it('notarizes with a Developer ID, and names what is missing', () => {
    expect(resolve(CONF)).toMatchObject({ mode: 'developer-id', notarize: true });
    expect(resolve(CONF.replace(/MAC_NOTARY_KEY_ID=.*/, ''))).toEqual({
      mode: 'invalid',
      problem: `${PATH}: MAC_NOTARY_KEY_ID is not set`,
    });
    expect(resolve(CONF, () => false)).toMatchObject({ mode: 'invalid' });
    expect(resolve('MAC_SIGNING=yes')).toMatchObject({ mode: 'invalid' });
  });
});

describe('what a build may do', () => {
  const release = { release: true, signer: 'Developer ID Application: A (T)' };

  it('never lets a release out unsigned or not notarized', () => {
    const none = buildPlanLine(resolve(null), release);
    expect(none.ok).toBe(false);
    expect(none.line).toContain(PATH);
    expect(buildPlanLine(resolve('MAC_SIGNING=adhoc'), release).ok).toBe(false);
    expect(buildPlanLine(resolve(`${CONF}\nMAC_NOTARIZE=0`), release).ok).toBe(false);
    expect(buildPlanLine(resolve(CONF), release)).toEqual({
      ok: true,
      line: `developer-id\t${release.signer}`,
    });
  });

  it('lets a test build go ad hoc', () => {
    expect(buildPlanLine(resolve(null), { release: false, signer: '' }).ok).toBe(true);
  });

  it('refuses a certificate that has expired or is not for downloads', () => {
    const now = new Date('2026-12-27');
    const good = {
      subject: 'CN=Developer ID Application: A (T)\nOU=T',
      validTo: 'Dec 24 2027 GMT',
    };
    expect(readCertificate(good, now)).toMatchObject({ team: 'T', until: '2027-12-24' });
    expect(readCertificate({ ...good, validTo: 'Dec 1 2026 GMT' }, now).problem).toContain(
      'expired'
    );
    expect(readCertificate({ ...good, subject: 'CN=Apple Development: A' }, now).problem).toContain(
      'not a Developer ID'
    );
  });
});

describe('what rcodesign is told', () => {
  const programs = [
    { path: 'Contents/MacOS/Legion PDF', runs: true },
    { path: 'Contents/Frameworks/H (GPU).app/Contents/MacOS/H (GPU)', runs: true },
    { path: 'Contents/Resources/tesseract-mac/bin/tesseract', runs: true },
    { path: 'Contents/Resources/tesseract-mac/lib/libz.1.dylib', runs: false },
    { path: 'Contents/Resources/app.asar.unpacked/node_modules/@napi-rs/x.node', runs: false },
  ];
  const entitled = (args: string[]) => args.filter((_, at) => args[at - 1]?.startsWith('--ent'));

  it('hardens every program by name, and lets only Chromium’s compile, in a release', () => {
    const args = signArguments(programs, 'developer-id');
    const { file } = ENTITLEMENTS['developer-id'];
    expect(entitled(args)).toEqual([file, `Contents/Frameworks/H (GPU).app:${file}`]);
    expect(args).toContain('Contents/Resources/tesseract-mac/bin/tesseract:runtime');
    expect(args.join(' ')).not.toContain('@napi-rs');
  });

  it('gives every program of an ad hoc build the extra permission it needs to start', () => {
    expect(entitled(signArguments(programs, 'adhoc'))).toHaveLength(3);
  });
});

describe('asking Apple to notarize', () => {
  const ID = '11111111-2222-3333-4444-555555555555';
  const dropped = `created submission ID: ${ID}\nS3 upload completed\nError: error sending request`;
  const clock = () => ({ now: () => 0, pause: vi.fn(async () => undefined) });
  const ok = vi.fn(() => ({ ok: true, said: '' }));

  it('waits on the same submission when only the connection dropped', async () => {
    const answers = [
      { ok: false, said: dropped },
      { ok: false, said: 'Error: reached wait limit after 600s' },
      { ok: true, said: 'poll state after 12s: Accepted' },
    ];
    const run = vi.fn((_args: string[]) => answers.shift() ?? { ok: false, said: '' });
    const staple = vi.fn(() => ({ ok: true, said: '' }));
    await submitAndStaple('/x.app', run, staple, clock());
    expect(run.mock.calls.map(([args]) => args[0])).toEqual([
      'notary-submit',
      'notary-wait',
      'notary-wait',
    ]);
    expect(staple).toHaveBeenCalledWith('/x.app');
  });

  it('stops on a refusal, and on an upload that never finished', async () => {
    const refused = () => ({ ok: false, said: `created submission ID: ${ID}\nInvalid` });
    await expect(submitAndStaple('/x.app', refused, ok, clock())).rejects.toThrow('did not');
    expect(resumable(dropped.replace('S3 upload completed\n', ''))).toBeNull();
    const answers = [
      { ok: false, said: dropped },
      { ok: true, said: 'poll state after 9s: Invalid' },
    ];
    const run = () => answers.shift() ?? { ok: false, said: '' };
    await expect(submitAndStaple('/x.app', run, ok, clock())).rejects.toThrow(ID);
  });

  it('writes the key file rcodesign reads, from the .p8 Apple gives', () => {
    const p8 = '-----BEGIN PRIVATE KEY-----\nAAAA\nBBBB\n-----END PRIVATE KEY-----\n';
    const settings = { MAC_NOTARY_ISSUER_ID: 'i', MAC_NOTARY_KEY_ID: 'k' };
    expect(JSON.parse(apiKeyJson(settings, p8))).toEqual({
      issuer_id: 'i',
      key_id: 'k',
      private_key: 'AAAABBBB',
    });
  });
});
